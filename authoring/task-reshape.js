import {taskCap} from "./task-capacity.js"
import {randomUUID} from "node:crypto"
import {locate,editBudget} from "./task-world.js"
import {gate} from "./task-stages.js"
import {outcomeObjective,prepareOutcomes,bindOutcomes} from "./task-frontier.js"

const fail=(reason,extra={})=>({changed:false,reason,...extra,dispatched:false,authorized:false})
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const fold=x=>(x??"").normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ")
const key=t=>JSON.stringify([t.slot,fold(t.role),fold(t.group),fold(t.label)])
const field=i=>"expect:"+i
const strip=({label,group,role,slot,aliases})=>({slot,role,label,group,aliases})
const describe=c=>({target:strip(c.target),state:c.state})
const summary=({step:s,status,attempts,omitted})=>({id:s.id,stage:s.stage,do:s.do,status,attempts,
  target:strip(s.target),...(omitted?{skippedAsMet:true}:{})})
const conditions=o=>o.goals.map((g,i)=>({...describe(g),number:i+1,needs:o.links[i],searchWindows:o.search?.[i]??[]}))

// Match the same selected object before falling back to its stable description.
// Reordering, changing a prerequisite or rewording a selector grants no retry.
function inherit(board,o,scene){
  const old=board.objective,kept=[],added=[],claimed=new Set()
  for(const [j,g] of o.goals.entries()){
    const item=locate(scene,g.target).item
    const prior=old.goals.flatMap((p,i)=>{
      const pin=old.pins.get(field(i))
      return key(p.target)===key(g.target)||item&&pin===item.ref?[i]:[]
    })
    if(!prior.length){added.push(j+1);continue}
    const i=prior[0],pin=old.pins.get(field(i))
    if(prior.length!==1||claimed.has(i))throw Error("新旧目标无法唯一对应，请区分控件标签和分组。")
    claimed.add(i)
    if(pin)o.pins.set(field(j),pin)
    if(g.state!==old.goals[i].state){added.push(j+1);continue}
    if(old.seen.has(i+1))o.seen.add(j+1)
    if(old.repaired.has(i+1))o.repaired.add(j+1)
    if(old.manual.has(i+1))o.manual.add(j+1)
    if(old.witness.has(i+1))o.witness.set(j+1,old.witness.get(i+1))
    kept.push({from:i+1,to:j+1})
  }
  for(const [i,c] of o.reject.entries()){
    const j=old.reject.findIndex(r=>key(c.target)===key(r.target))
    const ref=old.pins.get("reject:"+j);if(ref)o.pins.set("reject:"+i,ref)
  }
  for(const [i,g] of o.goals.entries()){
    const current=locate(scene,g.target).item
    if(board.spent.some(c=>c.state===g.state&&(key(c.target)===key(g.target)||current&&locate(scene,c.target).item?.ref===current.ref))){
      o.seen.add(i+1);o.repaired.add(i+1)
    }
  }
  const dropped=old.goals.flatMap((_,i)=>kept.some(p=>p.from===i+1)?[]:[i+1])
  return {kept,added,dropped}
}

