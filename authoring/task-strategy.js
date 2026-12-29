import {createHash} from "node:crypto"
import {learnRoute,estimate} from "./task-learning.js"
import {locate} from "./task-world.js"

// The path ledger is scoped to one intention and one live grant. Never put
// selectors, page text or the ledger into a checkpoint or an action receipt.
export function forgetPath(board,id){
  board.routeNotes.delete(id);board.trails.delete(id);board.repairs.delete(id)
  for(const key of board.explored)if(key.startsWith(id+":"))board.explored.delete(key)
}

export function selectedPeer(scene,item){
  if(!item.family||item.op!=="tab")return null
  const group=scene.items.filter(x=>x.op==="tab"&&x.slot===item.slot&&x.family===item.family&&x.state==="select")
  return group.length===1&&group[0].enabled&&group[0].stable?group[0]:null
}

export function navigation(scene,step,slot){
  const allowed=new Set([step.target.slot??slot,...step.searchWindows??[]])
  const rows=scene.items.filter(x=>allowed.has(x.slot)&&x.stable&&["branch","tab"].includes(x.op))
  const keys=rows.map(x=>[x.slot,x.ref,x.state,x.enabled,x.family].join(":")).sort()
  const layout=createHash("sha256").update(JSON.stringify(keys)).digest("hex")
  const entrances=new Set(rows.filter(x=>x.enabled&&(x.op==="branch"?x.state==="collapse":
    x.state==="unselected"&&selectedPeer(scene,x))).map(x=>x.ref))
  return {layout,entrances}
}
function state(scene,goal){
  const hit=locate(scene,goal.step.target,goal.pins.get("target"))
  if(hit.status!=="found")return hit.status
  return hit.item.enabled&&hit.item.state!=="unavailable"?"found":"unavailable"
}
export function routeBaseline(board,node,scene){
  const move=node.traversal,goal=board.nodes.get(move?.forStep)
  if(!goal||move.grant!==scene.binding||JSON.stringify(goal.step.target)!==move.goalIntent)return null
  return {...navigation(scene,goal.step,move.forward.slot),target:state(scene,goal)}
}

// Only a navigation with its own verified postconditions can teach us about
// a route. Merely offering a step or seeing an unrelated change is insufficient.
export function noteRoute(board,node,scene){
  const before=board.submission,origin=before?.routeBefore,move=node.traversal
  if(!origin||!move||before.id!==node.step.id||before.binding!==scene.binding||!before.navigation||
     scene.hold||scene.changes?.block||node.evidence?.phase!=="after"||node.evidence.verdict!=="met"||
     node.evidence.read!==board.reads||node.rejected)return
  const after=routeBaseline(board,node,scene);if(!after)return
  const id=move.forStep,prior=board.routeNotes.get(id)
  const entries=prior?.grant===scene.binding?prior.entries:[]
  const newRefs=[...after.entrances].filter(ref=>!origin.entrances.has(ref)&&ref!==move.forward.ref&&ref!==move.back?.ref)
  const repeated=origin.layout===after.layout||entries.some(r=>r.from===after.layout||r.to===after.layout)
  const effect=after.target==="found"?"target-visible":move.kind==="backtrack"?"returned":
    !["missing","unavailable"].includes(after.target)?"check-identity":repeated?"revisited":newRefs.length?"new-entrances":"no-new-entrance"
  if(move.kind==="reveal")learnRoute(board,move.forward,board.nodes.get(id)?.step.target,effect)
  const summary={step:node.step.id,kind:move.kind,window:move.forward.slot,beforeRead:before.read,read:board.reads,
    before:origin.target,after:after.target,newEntrances:newRefs.length,effect,causal:false}
  entries.push({from:origin.layout,to:after.layout,newRefs,summary})
  board.routeNotes.set(id,{grant:scene.binding,entries:entries.slice(-6)})
}
export function routeEvidence(board,id,channel){
  const result=[]
  for(const [forStep,log] of board.routeNotes){
    if(log.grant!==channel?.link||id&&forStep!==id)continue
    result.push({forStep,historical:true,attempts:log.entries.map(row=>row.summary)})
  }
  return result
}
const explanation={
  returned:"原目标已重新出现，可只移除未尝试的导航。",
  revisited:"导航控件回到见过的组合，目标仍不可用，优先回到有记录的上层。",
  empty:"核对后仍缺目标，未见新的可逆入口，优先返回上层。",
  retreat:"可按原记录返回，不能据此撤销业务操作。",
  declared:"原计划明确列出的入口，可按原位置返回。",
  group:"入口名称与目标所属组一致。",
  "observed-after-navigation":"本次共享中曾在核对该入口后读到同组、同名目标，仅为线索。",
  "shared-group":"入口与目标属于同名组。",
  "related-label":"入口与目标名称有部分重合，仍需判断含义。",
  "visible-navigation":"只有可逆性证据，无法从现场确认与目标的关系。",
  alternate:"仅为明确列出的替代按钮，须自行核对等价性，按候选号修订。",
  irreversible:"原计划列出的入口，未读到可核对的返回位置。须按候选号修订。"
}

