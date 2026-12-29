import {taskCap} from "./task-capacity.js"
import {randomUUID,createHash} from "node:crypto"
import {estimate} from "./task-learning.js"
import {locate} from "./task-world.js"
import {selectedPeer,compareRoutes,noteRoute} from "./task-strategy.js"

// Reserve a recheck of the route, observation of its revision, the proposal
// read and an observation of the outcome. The first is already spent at adoption.
export function routeBudget(board,remaining,adopting=false){
  const need=adopting?3:4
  if(board.readLimit-board.reads<need||board.offers>=board.offerLimit)return {reason:"task-budget",next:"stop",need}
  if(remaining==null||remaining<need)return {reason:"share-budget",next:"renew-share",need}
  return null
}

const exactItem=(scene,target)=>{
  const result=locate(scene,target)
  if(result.status!=="found"||!result.item.enabled||result.item.state==="unavailable")return null
  return result.item
}
const selector=item=>({slot:item.slot,role:item.op,label:item.label,ref:item.ref,...(item.group?{group:item.group}:{})})
const choicesFor=(scene,slot,group)=>["branch","tab"].flatMap(role=>{
  const found=locate(scene,{slot,role,label:group})
  if(found.status==="ambiguous"||found.status==="unstable")return [null]
  return found.item?[found.item]:[]
})

const normalized=s=>(s??"").normalize("NFKC").toLowerCase().trim()
const feature=(slot,role,label,group)=>createHash("sha256").update(JSON.stringify([slot,role,normalized(label),normalized(group)])).digest("hex").slice(0,32)
const identityOf=item=>feature(item.slot,item.op,item.label,item.group)
const nameParts=s=>{
  const pieces=new Set()
  for(const word of normalized(s).match(/[\p{Script=Han}]+|[\p{L}\p{N}]+/gu)??[]){
    if(/\p{Script=Han}/u.test(word)){for(let i=1;i<word.length;i++)pieces.add(word.slice(i-1,i+1))}
    else if(word.length>2)pieces.add(word)
  }
  return pieces
}

// Remember hashed co-occurrences from the same verified navigation read.
// They rank candidates, never identify an object and never authorize an action.
export function rememberRevealed(board,scene,node){
  const before=board.submission
  if(!before?.dispatched||!before.navigation||before.id!==node.step.id||before.binding!==scene.binding||scene.hold||scene.changes?.block||
     node.traversal?.kind==="backtrack"||node.step.do==="collapse")return
  const parent=scene.items.find(x=>x.ref===before.navigation)
  if(!parent||!parent.stable||parent.slot!==before.slot||parent.state!==node.step.do)return
  if(board.links?.lease!==scene.binding)board.links={lease:scene.binding,byRef:new Map()}
  const shown=new Set()
  for(const item of scene.items){
    if(!item.stable||before.snapshot.current.has(item.ref)||item.op==="read")continue
    for(const role of [item.role,item.op,""])shown.add(feature(item.slot,role,item.label,item.group))
  }
  if(shown.size)board.links.byRef.set(parent.ref,shown)
  else board.links.byRef.delete(parent.ref)
}

export function discovered(board,scene,step){
  const slot=step.target.slot??(new Set(scene.items.map(x=>x.slot)).size===1?scene.items[0]?.slot:null)
  if(!slot||step.via?.length||step.alternatives?.length)return []
  const names=[step.target.label,...step.target.aliases??[]]
  const hints=nameParts([step.target.group??"",...names].join(" "))
  const candidates=[],planned=new Set()
  for(const {step:s} of board.nodes.values())planned.add(s.target.ref??locate(scene,s.target).item?.ref)
  for(const item of scene.items){
    if(item.slot!==slot&&!step.searchWindows?.includes(item.slot)||!item.stable||!item.enabled||!((item.op==="branch"&&item.state==="collapse")||
       (item.op==="tab"&&item.state==="unselected")))continue
    const spec={slot:item.slot,role:item.op,label:item.label,...item.group?{group:item.group}:{}}
    if(locate(scene,spec).item?.ref!==item.ref||board.explored.has(step.id+":"+identityOf(item)))continue
    if(planned.has(item.ref))continue
    const known=board.links?.lease===scene.binding?board.links.byRef.get(item.ref):null
    const seen=names.some(label=>known?.has(feature(slot,step.target.role??"",label,step.target.group)))
    const common=[...nameParts(item.group+" "+item.label)].filter(w=>hints.has(w)).length
    const group=!!step.target.group&&normalized(item.group)===normalized(step.target.group)
    if(item.slot!==slot&&!group&&!common&&!seen)continue
    const score=(seen?100:0)+(group?30:0)+Math.min(20,common*4)+(item.op==="branch"?1:0)
    const source=seen?"observed-after-navigation":group?"shared-group":common?"related-label":"visible-navigation"
    const model=estimate(board,item,step.target)
    const offset=!model||model.conflicted?0:model.likely==="found"?3:model.likely==="empty"?-4:0
    candidates.push({item,score:score+offset,source})
  }
  return candidates.sort((a,b)=>b.score-a.score||a.item.key.localeCompare(b.item.key))
}