function compose(board,scene,args,finish,compile){
  const old=board.objective,nodes=[...board.nodes.values()]
  if(!old?.links||old.binding!==scene.binding||scene.canvas||scene.hold||scene.changes?.block||board.group||
    board.waiting()||board.hasRetired()||board.channel)return fail("need-stable-controls")
  const o=outcomeObjective(args.outcomes,args.reject??old.reject,scene);o.binding=scene.binding
  const mapping=inherit(board,o,scene)
  const passed=new Set(nodes.filter(n=>gate(n.step)&&finish.has(n.status)).map(n=>n.step.id))
  const kept=nodes.filter(n=>passed.has(n.step.stage)),tail=nodes.filter(n=>!passed.has(n.step.stage))
  if(kept.some(n=>!finish.has(n.status)))return fail("inconsistent-stage-history")
  const archived=tail.filter(n=>finish.has(n.status)),removed=tail.filter(n=>!finish.has(n.status))
  if(removed.some(n=>n.attempts&&!["withdrawn","withheld"].includes(n.status)))return fail("check-previous")
  if(board.retired.size+tail.length>128)return fail("retired-budget")
  const previous=[...passed].at(-1)??null
  const plan=prepareOutcomes(board,scene,args,o,previous,true)
  if(!plan.steps)return fail(plan.reason,{problem:plan.proof?.problem})
  if(plan.steps.length+kept.length+archived.length+board.archive.length>taskCap.nodes||plan.outline.length+passed.size>taskCap.stages)return fail("graph-budget")
  const ordered=compile([...kept.map(n=>n.step),...plan.steps])
  const work=plan.steps.filter(s=>!gate(s))
  if(work.length>board.offerLimit-board.offers)return fail("action-budget")
  const priorActions=nodes.filter(n=>finish.has(n.status)&&!n.omitted&&!gate(n.step)&&n.step.do!=="observe")
  for(const s of work){
    if(!["press","fill","copy","set"].includes(s.do))continue
    const ref=locate(scene,s.target).item?.ref
    if(board.archive.some(n=>!n.skippedAsMet&&n.do===s.do&&key(n.target)===key(s.target))||
       priorActions.some(n=>n.step.do===s.do&&(key(n.step.target)===key(s.target)||ref&&n.pins.get("target")===ref)))
      return fail("explicit-action-already-completed",{id:s.id})
  }
  const preview={...mapping,before:conditions(old),after:conditions(o),
    oldReject:old.reject.map(describe),reject:o.reject.map(describe),rejectChanged:!same(old.reject,o.reject),
    preserved:kept.map(n=>n.step.id),archived:archived.map(summary),retired:removed.map(n=>n.step.id),
    removedActions:removed.filter(n=>!gate(n.step)).map(n=>({...summary(n),from:n.step.from&&strip(n.step.from)})),
    omitted:plan.frontier.omitted,explicit:[...o.manual],repaired:[...o.repaired],
    nextStages:plan.outline,actions:work.map(s=>({id:s.id,do:s.do,settle:s.settle,stage:s.stage,after:s.after,
      target:strip(s.target),from:s.from&&strip(s.from),when:s.when?.map(describe),expect:s.expect&&describe(s.expect),
      also:s.also?.map(describe),reject:s.reject?.map(describe),...(s.value!==undefined?{valueOmitted:true}:{})}))}
  return {ordered,o,plan,preview,archived,tail}
}

function expire(board,id){if(board.retargetPreview?.id===id)board.retargetPreview=null}

export function reshape(board,scene,args,finish,compile){
  const prior=board.retargetPreview;board.retargetPreview=null
  if(args.changeId&&(!prior||prior.kind!=="reshape"||args.changeId!==prior.id||prior.version!==board.version||
     prior.lease!==scene.binding||prior.stamp!==scene.stamp||prior.epoch!==board.epoch||prior.read+1!==board.reads||
     performance.now()>=prior.until))return fail("preview-expired")
  const proposal=args.changeId?prior.proposal:args
  const result=compose(board,scene,proposal,finish,compile)
  if(!result.ordered)return result
  const {preview,o,plan,ordered,archived,tail}=result
  const issue=editBudget(board,scene.remainingReads,args.changeId?"adopt":"preview")
  if(issue)return fail(issue)
  if(!args.changeId){
    const id=randomUUID()
    board.retargetPreview={kind:"reshape",id,version:board.version,proposal,preview,epoch:board.epoch,
      read:board.reads,until:performance.now()+60000,lease:scene.binding,stamp:scene.stamp}
    setTimeout(expire,60000,board,id).unref?.()
    return {changed:false,changeId:id,preview,next:"reshape",authorized:false,dispatched:false}
  }
  if(!same(prior.preview,preview)||performance.now()>=prior.until)return fail("preview-changed")
  board.plan(ordered,true,{localRoute:true,archive:new Set(archived.map(n=>n.step.id))})
  board.archive.push(...archived.map(summary))
  for(const n of tail)board.retired.add(n.step.id)
  board.scouting=null
  bindOutcomes(board,o,scene,plan)
  return {...board.status(),changed:true,revision:preview,frontier:plan.frontier,next:"observe",dispatched:false}
}
