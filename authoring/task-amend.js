import {taskCap} from "./task-capacity.js"
import {compensation} from "./task-corroborate.js"
import {randomUUID} from "node:crypto"
import {z} from "zod"
import {locate,editBudget} from "./task-world.js"
import {assess,assessContract} from "./task-outcome.js"

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const unique=values=>[...new Set(values)]
const closed=new Set(["observed","same","matched","postcondition","user-confirmed"])
const risky=n=>n.attempts||n.redacted||n.rejected||n.exploration||n.correction||n.reissued||n.status==="withdrawn"||n.status==="retired"
const active=n=>!closed.has(n.status)
const desktop=s=>(s.source??"desktop")==="desktop"&&s.do!=="tap"
const fail=(reason,info={})=>({changed:false,reason,...info,authorized:false,dispatched:false})

export function amendment(step,name){
  return z.array(z.discriminatedUnion("op",[
    z.strictObject({op:z.literal("add"),step}),
    z.strictObject({op:z.literal("compensate"),id:name,newId:name}),
    z.strictObject({op:z.literal("insert"),id:name,step}),
    z.strictObject({op:z.literal("replace"),id:name,step}),
    z.strictObject({op:z.literal("reissue"),id:name,newId:name}),
    z.strictObject({op:z.literal("remove"),id:name}),
    z.strictObject({op:z.literal("first"),id:name}),
    z.strictObject({op:z.literal("depend"),id:name,after:z.array(name).min(1).max(16)}),
    z.strictObject({op:z.literal("satisfy"),id:name,condition:z.number().int().min(1).max(6),newId:name})
  ])).min(1).max(48)
}

// An unsatisfied current-state guard is not permission to click. Only a
// unique native state transition can be proposed, with its own postcondition.
function prerequisite(board,node,scene){
  const {block,step:s}=node
  if(board.generated||s.stage===s.id||!active(node)||risky(node)||!desktop(s)||node.boundLease!==scene.binding||
     block?.reason!=="state"||!/^when:[0-5]$/.test(block.field)||board.trails.has(s.id))return null
  const i=Number(block.field.slice(5)),rule=s.when?.[i],pin=node.pins.get(block.field)
  if(!rule||!pin)return null
  const x=locate(scene,rule.target,pin).item
  if(!x?.enabled||x.state!==block.actual||x.state===rule.state||!s.target.slot||x.slot!==s.target.slot&&(!s.searchWindows?.includes(x.slot)||rule.target.slot!==x.slot||!rule.target.role))return null
  const valid=x.op==="toggle"&&["off","on"].includes(x.state)&&["on","off"].includes(rule.state)||
    x.op==="branch"&&x.state==="collapse"&&rule.state==="expand"||
    x.op==="tab"&&x.family&&x.state==="unselected"&&rule.state==="select"
  if(!valid)return null
  const conflicts=target=>{
    const item=locate(scene,target).item
    return item&&(item.ref===pin||x.op==="tab"&&item.family===x.family)
  }
  const candidates=[...board.nodes.values()].filter(n=>n.step.do!=="observe"&&conflicts(n.step.target))
  const provider=candidates[0]
  if(provider&&(candidates.length!==1||provider===node||!active(provider)||risky(provider)||provider.step.do!==rule.state||
      provider.boundLease!==scene.binding||provider.pins.get("target")!==pin||provider.status!=="ready"||
      affectedSteps(board,[s.id]).includes(provider.step.id)))return null
  if([...s.reject??[],...board.objective?.reject??[]].some(g=>g.state===rule.state&&conflicts(g.target)))return null
  if([...board.objective?.goals??[],...s.when.filter((_,index)=>index!==i)].some(g=>
    conflicts(g.target)&&!["visible","enabled"].includes(g.state)&&(g.state!==rule.state||locate(scene,g.target).item?.ref!==pin)))return null
  return {id:s.id,condition:i+1,do:rule.state,actual:x.state,slot:x.slot,ref:pin,role:x.op,requiresReview:true,
    ...(provider?{op:"depend",after:[provider.step.id]}:{op:"satisfy"})}
}