// Rank only candidates that passed the original binding, guard and budget
// checks. A deterministic display order never breaks a semantic tie.
export function compareRoutes(board,node,scene,routes){
  if(!routes.length)return []
  const id=node.step.id,log=board.routeNotes.get(id),depth=board.trails.get(id)?.length??0
  const latest=log&&log.grant===scene.binding?log.entries.at(-1):null
  const back=routes.find(r=>r.kind==="backtrack")
  const same=latest&&latest.to===navigation(scene,node.step,latest.summary.window).layout
  const checked=same&&latest.summary.step===back?.summary.via&&latest.summary.after===node.block?.reason
  const result=checked?latest.summary.effect:null
  const ranked=routes.map(r=>{
    const s=r.summary,added=!!(same&&latest.newRefs.includes(s.target?.ref))
    let basis=s.source,priority=9,eligible=false
    if(r.kind==="skip-navigation"){basis="returned";priority=0;eligible=true}
    else if(r.kind==="backtrack"){
      basis=result==="revisited"?"revisited":result==="no-new-entrance"?"empty":"retreat"
      priority=basis==="retreat"?6:0;eligible=true
    }else if(r.kind==="alternate")basis="alternate"
    else if(!s.canReturn)basis="irreversible"
    else{
      priority=({declared:1,group:2,"observed-after-navigation":3,"shared-group":4,"related-label":5,"visible-navigation":8})[basis]??9
      eligible=priority<=3||added&&priority<=5&&!s.crossWindow
      if(s.crossWindow&&basis!=="declared"&&basis!=="observed-after-navigation")eligible=false
      if(added&&priority<8)priority-=0.5
      if(!added&&depth&&priority>3)priority+=2
    }
    const exits=r.kind==="reveal"&&s.canReturn?depth+1:r.kind==="backtrack"?Math.max(0,depth-1):0
    const budget={reads:4+4*exits,proposals:1+exits,reservedReturns:exits}
    const prediction=r.kind==="reveal"?estimate(board,s.target,node.step.target):null
    if(prediction?.conflicted||prediction?.likely==="empty"){
      eligible=false;priority+=prediction.conflicted?1:3
    }
    const why=(added?"刚读到的新入口。":"")+explanation[basis]
    return {r,priority,eligible,details:{basis,why,added,budget,...(prediction?{prediction}:{})}}
  }).sort((a,b)=>a.priority-b.priority)
  const tied=ranked[1]?.priority===ranked[0].priority
  const chosen=ranked[0].eligible&&!tied?ranked[0]:null
  let forward=0
  return ranked.filter(({r})=>r===back||++forward<=3).map((row,index)=>{
    const {r,details}=row
    return {...r,summary:{...r.summary,...details,order:index+1,preferred:row===chosen,
      ...(tied&&row.priority===ranked[0].priority?{tied:true}:{})}}
  })
}

export function strategies(board,routes,issues,channel){
  const ids=new Set([...routes.map(r=>r.id),...issues.filter(i=>i.field==="target"&&
    ["missing","unavailable"].includes(i.reason)&&board.nodes.get(i.id)?.step.do!=="tap").map(i=>i.id)])
  return [...ids].map(id=>{
    const list=routes.filter(r=>r.id===id),best=list.find(r=>r.preferred)
    const remaining={reads:Math.min(board.readLimit-board.reads,channel.remainingReads),proposals:board.offerLimit-board.offers,
      forward:Math.max(0,3-(board.routeCounts.get(id)??0))}
    const decision=best?best.kind:list.length?"compare":"inspect"
    const why=best?.why??(list.some(r=>r.tied)?"多条路线依据相同，请比较后按候选号选择。":
      list.length?"没有可直接推荐的路线，请核对语义再指定候选号。":
      !remaining.forward?"本步探路次数已用完，且没有可核对的返回路径。":
      "没有可用候选。请检查可见范围、原目标和返回预算，必要时明确指定入口。")
    return {id,decision,why,remaining,...(best?{preferred:best.route}:{}),choices:list.length,authorized:false}
  })
}
