import {taskCap} from "./task-capacity.js"
import {locate} from "./task-world.js"
import {assess, fits} from "./task-outcome.js"

const normalize=s=>(s??"").normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ")
export const command=(op,state)=>{
  if(op==="toggle"&&["on","off"].includes(state))return state
  if(op==="branch"&&["expand","collapse"].includes(state))return state
  if(["tab","radio","item"].includes(op)&&state==="select")return state
  return null
}
const stop=(reason,extra={})=>({generated:false,reason,...extra,next:"inspect",authorized:false,dispatched:false})
const done=new Set(["observed","same","matched","postcondition","user-confirmed"])

// The caller chooses objective states. Only state-addressed native
// operations are synthesized. Names, alerts and fuzzy hints cannot specify verbs.
export function prepareGoals(board,args,scene,pins=new Map(),revising=false){
  if(scene.kind!=="desktop"||scene.canvas||scene.hold||scene.changes?.block)return stop(scene.hold??scene.changes?.block?.reason??"need-controls")
  const proof=assess(scene,args.goals,args.reject??[],pins,board.reads)
  if(!revising&&proof.verdict==="met")return {...stop("already-at-goal",{proof}),next:"verify",businessConfirmed:false}
  if(!["waiting","met"].includes(proof.verdict))return stop(proof.problem?.reason??proof.verdict,{proof})
  const rows=[],used=new Map(),choices=new Map()
  if(proof.verdict!=="met"&&(board.reads>board.readLimit-3||scene.remainingReads<3))return stop("insufficient-reads")
  for(const [i,g] of args.goals.entries()){
    const {target,state}=g,number=i+1
    const match=locate(scene,target),item=match.item,slot=item?.slot??target.slot
    if(!slot||!scene.items.some(x=>x.slot===slot&&x.stable))return stop("need-window",{number})
    if(!item&&(match.status!=="missing"||target.ref))return stop(match.status,{number})
    const op=item?.op??normalize(target.role),action=command(op,state)
    if(action==="select"&&item&&!item.family)return stop("unconfirmed-selection",{number})
    if(action&&args.reject?.some(r=>r.state===state&&(item?locate(scene,r.target).item?.ref===item.ref:
       normalize(r.target.label)===normalize(target.label)&&(!r.target.slot||r.target.slot===slot))))return stop("contradictory-goal",{number})
    if(!action&&!["visible","enabled","disabled","unselected"].includes(state))
      return stop("explicit-step-required",{number,observedRole:op})
    const key=item?.ref??JSON.stringify([slot,op,normalize(target.group),normalize(target.label)])
    if(used.has(key))return stop("duplicate-target",{numbers:[used.get(key),number]})
    used.set(key,number)
    if(action==="select"&&item?.family){
      if(choices.has(item.family))return stop("exclusive-selection",{numbers:[choices.get(item.family),number]})
      choices.set(item.family,number)
    }
    // Freeze a concrete slot even when the original unique selector omitted it.
    const spec={...target,slot,role:target.role??(op||undefined)}
    const step=action?{id:"goal_"+number,do:action,target:spec,expect:{target:spec,state}}:
      {id:"goal_"+number,do:"observe",target:spec,state}
    rows.push({step,item,op,number,reason:!item?"not-visible":fits(item,state)?"already-satisfied":action?"state-change":"read-only"})
  }
  for(const row of rows){
    const s=row.step,group=normalize(s.target.group??row.item?.group)
    if(!group)continue
    const parents=rows.filter(p=>p!==row&&p.item&&p.item.slot===s.target.slot&&normalize(p.item.label)===group&&
      (p.op==="tab"&&p.step.do==="select"||p.op==="branch"&&p.step.do==="expand"))
    if(parents.length===1){s.after=[parents[0].step.id];s.when=[parents[0].step.expect]}
    if(parents.length>1)return stop("ambiguous-group",{number:row.number})
  }
  // Reject mutually dependent group captions even when their labels are unique.
  const byId=new Map(rows.map(r=>[r.step.id,r.step]))
  for(const row of rows){
    let current=row.step;const seen=new Set()
    while(current){if(seen.has(current.id))return stop("group-cycle",{number:row.number});seen.add(current.id);current=byId.get(current.after?.[0])}
  }
  const goals=rows.map(({step},i)=>({target:step.target,state:args.goals[i].state}))
  return {rows,goals,pins,proof}
}