export function findPrerequisites(board,scene){
  if(board.generated||scene.canvas||board.objective&&board.objective.source!=="desktop"||board.nodes.size>=taskCap.nodes||board.reads>board.readLimit-5||scene.remainingReads<5||board.offers>=board.offerLimit||
      [...board.nodes.values()].some(n=>active(n)&&(n.exploration||n.redacted||!desktop(n))))return []
  return [...board.nodes.values()].map(n=>prerequisite(board,n,scene)).filter(Boolean)
}

// The graph is already in topological order. Only historical dependencies
// propagate here; live when/expect conditions must be checked separately.
export function affectedSteps(board,ids){
  const affected=new Set(ids),result=[]
  for(const n of board.nodes.values()){
    if(affected.has(n.step.id)||!active(n)||!n.step.after?.some(id=>affected.has(id)))continue
    affected.add(n.step.id);result.push(n.step.id)
  }
  return result
}

function combine(original,extra){
  const rules=[...(original??[])]
  for(const rule of extra??[])if(!rules.some(r=>same(r,rule)))rules.push(rule)
  return rules
}
function substitute(old,step){
  const effects=combine([old.expect,...old.also??[]].filter(Boolean),[step.expect,...step.also??[]].filter(Boolean))
  const when=combine(old.when,step.when),reject=combine(old.reject,step.reject)
  if(effects.length>6||when.length>6||reject.length>6)throw Error("合并后的条件超出上限，请拆分。")
  return {...step,...(old.settle||step.settle?{settle:Math.max(old.settle??1,step.settle??1)}:{}),after:unique([...old.after??[],...step.after??[]]),when,reject,
    ...(effects.length?{expect:effects[0],also:effects.slice(1)}:{})}
}
function bind(scene,s,pins){
  const check=(field,target,required=false)=>{
    const hit=locate(scene,target,pins.get(field))
    if(hit.status==="missing"&&!required&&!target.ref)return null
    if(!hit.item)throw Error(s.id+" 的 "+field+" 没有唯一稳定的原对象（"+hit.status+"）。")
    pins.set(field,hit.item.ref);return hit.item
  }
  if(!s.target.slot||!scene.items.some(x=>x.slot===s.target.slot&&x.stable))throw Error(s.id+" 需要已共享的明确窗口。")
  if(s.stage===s.id){
    const proof=assess(scene,[{target:s.target,state:s.state},...s.when??[]],s.reject??[],pins,0)
    if(["uncertain","rejected"].includes(proof.verdict))throw Error(s.id+" 的阶段条件不明确或遇到失败信号。")
    return proof.results[0]?.ref??null
  }
  const x=check("target",s.target,!s.after?.length&&s.do!=="observe")
  const roles={on:["toggle"],off:["toggle"],expand:["branch"],collapse:["branch"],select:["tab","item","radio"],
    copy:["fill"],fill:["fill"],up:["scroll"],down:["scroll"],press:["press"],set:["range"]}
  if(x&&s.do!=="observe"&&!roles[s.do]?.includes(x.op))throw Error(s.id+" 操作与现场控件类型不符。")
  if(!x&&s.do!=="observe"&&!s.target.role)throw Error(s.id+" 暂不可见，须指定角色和前置步骤。")
  if(s.from){
    const from=check("from",s.from,true)
    if(from.op!=="fill"||from.ref===x?.ref)throw Error(s.id+" 的来源需为另一处可核对的输入框。")
  }
  for(const [i,g] of (s.when??[]).entries())check("when:"+i,g.target)
  if(s.do==="observe"&&s.target.role==="text"&&!scene.textIncluded)throw Error(s.id+" 需要已共享可见文字。")
  const desired=[s.expect,...s.also??[]].filter(Boolean)
  const proof=assess(scene,desired,s.reject??[],pins,0)
  const keyOf=(g,i,field)=>pins.get(field+":"+i)??JSON.stringify(g.target)
  const denied=new Map()
  for(const [i,g] of (s.reject??[]).entries()){
    const key=keyOf(g,i,"reject"),set=denied.get(key)??new Set();set.add(g.state);denied.set(key,set)
  }
  const required=new Map()
  for(const [i,g] of desired.entries()){
    const key=keyOf(g,i,"expect")
    if(denied.get(key)?.has(g.state))throw Error(s.id+" 存在相同的成功与禁止条件。")
    if(["visible","enabled"].includes(g.state))continue
    if(required.has(key)&&required.get(key)!==g.state)throw Error(s.id+" 在同一对象上要求了相互矛盾的结果。")
    required.set(key,g.state)
  }
  if(["uncertain","rejected"].includes(proof.verdict))throw Error(s.id+" 有失败信号或核验条件不明确。")
  return x?.ref??null
}
function compose(board,scene,patch,compile){
  const o=board.objective,nodes=[...board.nodes.values()]
  if(board.generated||scene.kind!=="desktop"||scene.canvas||o&&o.source!=="desktop"||
     nodes.some(n=>active(n)&&(!desktop(n.step)||n.redacted||n.exploration)))return fail("need-manual-control-plan")
  if(board.channel||board.waiting()||board.hasRetired()||scene.hold||scene.changes?.block)return fail("check-previous")
  if(o?.binding&&o.binding!==scene.binding||nodes.some(n=>active(n)&&n.boundLease&&n.boundLease!==scene.binding))return fail("different-scene")
  const objectivePins=new Map(o?.pins)
  if(o){
    const proof=assessContract(scene,o,objectivePins,board.reads)
    if(proof.verdict!=="waiting")return fail(proof.verdict==="met"?"already-at-goal":"check-objective",{proof})
  }
  const resuming=patch.some(edit=>edit.op==="reissue")
  if(resuming&&(patch.some(edit=>edit.op!=="reissue")||patch.length+board.offers>board.offerLimit))return fail("separate-unsent-revision")
  const graph=new Map(nodes.map(n=>[n.step.id,n.step])),taken=new Set(),renamed=new Map()
  const changes=new Map(),added=new Set(),removed=[],bindings=new Map(),guards=new Set()
  let first=null
  for(const edit of patch){
    const {id,op}=edit,n=id&&board.nodes.get(id),old=n?.step
    if(op==="compensate"){
      if(patch.length!==1||!n||board.inverse?.id!==id||n.amendment?.op==="compensate")return fail("check-original-control")
      const {step}=compensation(board,scene,closed,edit.newId)
      if(!step)return fail("cannot-restore-control",{id})
      graph.set(step.id,step);added.add(step.id);changes.set(step.id,{op,forStep:id});continue
    }
    if(id){
      if(!n||!active(n)||!resuming&&risky(n)||taken.has(id)||board.trails.has(id))return fail("protected-or-duplicate-step",{id})
      if(resuming){
        const fresh=edit.newId
        if(n.status!=="withdrawn"||n.unsentLease!==scene.binding||n.boundLease!==scene.binding||n.redacted||n.reissued||
           n.exploration||n.correction||n.rejected||!n.pins.get("target")||
           !["fill","copy","on","off","set"].includes(old.do)||old.from&&!n.pins.get("from"))return fail("not-known-unsent",{id})
        if(board.nodes.has(fresh)||board.retired.has(fresh)||added.has(fresh))return fail("need-new-control-step-id",{id:fresh})
        const hit=locate(scene,old.target,n.pins.get("target")).item
        if(!hit?.enabled||hit.state==="unavailable")return fail("target-changed",{id})
        const step={...old,id:fresh,target:{...old.target,slot:hit.slot}}
        if(old.from){
          const source=locate(scene,old.from,n.pins.get("from")).item
          if(!source?.enabled||source.op!=="fill"||source.ref===hit.ref)return fail("source-changed",{id})
          step.from={...old.from,slot:source.slot}
        }
        graph.delete(id);graph.set(fresh,step);renamed.set(id,fresh);removed.push(id);taken.add(id)
        added.add(fresh);bindings.set(fresh,new Map(n.pins));changes.set(fresh,{op,forStep:id});continue
      }
      if(old.stage===id&&!["insert","depend"].includes(op))return fail("preserve-stage-check",{id})
      taken.add(id)
    }
    if(op==="first"){
      if(first||old.after?.some(key=>active(board.nodes.get(key))))return fail("not-independent",{id})
      first=id;changes.set(id,{op});continue
    }
    if(op==="remove"){graph.delete(id);removed.push(id);continue}
    if(op==="depend"){
      const after=unique([...old.after??[],...edit.after])
      if(after.length===(old.after?.length??0))return fail("unchanged-dependencies",{id})
      graph.set(id,{...old,after});changes.set(id,{op});continue
    }
    let step=edit.step
    if(op==="satisfy"){
      const hint=prerequisite(board,n,scene)
      if(!hint||hint.op!=="satisfy"||hint.condition!==edit.condition||guards.has(hint.ref))return fail("guard-changed",{id})
      guards.add(hint.ref)
      const rule=old.when[hint.condition-1],target={...rule.target,slot:hint.slot,role:hint.role,ref:hint.ref}
      step={id:edit.newId,do:hint.do,target,when:[{target,state:hint.actual}],expect:{target,state:hint.do},reject:old.reject}
    }
    if(step.do==="press"&&!step.expect&&!(op==="replace"&&old.expect))return fail("need-effect",{id:step.id})
    if(!desktop(step)||board.nodes.has(step.id)||board.retired.has(step.id)||added.has(step.id))
      return fail("need-new-control-step-id",{id:step.id})
    if(step.stage||!old&&nodes.some(n=>n.step.stage))return fail("insert-within-stage",{id:step.id})
    if(old?.stage)step={...step,stage:old.stage}
    if(op==="replace"){
      if(old.fileEvidence&&!step.fileEvidence)return fail("preserve-file-hint",{id})
      if(old.receipt&&!step.receipt)return fail("preserve-business-proof",{id})
      if(step.do==="observe"&&old.do!=="observe"||old.do==="observe"&&step.do!=="observe")return fail("keep-observation",{id})
      if(old.do==="observe"&&(old.state??"visible")!==(step.state??"visible"))return fail("keep-observation",{id})
      step=substitute(old,step);renamed.set(id,step.id);removed.push(id);graph.delete(id)
      // Original rules come first in substitute, so these pin indices remain valid.
      const prior=new Map(n.pins)
      if(!same(step.target,old.target))prior.delete("target")
      if(!same(step.from,old.from))prior.delete("from")
      bindings.set(step.id,prior)
    }else if(id){
      const reject=combine(old.reject,step.reject)
      if(reject.length>6||reject.length&&step.do!=="observe"&&!step.expect)return fail("preserve-guard",{id})
      step={...step,after:unique([...old.after??[],...step.after??[]]),reject}
      bindings.set(step.id,new Map([...n.pins].filter(([key])=>key.startsWith("reject:"))))
      graph.set(id,{...old,after:[step.id]});changes.set(id,{op:"depend"})
    }
    graph.set(step.id,step);added.add(step.id);changes.set(step.id,{op,...(id?{forStep:id}:{})})
  }
  if(!graph.size||graph.size+board.archive.length>taskCap.nodes||board.retired.size+removed.length>128)return fail("task-budget")
  // Retarget all consumers as one operation. Never drop an edge as a side
  // effect of deleting a step, even if another prerequisite remains.
  for(const [id,step] of graph){
    const after=unique((step.after??[]).map(key=>renamed.get(key)??key))
    const missing=after.filter(key=>!graph.has(key))
    if(missing.length)return fail("dependent-step",{id,missing})
    if(same(after,step.after??[]))continue
    const node=board.nodes.get(id)
    if(node&&(!active(node)||risky(node)||board.trails.has(id)))return fail("protected-consumer",{id})
    graph.set(id,{...step,after});if(!changes.has(id))changes.set(id,{op:"depend"})
  }
  const ordered=[...graph.values()]
  if(first)ordered.unshift(...ordered.splice(ordered.indexOf(graph.get(first)),1))
  const steps=compile(ordered),preview=[],targets=new Map()
  for(const s of steps){
    const change=changes.get(s.id);if(!change)continue
    const prior=board.nodes.get(s.id),pins=bindings.get(s.id)??new Map(prior?.pins)
    const ref=bind(scene,s,pins);bindings.set(s.id,pins)
    if(added.has(s.id)&&s.do!=="observe"){
      if(nodes.some(n=>!((resuming||change.op==="compensate")&&change.forStep===n.step.id)&&n.step.do!=="observe"&&(closed.has(n.status)||risky(n))&&
        (same(s.target,n.step.target)||ref&&(n.pins.get("target")===ref||locate(scene,n.step.target).item?.ref===ref))))
        return fail("prior-action-needs-review",{id:s.id})
      if(ref&&targets.has(ref))return fail("duplicate-action",{id:s.id,other:targets.get(ref)})
      if(ref)targets.set(ref,s.id)
    }
    preview.push({id:s.id,...change,do:s.do,settle:s.settle,slot:s.target.slot,label:s.target.label,group:s.target.group,
      ...(s.from?{from:{slot:s.from.slot,label:s.from.label,group:s.from.group}}:{}),
      located:!!ref,after:s.after??[],when:s.stage===s.id?0:s.when?.length??0,checks:s.stage===s.id?1+(s.when?.length??0):s.expect?1+(s.also?.length??0):0,
      reject:s.reject?.length??0,...(s.value!==undefined?{valueOmitted:true}:{})})
  }
  return {steps,changes,bindings,objectivePins,summary:{removed,steps:preview,first,
    affected:affectedSteps(board,[...taken]),preservedHistory:nodes.filter(n=>!active(n)).map(n=>n.step.id),
    goals:o?.goals.length??0,reject:o?.reject.length??0}}
}

