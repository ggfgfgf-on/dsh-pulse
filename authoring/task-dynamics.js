import {taskCap} from "./task-capacity.js"
import {createHash} from "node:crypto"
import {z} from "zod"
import {locate} from "./task-world.js"
import {beginTransition,recordTransition} from "./task-map.js"

const n=z.number().int().min(0).max(255)
const sample=z.strictObject({key:z.string().regex(/^[a-f0-9]{64}$/),seen:n,failed:n,unknown:n,
  duration:z.number().int().min(0).max(60000),updated:z.number().int().positive().safe(),
  direction:z.enum(["local","other","mixed","none"])})
export const effectRows=z.array(sample).max(taskCap.memory).default([])
const norm=s=>(s??"").normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ")
const signature=(b,s)=>createHash("sha256").update(JSON.stringify(["pulse/outcomes/1",b.workspace,s.do,
  norm(s.target.role),norm(s.target.group),norm(s.target.label),s.expect?.state,
  norm(s.expect?.target.label),norm(s.expect?.target.group),s.expect?.target.slot===s.target.slot])).digest("hex")
function latestEffect(board,key){
  const r=board.outcomeMemory?.get(key),at=Date.now()
  return r&&r.updated<=at&&at-r.updated<30*86400000?r:null
}
export function freshEffects(b){
  const now=Date.now()
  return [...b.outcomeMemory?.values()??[]].filter(r=>r.updated<=now&&now-r.updated<30*86400000)
    .sort((a,b)=>b.updated-a.updated).slice(0,taskCap.memory)
}
export function expectation(b,s){
  if(!b.outcomeMemory?.size||s.do==="tap"||s.do==="observe")return null
  const r=latestEffect(b,signature(b,s))
  if(!r)return null
  const observations=r.seen+r.failed+r.unknown
  return {observations,readBack:r.seen,failed:r.failed,unknown:r.unknown,predictedWindows:r.direction,
    averageFeedbackMs:r.duration,reliability:(r.seen+1)/(observations+2),
    caution:r.failed+r.unknown>0&&r.failed+r.unknown>=r.seen,causal:false,historical:true}
}
export function beforeAction(board,node,scene){
  const step=node.step
  if(scene.canvas||scene.kind!=="desktop"||!step.expect||step.do==="tap"||step.do==="observe")return
  const expected=[step.expect,...step.also??[]]
  const prior=expected.map(c=>{const x=locate(scene,c.target).item;return {state:x?.state,ref:x?.ref}})
  node.effect={transition:beginTransition(board,scene,step),key:signature(board,step),binding:scene.binding,read:board.reads,prior,expected,
    prediction:expectation(board,step),started:null,operation:null,closed:false}
}
export function beginEffect(node){
  if(node.effect&&node.attempt&&!node.effect.closed&&node.effect.started===null){
    node.effect.started=performance.now();node.effect.operation=node.attempt
  }
}
export function closeEffect(board,node,result,scene){
  const e=node.effect
  if(!e||e.started===null||e.closed||node.attempt!==e.operation)return
  if(scene&&(scene.kind!=="desktop"||scene.binding!==e.binding||scene.canvas))return
  const elapsed=Math.min(60000,Math.ceil(performance.now()-e.started))
  const changes=[]
  if(scene)for(const [i,c] of e.expected.entries()){
    const x=locate(scene,c.target,node.pins.get("expect:"+i)).item
    if(!x||!x.stable||!x.enabled&&c.state!=="disabled"||e.prior[i].ref&&e.prior[i].ref!==x.ref)continue
    if(e.prior[i].state!==x.state)changes.push({slot:x.slot,condition:i+1,transition:e.prior[i].state===undefined?"appeared":"changed"})
  }
  const directions=new Set(changes.map(c=>c.slot===node.step.target.slot?"local":"other"))
  const direction=directions.size>1?"mixed":directions.values().next().value??"none"
  e.closed=true
  const previous=latestEffect(board,e.key)
  const row=previous?{...previous}:{key:e.key,seen:0,failed:0,unknown:0,duration:0,direction:"none"}
  const observed=result==="seen"&&changes.length>0?"seen":result==="failed"?"failed":"unknown"
  row[observed]=Math.min(255,row[observed]+1);row.updated=Date.now()
  if(observed==="seen"){
    row.direction=row.direction==="none"||row.direction===direction?direction:"mixed"
    row.duration=row.duration?Math.round(.7*row.duration+.3*elapsed):elapsed
  }
  const rows=[row,...freshEffects(board).filter(r=>r.key!==row.key)].slice(0,taskCap.memory)
  board.outcomeMemory=new Map(rows.map(r=>[r.key,r]))
  node.lastTransition=recordTransition(board,scene,e.transition,observed,elapsed)
  node.observedEffect={read:board.reads,fromRead:e.read,elapsedMs:elapsed,observed,changes,
    mismatch:!!e.prediction&&(e.prediction.predictedWindows!==direction||observed!=="seen"),
    historical:true,causal:false,businessConfirmed:false}
  node.effect=null
}
export function methodCheck(board,scene,choices){
  const decision={signal:[],recommendations:[]}
  if(scene.kind!=="desktop"||scene.canvas)return {}
  for(const c of choices){
    const s=c.node.step,match=expectation(board,s)
    if(!match)continue
    decision.signal.push({id:s.id,...match})
    if(!match.caution||s.do!=="press"||!s.alternatives?.length||!s.expect||c.node.attempts||s.stage||board.objective)continue
    for(const t of s.alternatives){
      const x=locate(scene,t).item
      if(!x?.stable||!x.enabled||x.op!=="press"||x.ref===c.ref||x.slot!==s.target.slot)continue
      const alt=expectation(board,{...s,target:t})
      if(!alt||alt.observations<2||alt.caution||alt.reliability<=match.reliability+.2)continue
      const id="other_"+board.reads+"_"+decision.recommendations.length
      if(board.retired.has(id)||board.nodes.has(id))continue
      decision.recommendations.push({forStep:s.id,prior:match,candidate:alt,requiresReview:true,
        preview:{action:"amend",version:board.version,patch:[{op:"replace",id:s.id,
          step:{id,do:"press",target:{...t,ref:x.ref},expect:s.expect}}]}})
    }
  }
  return decision.signal.length?{strategy:{predictions:decision.signal.slice(0,8),alternatives:decision.recommendations.slice(0,3),
    adviceOnly:true,automaticRetry:false}}:{}
}