export function deriveGoals(board,args,scene){
  const proposal=prepareGoals(board,args,scene)
  if(!proposal.rows)return proposal
  board.plan(proposal.rows.map(r=>r.step),false,{goals:proposal.goals,reject:args.reject})
  return bindGoals(board,scene,proposal)
}

export function bindGoals(board,scene,{rows,pins},fixed=new Set()){
  board.objective.binding=scene.binding;board.objective.pins=pins
  board.generated={lease:scene.binding,rows:[],fixed}
  for(const n of board.nodes.values())delete n.goalNumber
  for(const {step,item,number,reason} of rows){
    const node=board.nodes.get(step.id);node.boundLease=scene.binding;node.goalNumber=number
    if(item){node.pins.set("target",item.ref);if(step.expect)node.pins.set("expect:0",item.ref)}
    if(step.after?.length){
      const parent=rows.find(row=>row.step.id===step.after[0])
      if(parent?.item&&step.when?.length&&!node.pins.has("when:0"))node.pins.set("when:0",parent.item.ref)
    }
    board.generated.rows.push({number,id:step.id,reason,slot:step.target.slot,do:step.do,after:step.after??[]})
  }
  return {generated:true,plan:board.generated.rows,...board.status(),next:"observe",dispatched:false}
}

// Revealing hidden controls can introduce a second name for the same object,
// or two goals in one single-selection group. Detect that before any write.
export function goalConflict(board,scene){
  if(!board.generated||board.generated.lease!==scene.binding||!board.objective)return null
  const refs=new Set(),groups=new Set()
  for(const goal of board.objective.goals){
    const item=locate(scene,goal.target).item;if(!item)continue
    if(refs.has(item.ref))return "goal-collision"
    refs.add(item.ref)
    if(goal.state==="select"&&item.enabled){
      if(!item.family||groups.has(item.family))return "goal-collision"
      groups.add(item.family)
    }
    if(board.objective.reject.some(rule=>rule.state===goal.state&&locate(scene,rule.target).item?.ref===item.ref))return "goal-collision"
  }
  return null
}

// Report regression only on the original instance and only after fresh evidence.
export function goalChanges(board,scene,proof,adopting=false){
  const g=board.generated,changes=[]
  if(!g||g.lease!==scene.binding||scene.hold||scene.changes?.block||proof?.verdict!=="waiting"||board.waiting()||board.hasRetired())return changes
  const need=adopting?3:4
  const budget=board.readLimit-board.reads>=need&&scene.remainingReads>=need&&board.offers<board.offerLimit&&board.nodes.size<taskCap.nodes
  for(const r of proof.results){
    const row=g.rows[r.number-1],node=board.nodes.get(row?.id)
    if(!node||!done.has(node.status)||r.ok||node.rejected)continue
    const {step}=node,item=locate(scene,step.target,node.pins.get("target")).item
    const exact=!!item&&r.ref===item.ref&&node.pins.get("target")===item.ref&&item.enabled&&r.reason==="state"
    const open=exact&&command(item.op,r.expected)===step.do&&!g.fixed.has(r.number)&&!
      [...board.nodes.values()].some(n=>n!==node&&n.step.do!=="observe"&&locate(scene,n.step.target).item?.ref===r.ref)
    changes.push({number:r.number,id:step.id,expected:r.expected,actual:r.actual,reason:r.reason,
      ...(open&&budget?{repairGoal:r.number,next:"revise"}:{next:"inspect"})})
  }
  return changes
}

export function repairGoal(board,scene,prior){
  if(!prior||scene.hold||scene.changes?.block||board.stopReason||board.waiting()||board.hasRetired()||
     !board.drift.some(r=>r.repairGoal===prior.number&&r.actual===prior.actual))
    throw Error("目标变化已失效或另有待核对动作，请重新观察。")
  const original=board.nodes.get(prior.id),s=original.step,id="restore_"+s.id
  if(board.nodes.has(id)||board.retired.has(id))throw Error("此目标已修订过，请人工检查。")
  const replacement={...s,id,after:[s.id]}
  board.plan([...board.nodes.values()].map(n=>n.step).concat(replacement),true,{localRoute:true})
  const node=board.nodes.get(id);node.pins=new Map(original.pins);node.boundLease=scene.binding;node.correction=true;node.goalNumber=prior.number
  delete original.goalNumber;board.generated.fixed.add(prior.number);board.generated.rows[prior.number-1].id=id
  return {...board.status(),revision:{kind:"repair-state",prior:s.id,inserted:id},next:"observe",dispatched:false}
}
