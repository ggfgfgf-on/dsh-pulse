import {taskCap} from "./task-capacity.js"
import {randomUUID} from "node:crypto"
import {z} from "zod"
import {check,locate} from "./task-world.js"
import {prepareGoals,bindGoals} from "./task-goals.js"

const number=z.number().int().min(1).max(taskCap.goals)
export const edits=z.array(z.discriminatedUnion("op",[
  z.strictObject({op:z.literal("add"),goal:check}),
  z.strictObject({op:z.literal("replace"),number,goal:check}),
  z.strictObject({op:z.literal("remove"),number}),
  z.strictObject({op:z.literal("first"),number})
])).min(1).max(taskCap.goals)
const complete=new Set(["observed","matched","same","postcondition","user-confirmed"])
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const nameOf=t=>[t.slot,t.group,t.label.normalize("NFKC").toLowerCase().trim()]
const fail=reason=>({changed:false,reason,authorized:false,dispatched:false,next:"inspect"})

// Numbers always refer to the old revision, never a partially edited array.
function compose(board,scene,patch){
  const {generated:g,objective:o}=board
  if(!g||!o||g.lease!==scene.binding||o.binding!==scene.binding||scene.canvas||scene.kind!=="desktop")return fail("need-original-goal-plan")
  if(board.waiting()||board.hasRetired()||board.channel||scene.hold||scene.changes?.block)return fail("check-previous")
  const nodes=[...board.nodes.values()],history=nodes.filter(n=>complete.has(n.status))
  if(nodes.some(n=>!complete.has(n.status)&&(!n.goalNumber||n.exploration||n.redacted)))return fail("finish-navigation-or-revise")
  const original=g.rows.map((r,i)=>({old:i+1,node:board.nodes.get(r.id),goal:o.goals[i]}))
  const next=original.map(entry=>({...entry})),touched=new Set(),removed=[]
  let first=null
  for(const e of patch){
    if(e.op==="add"){next.push({goal:e.goal,op:e.op});continue}
    const row=next[e.number-1]
    if(e.number>original.length||!row||touched.has(e.number))throw Error("目标号不存在或重复，请按改口前的编号提供一次修改。")
    if(complete.has(row.node.status))throw Error("目标 "+e.number+" 已核对，保留原记录。如要更正，请另行明确新任务。")
    if(e.op==="first"){
      if(first||row.node.status==="withdrawn")throw Error("只能优先一项，已撤回目标需另行修订。")
      first=row;touched.add(e.number);continue
    }
    touched.add(e.number);row.op=e.op
    if(e.op==="remove"){row.drop=true;removed.push(row.node.step.id)}
    else{
      if(row.node.attempts||row.node.correction)throw Error("已提议或纠正过的目标不能直接替换，请核对后使用完整修订。")
      row.goal=e.goal
    }
  }
  const order=next.filter(r=>!r.drop&&r!==first);if(first)order.unshift(first)
  if(!order.length||order.length>taskCap.goals)throw Error("改口后须保留 1–48 个目标；结束任务请用 cancel。")
  const pins=new Map([...o.pins].filter(([k])=>k.startsWith("reject:")))
  for(const [i,r] of order.entries()){
    const old=r.old&&original[r.old-1]
    if(!old)continue
    const pin=old.node.pins.get("target")??o.pins.get("expect:"+(r.old-1))
    const spec=r.goal.target
    const keep=r.op!=="replace"||same(nameOf(old.goal.target),nameOf({...spec,slot:spec.slot??old.goal.target.slot}))
    if(r.op==="replace"&&pin&&!keep&&locate(scene,spec).item?.ref===pin)return fail("object-changed")
    if(keep&&pin){
      const located=locate(scene,spec,pin)
      if(located.status!=="found"&&located.status!=="missing")return fail("object-changed")
      pins.set("expect:"+i,pin)
    }
  }
  const proposal=prepareGoals(board,{goals:order.map(r=>r.goal),reject:o.reject},scene,pins,true)
  if(!proposal.rows)return {...proposal,changed:false}
  const {rows}=proposal,ids=new Map(),fixed=new Set(),replaced=[],added=[],retained=[]
  let serial=1
  const allocate=()=>{let id;do{id="goal_"+serial++}while(board.nodes.has(id)||board.retired.has(id)||[...ids.values()].includes(id));return id}
  for(const [i,row] of rows.entries()){
    const src=order[i],old=src.node,priorId=old?.step.id
    if(!old||src.op==="replace"){
      for(const n of nodes){
        if(!n.attempts&&!n.correction&&!n.exploration&&!board.routeCounts.has(n.step.id)&&!complete.has(n.status))continue
        if(same(nameOf(n.step.target),nameOf(row.step.target))||row.item&&locate(scene,n.step.target).item?.ref===row.item.ref)
          return fail("prior-action-needs-review")
      }
      const id=allocate();ids.set(row.step.id,id)
      if(old){removed.push(priorId);replaced.push({from:priorId,to:id})}else added.push(id)
    }else{
      ids.set(row.step.id,priorId);retained.push(priorId)
      if(g.fixed.has(src.old))fixed.add(i+1)
    }
  }
  for(const [i,row] of rows.entries()){
    const src=order[i],s=row.step,prior=src.node?.step
    s.id=ids.get(s.id);if(s.after)s.after=s.after.map(id=>ids.get(id))
    if(!prior||src.op==="replace")continue
    if(complete.has(src.node.status)){row.step=prior;row.reason="history";continue}
    if(prior.do!==s.do)return fail("role-changed")
    if(prior.after?.some(id=>removed.includes(id)))return fail("dependent-goal-needs-edit")
    if(s.after?.length&&prior.after?.length&&!same(s.after,prior.after))return fail("dependency-changed")
    if(prior.after?.length||!s.after?.length)row.step=prior
    else if(src.node.attempts||src.node.correction)return fail("dependency-changed")
    if(src.node.status==="withdrawn"&&!same(row.step,prior))return fail("withdrawn-dependency")
  }
  const steps=history.map(n=>n.step).concat(rows.filter((r,i)=>!complete.has(order[i].node?.status)).map(r=>r.step))
  if(steps.length>taskCap.nodes||board.retired.size+removed.length>128)return fail("task-budget")
  const mapping=rows.map((r,i)=>({old:order[i].old??null,number:i+1,id:r.step.id,do:r.step.do,
    ...(order[i].node?.status==="withdrawn"?{paused:true}:{}),
    target:proposal.goals[i].target,state:proposal.goals[i].state,after:r.step.after??[],reason:r.reason}))
  return {proposal,steps,fixed,removed,history,summary:{removed,replaced,added,retained,goals:mapping,
    preservedHistory:history.map(n=>n.step.id),rejectCount:o.reject.length,first:first?.old??null}}
}

