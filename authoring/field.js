import {z} from "zod"
import {createHash} from "node:crypto"
import {boundedAge} from "./sense/alignment.js"

const tag=z.string().trim().regex(/^[A-Za-z0-9_.:\u4e00-\u9fff-]{1,64}$/u)
const stable=tag.refine(x=>!x.startsWith("local:"))
const rev=z.number().int().nonnegative().safe()
const observed=z.strictObject({key:stable,instance:stable,role:tag,state:tag,revision:rev})
const example=z.strictObject({run:tag,layout:tag,action:tag,prior:observed,after:observed,
  outcome:z.enum(["applied","refused","unknown"]),ticket:stable,observer:stable})
export const proposeRequest=z.strictObject({action:z.literal("plan"),input:z.strictObject({
  training:z.array(example).min(2).max(160),holdout:z.array(example).min(1).max(80),
  current:observed,goal:tag,blocked:z.array(tag).max(16).default([]),
  previous:z.strictObject({instance:stable,key:stable,revision:rev,state:tag}).optional()
})})
export const selector=z.strictObject({role:tag,label:z.string().trim().min(1).max(80),state:tag.optional(),key:stable.optional(),instance:stable.optional()})
export const livePlanRequest=z.strictObject({action:z.literal("planLive"),source:z.string().uuid(),target:selector,
  input:proposeRequest.shape.input.omit({current:true,previous:true}),continueFrom:z.string().uuid().optional()})
const normalized=s=>s.normalize("NFKC").replace(/\s+/gu," ").trim().toLowerCase()
const identified=x=>x?.key&&x?.instance&&![x.key,x.instance].some(id=>id.startsWith("local:"))