function expirePreview(board,id){if(board.retargetPreview?.id===id)board.retargetPreview=null}

export function amend(board,scene,args,compile){
  const prior=board.retargetPreview;board.retargetPreview=null
  if(args.changeId&&(!prior||prior.kind!=="amend"||prior.id!==args.changeId||prior.version!==board.version||
     prior.epoch!==board.epoch||prior.lease!==scene.binding||prior.stamp!==scene.stamp||
     prior.read+1!==board.reads||performance.now()>=prior.until))return fail("preview-expired")
  const patch=args.patch??prior.patch
  const change=compose(board,scene,patch,compile)
  if(!change.steps)return change
  const {steps,changes,bindings,objectivePins,summary}=change
  const issue=editBudget(board,scene.remainingReads,args.changeId?"adopt":"preview")
  if(issue)return fail(issue)
  if(!args.changeId){
    const id=randomUUID()
    board.retargetPreview={id,kind:"amend",version:board.version,epoch:board.epoch,lease:scene.binding,
      stamp:scene.stamp,read:board.reads,until:performance.now()+60000,patch,summary}
    // An abandoned proposal may contain a replacement value. Expire the
    // payload even if the model makes no further tool calls.
    const timer=setTimeout(expirePreview,60000,board,id)
    timer.unref?.()
    return {version:board.version,changed:false,changeId:id,preview:summary,next:"amend",authorized:false,dispatched:false}
  }
  if(!same(prior.summary,summary)||performance.now()>=prior.until)return fail("preview-changed")
  board.plan(steps,true,{localRoute:true})
  for(const id of summary.removed)board.retired.add(id)
  if(board.objective){board.objective.pins=objectivePins;board.objective.binding=scene.binding}
  for(const [id,detail] of changes){
    const n=board.nodes.get(id);n.amendment=detail;n.pins=bindings.get(id);n.boundLease=scene.binding
    if(detail.op==="compensate"){n.correction=true;n.restoreLease=scene.binding;board.inverse=null}
    if(detail.op==="reissue"){n.reissued=detail.forStep;n.restoreLease=scene.binding}
  }
  return {...board.status(),changed:true,revision:summary,next:"observe",dispatched:false}
}