function addedToEdit(summary,goal){
  if(!goal)return
  if(summary.added.includes(goal.id))return {kind:"added"}
  if(summary.replaced.some(r=>r.to===goal.id))return {kind:"replaced",number:goal.old}
  if(summary.first&&summary.first===goal.old)return {kind:"first",number:goal.old}
}

export function retarget(board,scene,args){
  const prior=board.retargetPreview;board.retargetPreview=null
  if(args.changeId&&(!prior||prior.id!==args.changeId||prior.version!==board.version||prior.epoch!==board.epoch||
     prior.lease!==scene.binding||prior.read+1!==board.reads||prior.stamp!==scene.stamp||performance.now()>=prior.until))
    return fail("preview-expired")
  const patch=args.edits??prior.patch
  const change=compose(board,scene,patch)
  if(!change.proposal)return change
  if(!args.changeId){
    if(scene.remainingReads<4||board.reads>board.readLimit-4)return fail("insufficient-reads")
    const id=randomUUID()
    board.retargetPreview={id,version:board.version,epoch:board.epoch,lease:scene.binding,stamp:scene.stamp,
      read:board.reads,until:performance.now()+60000,patch,summary:change.summary}
    return {version:board.version,changed:false,changeId:id,preview:change.summary,next:"retarget",authorized:false,dispatched:false}
  }
  if(!same(prior.summary,change.summary))return fail("preview-changed")
  const {proposal,steps,fixed,removed,summary}=change,reject=board.objective.reject
  const oldPins=new Map([...board.nodes].map(([id,n])=>[id,new Map(n.pins)]))
  board.plan(steps,true,{localRoute:true,goals:proposal.goals,reject})
  for(const id of removed){board.retired.add(id);board.trails.delete(id)}
  for(const node of board.nodes.values()){
    const pins=oldPins.get(node.step.id);if(pins)node.pins=pins
    if(complete.has(node.status))continue
    const goal=summary.goals.find(s=>s.id===node.step.id)
    node.retargeted=addedToEdit(summary,goal)
  }
  const result=bindGoals(board,scene,proposal,fixed)
  return {...result,changed:true,revision:summary,next:"observe",dispatched:false}
}