export function atLanding(scene,entry){
  if(!entry||entry.grant!==scene.binding)return false
  const item=exactItem(scene,entry.forward)
  if(!item||item.state!==entry.state)return false
  if(item.op==="branch")return item.state==="expand"
  const back=exactItem(scene,entry.back)
  return back?.state==="unselected"&&back.family===entry.family&&selectedPeer(scene,back)?.ref===item.ref
}
export function trackRoute(board,node,scene){
  const link=node.traversal
  if(!link||link.grant!==scene.binding||scene.hold||scene.changes?.block||!board.submission?.navigation||!board.submission.dispatched)return
  noteRoute(board,node,scene)
  const stack=board.trails.get(link.forStep)??[]
  if(link.kind==="backtrack"){
    if(stack.at(-1)?.via===link.via)stack.pop()
    if(!stack.length)board.trails.delete(link.forStep)
  }else if(link.back&&atLanding(scene,link)){
    stack.push(link);board.trails.set(link.forStep,stack)
  }else board.trails.delete(link.forStep)
}
export function routeHistory(board,id,channel){
  return [...board.trails].filter(([key])=>!id||id===key).map(([forStep,stack])=>({forStep,
    currentGrant:stack.at(-1)?.grant===channel?.link,depth:stack.length,via:stack.map(item=>item.via),
    windows:stack.map(item=>item.forward.slot),targetWindow:board.nodes.get(forStep)?.step.target.slot,
    remaining:Math.max(0,3-(board.routeCounts.get(forStep)??0)),historical:true}))
}

function returnPath(board,scene,node,entry){
  if(!atLanding(scene,entry)||board.nodes.size+board.archive.length>=taskCap.nodes)return null
  const s=node.step,op=entry.forward.role==="branch"?"collapse":"select",target=entry.back
  const signature="backtrack:"+entry.via+":"+target.ref
  const guard=[{target:entry.forward,state:entry.state}]
  if(op==="select")guard.push({target,state:"unselected"})
  if((s.when?.length??0)+guard.length>6)return null
  const summary={id:s.id,kind:"backtrack",source:"observed-origin",route:randomUUID(),do:op,target,
    via:entry.via,crossWindow:!!s.target.slot&&target.slot!==s.target.slot,goalSlot:s.target.slot,reason:node.block.reason,read:board.reads,requiresReview:true,exploratory:false}
  return {id:s.id,kind:"backtrack",signature,summary,op,target,guard,
    traversal:{...entry,kind:"backtrack"},grant:scene.binding,stamp:scene.stamp,version:board.version}
}

// A planned navigation can become unnecessary before it is proposed. This
// check never applies to an in-flight step or to its result verification.
export function routeNeed(board,node,scene){
  const move=node.traversal
  if(!move||node.status==="check-result")return null
  const goal=board.nodes.get(move.forStep),after=goal?.step.after
  if(move.grant!==scene.binding||!goal||after?.length!==1||after[0]!==node.step.id||
     JSON.stringify(goal.step.target)!==move.goalIntent)return {reason:"route-obsolete",field:"navigation"}
  const found=locate(scene,goal.step.target,goal.pins.get("target"))
  if(found.status==="found"&&found.item.enabled&&found.item.state!=="unavailable")
    return {reason:"target-returned",field:"navigation",forStep:move.forStep,ref:found.item.ref}
  if(found.status!=="missing"&&found.status!=="found")return {reason:"route-obsolete",field:"navigation"}
  if(move.kind==="backtrack"&&!atLanding(scene,move))return {reason:"route-obsolete",field:"navigation"}
  return null
}