// No match, duplicate visible label, ephemeral id, or a replaced object: no target.
export class SemanticPair {
  #last;#spec;#bound;#retired=false
  constructor(spec){this.#spec=selector.parse(spec)}
  read({values:{structure,text}}){
    const s=this.#spec,prior=this.#last;this.#last=undefined
    const stop=reason=>({status:"abstain",reason,authorized:false})
    if(this.#retired)return stop("replaced")
    if(!structure||structure.truncated||!text)return stop("incomplete")
    const labels=new Map(text.map(r=>[r.key,r.label]))
    if(labels.size!==text.length||new Set(structure.items.map(x=>x.key)).size!==structure.items.length)return stop("ambiguous")
    // A caller-supplied key can confirm a unique visible name, not disambiguate a duplicate.
    const name=normalized(s.label)
    const hits=structure.items.filter(x=>x.role===s.role&&normalized(labels.get(x.key)??"")===name)
    if(hits.length!==1)return stop(hits.length?"ambiguous":"missing")
    const x=hits[0]
    if(!identified(x)||!x.box)return stop("unstable")
    const pin=this.#bound
    if((s.key&&x.key!==s.key)||(s.instance&&x.instance!==s.instance)||(pin&&(pin.key!==x.key||pin.instance!==x.instance||pin.source!==structure.sourceId||pin.revision>structure.revision))){
      this.#retired=true;return stop("replaced")
    }
    this.#bound={key:x.key,instance:x.instance,source:structure.sourceId,revision:structure.revision}
    if(["busy","disabled","hidden"].includes(x.state)||(s.state&&s.state!==x.state))return stop("state")
    this.#last={...x,source:structure.sourceId,revision:structure.revision}
    if(prior&&prior.revision!==structure.revision)return stop("changing-snapshot")
    if(!prior||prior.state!==x.state)return stop("need-second-read")
    return {status:"candidate",key:x.key,instance:x.instance,role:x.role,state:x.state,revision:structure.revision,box:x.box.slice(),authorized:false}
  }
}

// Keep one monotonic offset envelope per grant. Reconnection requires a new grant.
export class GrantClock {
  #prev;#broken=false
  // How far a source clock may be ahead of the host at a shared instant.
  offsetAt(instant){
    const p=this.#prev
    if(this.#broken||!p?.remote||!Number.isFinite(instant)||instant<p.end||instant-p.end>1200)return null
    const drift=(instant-p.end)*.0001
    return {lowMs:Math.floor((p.lo-drift)*1000)/1000,highMs:Math.ceil((p.hi+drift)*1000)/1000}
  }
  uncertaintyMs(){
    const p=this.#prev
    if(this.#broken||!p?.remote)return null
    return Math.ceil((p.hi-p.lo)*1000)/1000
  }
  read(clock,started,finished,generation){
    if(this.#broken)throw Error("来源时钟已中断，请重新授权。")
    try{
      const p=this.#prev,t=boundedAge(clock,started,finished)
      if(![started,finished].every(Number.isFinite)||finished<started||p&&(started<p.end||p.generation!==generation||p.remote!==!!clock||started-p.end>1200))throw Error()
      const state={generation,end:finished,remote:!!clock}
      if(clock){
        const slack=p?(finished-p.end)*.0001:0
        const lo=Math.max(clock.remoteMs-clock.receivedMs,p?p.lo-slack:-Infinity)
        const hi=Math.min(clock.remoteMs-clock.sentMs,p?p.hi+slack:Infinity)
        if(lo>hi||p&&(clock.remoteMs<p.at||clock.sampleMs<p.sample))throw Error()
        Object.assign(state,{lo,hi,at:clock.remoteMs,sample:clock.sampleMs})
      }
      this.#prev=state;return t
    }catch{this.#broken=true;throw Error("来源、时钟或代次已变，请重新授权。")}
  }
}

const tokenFor=x=>JSON.stringify([x.prior.role,x.prior.state,x.action])
const usable=x=>x.outcome==="applied"&&x.prior.key===x.after.key&&x.prior.instance===x.after.instance&&
  x.prior.role===x.after.role&&x.after.revision===x.prior.revision+1&&x.prior.state!==x.after.state

// Explicit examples are untrusted observations. They can only support a read-only
// proposal. Neither a model-generated trace nor a predicted state is a receipt.
export function propose(raw){
  const {current,previous,training,holdout,goal,blocked}=proposeRequest.parse(raw).input
  const base={mode:"advice",authorized:false,verified:false,requiresFreshReview:true,replanned:!!previous}
  const tips={"overlap":"训练与复核应来自不同运行和布局。","stale-or-replaced":"请核对实例并重新读取最新版本。",
    "already-at-goal":"当前读数已达目标；不能据此确认过去的动作。","duplicate-proof":"请核对独立回执，不能重复使用同一编号。",
    "insufficient-or-conflicting-evidence":"缺少稳定的已核验路径。请复查相互矛盾的样本和被禁用步骤。"}
  const abstain=reason=>({...base,status:"abstain",reason,next:tips[reason],steps:[]})
  if(previous&&(previous.key!==current.key||previous.instance!==current.instance||previous.revision>=current.revision))return abstain("stale-or-replaced")
  const trainRuns=new Set(training.map(x=>x.run)),layouts=new Set(training.map(x=>x.layout))
  if(holdout.some(x=>trainRuns.has(x.run)||layouts.has(x.layout)))return abstain("overlap")
  const all=[...training,...holdout],tickets=new Set(all.map(x=>x.ticket))
  if(tickets.size!==all.length||all.some(x=>x.ticket===x.observer))return abstain("duplicate-proof")
  const model=new Map()
  for(const sample of training){
    const key=tokenFor(sample),v=model.get(key)??{from:sample.prior.state,to:sample.after.state,role:sample.prior.role,action:sample.action,runs:new Set(),checks:0}
    if(!usable(sample)||sample.after.state!==v.to)v.conflict=true
    v.runs.add(sample.run);model.set(key,v)
  }
  for(const sample of holdout){
    const edge=model.get(tokenFor(sample));if(!edge)continue
    if(!usable(sample)||sample.after.state!==edge.to)edge.conflict=true
    else edge.checks++
  }
  if(current.state===goal)return abstain("already-at-goal")
  const allowed=[...model.values()].filter(e=>e.role===current.role&&!e.conflict&&e.runs.size>=2&&e.checks>0&&!blocked.includes(e.action))
  const seen=new Set([current.state]),queue=[{state:current.state,path:[]}]
  for(const node of queue){
    if(node.path.length>=6)continue
    for(const e of allowed.filter(e=>e.from===node.state).sort((a,b)=>b.checks-a.checks||b.runs.size-a.runs.size||a.action.localeCompare(b.action,"en"))){
      if(seen.has(e.to))continue
      const steps=[...node.path,{from:e.from,action:e.action,predicted:e.to,runs:e.runs.size,checks:e.checks}]
      if(e.to===goal){
        const fingerprint=createHash("sha256").update(JSON.stringify([current,goal,steps])).digest("hex").slice(0,20)
        return {...base,status:"candidate",fingerprint,steps,reviewStep:1}
      }
      seen.add(e.to);queue.push({state:e.to,path:steps})
    }
  }
  return abstain("insufficient-or-conflicting-evidence")
}

// The training split selects a closed-loop policy. Evaluation can veto it but
// cannot choose a different action. Unknown and refused outcomes consume mass.
export const forecastRequest=z.strictObject({action:z.literal("forecast"),input:proposeRequest.shape.input.extend({
  horizon:z.number().int().min(1).max(12).default(6)
})})
export function forecast(raw){
  const {current:c,goal,previous,blocked,training,holdout,horizon}=forecastRequest.parse(raw).input
  const base={mode:"forecast",authorized:false,verified:false,horizon,requiresFreshObservation:true}
  const decline=reason=>({...base,reason,status:"abstain",policy:[]})
  if(previous&&(previous.key!==c.key||previous.instance!==c.instance||c.revision<=previous.revision))return decline("stale-or-replaced")
  if(c.state===goal)return decline("already-at-goal")
  const all=training.concat(holdout)
  if(new Set(all.map(x=>x.ticket)).size!==all.length||all.some(x=>x.ticket===x.observer))return decline("duplicate-proof")
  const runs=new Set(training.map(x=>x.run)),layouts=new Set(training.map(x=>x.layout))
  if(holdout.some(x=>runs.has(x.run)||layouts.has(x.layout)))return decline("overlap")
  function collect(samples){
    const byState=new Map()
    for(const x of samples){
      if(x.prior.role!==c.role||blocked.includes(x.action))continue
      const state=x.prior.state
      if(!byState.has(state))byState.set(state,new Map())
      const ops=byState.get(state)
      if(!ops.has(x.action))ops.set(x.action,{action:x.action,runs:new Set(),outcomes:new Map(),total:0,unresolved:0})
      const op=ops.get(x.action);op.runs.add(x.run);op.total++
      if(!usable(x)){op.unresolved++;continue}
      const end=x.after.state;op.outcomes.set(end,1+(op.outcomes.get(end)??0))
    }
    return byState
  }
  const train=collect(training),check=collect(holdout),levels=[new Map([[goal,{value:1}]])]
  for(let h=1;h<=horizon;h++){
    const layer=new Map([[goal,{value:1}]])
    for(const [state,ops] of train){
      if(state===goal)continue
      let best
      for(const op of ops.values()){
        if(op.runs.size<2)continue
        let value=0
        for(const [to,n] of op.outcomes)value+=n*(levels[h-1].get(to)?.value??0)/op.total
        if(value>0&&(!best||value>best.value||value===best.value&&op.total>best.op.total))best={op,value}
      }
      if(best)layer.set(state,best)
    }
    levels.push(layer)
  }
  const start=levels[horizon].get(c.state)
  if(!start)return decline("no-supported-path")
  const policy=[],seen=new Set();let incomplete=false
  function audit(state,h){
    const id=JSON.stringify([state,h])
    if(state===goal||!h||seen.has(id))return
    seen.add(id)
    const edge=levels[h].get(state)
    if(!edge)return
    const op=edge.op,held=check.get(state)?.get(op.action)
    if(!held||held.unresolved||[...held.outcomes.keys()].some(s=>!op.outcomes.has(s)))incomplete=true
    const outcomes=[...op.outcomes].map(([state,count])=>({state,count,holdout:held?.outcomes.get(state)??0}))
    policy.push({state,remaining:h,action:op.action,observations:op.total,unresolved:op.unresolved,outcomes})
    for(const state of op.outcomes.keys())audit(state,h-1)
  }
  audit(c.state,horizon)
  if(incomplete)return decline("unseen-or-unconfirmed-outcome")
  return {...base,status:"estimate",first:start.op.action,modelGoalShare:Math.round(start.value*1e6)/1e6,
    policy:policy.slice(0,36),truncated:policy.length>36,notice:"由训练频数推算，非实际成功率。每步重读，未知结果不重复派发。"}
}