function discardCandidate(board,node,scene,adopting){
  const issue=routeNeed(board,node,scene),id=node.step.id
  if(issue?.reason!=="target-returned"||node.status!=="waiting"||node.attempts||board.hasRetired()||
     routeBudget(board,scene.remainingReads,adopting)||[...board.nodes.values()].some(n=>
       n.step.id!==issue.forStep&&n.step.after?.includes(id)))return []
  const summary={id,route:randomUUID(),kind:"skip-navigation",forStep:issue.forStep,
    reason:issue.reason,read:board.reads,requiresReview:true,dispatched:false}
  return [{id,summary,kind:summary.kind,signature:summary.kind+":"+id+":"+issue.ref,
    grant:scene.binding,stamp:scene.stamp,version:board.version}]
}

// Offer one navigation step at a time. Anything hidden
// behind it must first be read on the new page, never bound using an old index.
export function routesFor(board,node,scene,adopting=false){
  return compareRoutes(board,node,scene,availableRoutes(board,node,scene,adopting))
}

function availableRoutes(board,node,scene,adopting){
  const {step:s,block}=node
  if(node.traversal&&block?.reason==="target-returned")return discardCandidate(board,node,scene,adopting)
  if(scene.kind!=="desktop"||scene.canvas||board.hasRetired()||!block||node.status!=="waiting"||node.rejected||
     !["missing","unavailable"].includes(block.reason)||block.field!=="target"||
     node.attempts>=3||routeBudget(board,scene.remainingReads,adopting)||s.do==="tap"||s.do==="observe"||s.target.ref||node.redacted)return []
  const stack=board.trails.get(s.id)??[],entry=stack.at(-1)
  const back=returnPath(board,scene,node,entry)
  const options=[]
  const landings=new Map(stack.map(hop=>[hop.forward.slot,hop]))
  if((board.routeCounts.get(s.id)??0)>=3||stack.length>=3||[...landings.values()].some(hop=>!atLanding(scene,hop)))return back?[back]:[]
  function add(kind,item,source){
    if(!item?.enabled||!item.stable||!item.ref||item.op==="canvas"||item.state==="unavailable")return
    const cross=!!s.target.slot&&s.target.slot!==item.slot
    if(node.pins.get("target")===item.ref)return
    if(cross&&(kind!=="reveal"||block.reason!=="missing"||!s.searchWindows?.includes(item.slot)||
       !scene.items.some(x=>x.slot===s.target.slot&&x.stable)))return
    if(kind==="reveal"&&(board.nodes.size+board.archive.length>=taskCap.nodes||!((item.op==="branch"&&item.state==="collapse")||
       (item.op==="tab"&&item.state==="unselected"))))return
    if(kind==="alternate"&&(s.do!=="press"||item.op!=="press"||!s.expect))return
    const marker=s.id+":"+identityOf(item)
    if(kind==="reveal"&&(board.explored.has(marker)||stack.some(link=>link.back.ref===item.ref||link.forward.ref===item.ref)))return
    const peer=kind==="reveal"?selectedPeer(scene,item):null
    const target=selector(item),route=randomUUID(),op=kind==="alternate"?s.do:item.op==="branch"?"expand":"select"
    const inverse=kind==="reveal"?(item.op==="branch"?target:peer?selector(peer):null):null
    if(kind==="reveal"&&!inverse&&(stack.length||cross||source!=="declared"))return
    const signature=kind+":"+item.ref+":"+(peer?.ref??"-")
    if(board.repairs.get(s.id)?.has(signature)||options.some(o=>o.signature===signature))return
    const guard=kind==="reveal"?[{target,state:item.state}]:[]
    if(peer)guard.push({target:inverse,state:"select"})
    if(kind==="reveal")for(const prior of landings.values()){
      if(!guard.some(g=>g.target.ref===prior.forward.ref))guard.push({target:prior.forward,state:prior.state})
    }
    if((s.when?.length??0)+guard.length>6)return
    if(inverse){
      const exits=stack.length+1,reads=(adopting?3:4)+4*exits
      if(board.nodes.size+board.archive.length+1+exits>taskCap.nodes||board.offers+1+exits>board.offerLimit||board.readLimit-board.reads<reads||scene.remainingReads<reads)return
    }
    const traversal={forStep:s.id,kind,grant:scene.binding,forward:target,state:op,back:inverse,family:item.family}
    const summary={id:s.id,kind,source,route,do:op,target,reason:block.reason,read:board.reads,requiresReview:true,
      ...(kind==="reveal"?{depth:stack.length+1,canReturn:!!inverse,crossWindow:cross,goalSlot:s.target.slot}:{}),exploratory:cross||kind==="reveal"&&source!=="declared"&&source!=="group"}
    options.push({id:s.id,kind,marker,signature,summary,op,target,guard,traversal,grant:scene.binding,stamp:scene.stamp,version:board.version})
  }
  for(const target of s.via??[])add("reveal",exactItem(scene,target),"declared")
  if(s.target.slot&&s.target.group){
    const candidates=choicesFor(scene,s.target.slot,s.target.group)
    if(candidates.length===1)add("reveal",candidates[0],"group")
  }
  for(const target of s.alternatives??[])add("alternate",exactItem(scene,target),"declared")
  if(block.reason==="missing"&&!node.exploration){
    for(const {item,source} of discovered(board,scene,s))add("reveal",item,source)
  }
  if(back)options.push(back)
  return options
}

export function adoptRoute(board,selected,scene){
  if(board.waiting()||scene.hold||board.stopReason||board.version!==selected.version||
     selected.grant!==scene.binding||selected.stamp!==scene.stamp||routeBudget(board,scene.remainingReads,true))
    throw Error("原版本、现场、预算或操作状态已变化。请重新观察。")
  const node=board.nodes.get(selected.id)
  const fresh=node&&routesFor(board,node,scene,true).find(r=>r.signature===selected.signature)
  if(!fresh||selected.byPreference&&(!fresh.summary.preferred||fresh.summary.basis!==selected.summary.basis||
     fresh.summary.added!==selected.summary.added))throw Error("原候选或推荐依据已变化，未改写任务。请重新诊断。")
  const original=node.step,steps=[...board.nodes.values()].map(n=>n.step),pos=steps.indexOf(original)
  if(fresh.kind==="skip-navigation"){
    const id=fresh.summary.forStep,goal=board.nodes.get(id).step
    steps[steps.indexOf(goal)]={...goal,after:original.after??[]};steps.splice(pos,1)
    board.plan(steps,true,{localRoute:true,repairNode:id,navigation:true})
    return {...board.status(),revision:{step:id,kind:fresh.kind,removed:original.id,read:board.reads},next:"observe",dispatched:false}
  }
  let inserted=null
  if(fresh.kind==="reveal"||fresh.kind==="backtrack"){
    inserted=(fresh.kind==="reveal"?"reveal_":"return_")+randomUUID().replaceAll("-","").slice(0,16)
    if(board.nodes.has(inserted)||board.retired.has(inserted))throw Error("临时步骤号冲突，请重新观察。")
    const other=fresh.kind==="backtrack"?fresh.traversal.forward:fresh.traversal.back
    const navigation={id:inserted,stage:original.stage,do:fresh.op,target:fresh.target,after:original.after??[],when:[...original.when??[],...fresh.guard],
      expect:{target:fresh.target,state:fresh.op},reject:original.reject??[],
      ...(fresh.op==="select"&&other?{also:[{target:other,state:"unselected"}]}:{})}
    steps.splice(pos,1,navigation,{...original,after:[inserted]})
  }else{
    // A different button may be offered only if declared by the model, with
    // the original expected result, failure conditions and dependencies intact.
    steps[pos]={...original,target:fresh.target,alternatives:[],via:[]}
  }
  board.plan(steps,true,{localRoute:true,repairNode:original.id,navigation:!!inserted})
  if(inserted){
    const move=board.nodes.get(inserted)
    move.traversal={...fresh.traversal,goalIntent:JSON.stringify(original.target),
      via:fresh.kind==="backtrack"?fresh.traversal.via:inserted}
    move.exploration={forStep:original.id,goalSlot:original.target.slot,window:fresh.target.slot,source:fresh.summary.source,
      why:fresh.summary.why,kind:fresh.kind,exploratory:fresh.summary.exploratory}
    if(fresh.kind==="reveal")board.explored.add(fresh.marker)
  }
  if(fresh.kind!=="backtrack"){
    const used=board.repairs.get(original.id)??new Set();used.add(fresh.signature);board.repairs.set(original.id,used)
    board.routeCounts.set(original.id,(board.routeCounts.get(original.id)??0)+1)
  }
  return {...board.status(),revision:{step:original.id,kind:fresh.kind,inserted,do:fresh.op,read:board.reads,
      basis:fresh.summary.basis,why:fresh.summary.why,byPreference:!!selected.byPreference},
    next:"observe",dispatched:false}
}
