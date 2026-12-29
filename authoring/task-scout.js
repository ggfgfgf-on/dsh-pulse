import {taskCap} from "./task-capacity.js"
import {randomUUID} from "node:crypto"
import {estimate,learnRoute} from "./task-learning.js"
import {locate} from "./task-world.js"
import {assessContract} from "./task-outcome.js"
import {discovered,atLanding} from "./task-recovery.js"
import {navigation,selectedPeer} from "./task-strategy.js"
import {freshIds} from "./task-frontier.js"
import {gate} from "./task-stages.js"

const fold=s=>(s??"").normalize("NFKC").trim().toLowerCase()
const target=x=>({slot:x.slot,label:x.label,role:x.op,ref:x.ref,...(x.group?{group:x.group}:{})})
const logFor=(board,lease)=>board.scouting?.lease===lease?board.scouting:null
const entryKey=x=>JSON.stringify([x.slot,x.op,fold(x.label),fold(x.group)])
const why={suggested:"模型根据原目标建议先查此处，入口可返回，仍未看到目标。",group:"入口名称与目标所在分组一致。",known:"之前在这个入口后见过同名目标。",
  related:"名称或分组相关，须核实含义。",visible:"只有可返回的依据，请核对入口含义。",
  back:"未见目标，按已核对的原位置返回。返回不会撤销业务操作。"}

// Temporary candidates are derived only from current double reads. Reserve
// room for every return before offering another outward move.
function scoutRoom(board,scene,spent=0){
  const depth=logFor(board,scene.binding)?.stack.length??0
  const available=Math.min(board.readLimit-board.reads,scene.remainingReads)+spent
  return Math.max(0,Math.min(taskCap.stages-(board.scoutUsed??0),
    Math.floor((board.offerLimit-board.offers-depth)/2),Math.floor((available-4*depth-1)/8),
    Math.floor((taskCap.nodes-board.nodes.size-board.archive.length-2*depth)/4)))
}

export function scoutChoices(board,scene,finish,limits,spent=0){
  const o=board.objective
  if(!o?.links||o.binding!==scene.binding||!limits||scene.hold||scene.changes?.block||board.stopReason||
     board.channel||board.waiting()||board.hasRetired()||scene.canvas||scene.kind!=="desktop")return []
  const exits=[...board.nodes.values()].filter(n=>gate(n.step)),active=exits.find(n=>!finish.has(n.status))
  const replace=active&&active.step.id===o.anchor&&exits.at(-1)===active&&limits.replaceFrom.includes(o.anchor)&&
    ![...board.nodes.values()].some(n=>n!==active&&n.step.stage===o.anchor)
  if(active?!replace:!limits.append)return []
  const proof=assessContract(scene,o,new Map(o.pins),board.reads)
  if(proof.verdict!=="waiting")return []
  const log=logFor(board,scene.binding),stack=log?.stack??[],top=stack.at(-1)
  const actions=[],blocked=new Set(),guardedFamilies=new Set(),layouts=new Map()
  const before=n=>{
    if(!layouts.has(n))layouts.set(n,navigation(scene,{target:o.goals[n-1].target,searchWindows:o.search?.[n-1]},o.goals[n-1].target.slot))
    return layouts.get(n)
  }
  for(const r of proof.results){
    if(!r.ref)continue
    blocked.add(r.ref)
    const item=scene.items.find(x=>x.ref===r.ref)
    if(item?.family&&r.ok&&r.expected==="select")guardedFamilies.add(item.family)
  }
  const reserve=(depth)=>{
    const future=depth+1,reads=4*future+1-spent
    return exits.length-(replace?1:0)+future<=taskCap.stages&&board.nodes.size+board.archive.length-(replace?1:0)+2*future<=taskCap.nodes&&
      board.offers+future<=board.offerLimit&&Math.min(board.readLimit-board.reads,scene.remainingReads)>=reads
  }
  if(top&&!atLanding(scene,top))return []
  function offer(n,item,peer,basis,rank,back=false){
    const goal=o.goals[n-1],needs=o.links[n-1],depth=stack.length+(back?-1:1)
    if(!reserve(depth)||needs.some(i=>!proof.results[i-1].ok))return
    if(blocked.has(item.ref)||item.family&&guardedFamilies.has(item.family)||!item.enabled||!item.stable||
       item.op==="tab"&&(!peer||!peer.enabled||peer.family!==item.family||peer.state!=="select"))return
    const t=target(item),other=peer&&target(peer),op=item.op==="tab"?"select":back?"collapse":"expand"
    const guards=needs.map(i=>o.goals[i-1]).concat({target:t,state:item.state})
    if(top&&!back){
      if(item.family&&top.family===item.family)return
      guards.push({target:top.forward,state:top.state})
    }
    if(other)guards.push({target:other,state:"select"})
    if(guards.length>6||o.reject.some(c=>{
      const ref=locate(scene,c.target).item?.ref
      return ref===item.ref&&c.state===op||peer&&ref===peer.ref&&c.state==="unselected"
    }))return
    const expected={target:t,state:op},id=freshIds(board),step=id(back?"back_":"seek_"),stage=id("view_")
    const also=other?[{target:other,state:"unselected"}]:[]
    const plan={stages:[{id:stage,use:[step],goals:[expected,...also],reject:o.reject}],
      steps:[{id:step,do:op,target:t,when:guards,expect:expected,also}],...(replace?{replaceFrom:o.anchor}:{})}
    const searchWindows=o.search?.[n-1]??[],crossWindow=item.slot!==goal.target.slot
    if(crossWindow&&(!searchWindows.includes(item.slot)||!scene.items.some(x=>x.slot===goal.target.slot&&x.stable)))return
    if(crossWindow&&!back)rank+=2
    const detail={goalWindow:goal.target.slot,crossWindow,kind:back?"scout-return":"scout",number:n,slot:item.slot,stage,step,do:op,
      entry:t,original:other??(back?top.forward:t),why:why[basis],basis,depth,requiresReview:true}
    const traversal={goal,number:n,grant:scene.binding,forward:t,back:other??t,state:op,family:item.family,
      via:step,basis,returning:back,marker:JSON.stringify([n,before(n).layout,entryKey(item)]),searchWindows,before:before(n)}
    const prediction=!back&&estimate(board,t,goal.target)
    if(prediction){
      detail.prediction=prediction
      if(prediction.conflicted||prediction.likely==="empty")rank+=3
      else if(prediction.likely==="found"&&rank>3)rank-=1
    }
    actions.push({detail,plan,rank,traversal})
  }
  if(top&&proof.results[top.number-1]?.reason==="missing"){
    const x=locate(scene,top.back).item
    if(x)offer(top.number,x,x.op==="tab"?locate(scene,top.forward).item:null,"back",log.stalled?0:4,true)
  }
  if(reserve(stack.length+1)&&scoutRoom(board,scene,spent)>0){
    for(const r of proof.results){
      if(r.reason!=="missing"||top&&top.number!==r.number||o.manual.has(r.number))continue
      const spec=o.goals[r.number-1].target
      if(!scene.items.some(x=>x.slot===spec.slot&&x.stable))continue
      const entries=discovered(board,scene,{id:"search"+r.number,target:spec,searchWindows:o.search?.[r.number-1]})
      for(const {item,source} of entries){
        if(item.slot!==spec.slot&&(!["observed-after-navigation","shared-group"].includes(source)&&fold(item.label)!==fold(spec.group)))continue
        if(log?.used.has(JSON.stringify([r.number,before(r.number).layout,entryKey(item)]))||stack.some(h=>h.back.ref===item.ref||h.forward.ref===item.ref))continue
        const peer=selectedPeer(scene,item)
        if(item.op==="tab"&&!peer||peer&&blocked.has(peer.ref))continue
        const hinted=board.entryHints?.lease===scene.binding&&board.entryHints.objective===o&&
          board.entryHints.byGoal.get(r.number)===item.ref
        const basis=fold(spec.group)===fold(item.label)?"group":source==="observed-after-navigation"?"known":hinted?"suggested":
          source==="visible-navigation"?"visible":"related"
        offer(r.number,item,peer,basis,{group:1,known:2,suggested:2,related:3,visible:5}[basis])
      }
    }
  }
  const sorted=actions.sort((a,b)=>a.rank-b.rank||a.detail.number-b.detail.number)
  const preferred=sorted[0]?.rank<=2&&sorted[0]?.rank!==sorted[1]?.rank
  const shortlist=sorted.filter(a=>!a.traversal.returning).slice(0,7)
  const back=sorted.find(a=>a.traversal.returning);if(back)shortlist.push(back)
  return shortlist.sort((a,b)=>a.rank-b.rank).map((a,i)=>({...a,detail:{...a.detail,preferred:!!preferred&&i===0}}))
}

export function offerScouts(board,scene,finish,limits){
  const log=logFor(board,scene.binding),top=log?.stack.at(-1)
  // A reached goal no longer owns the path of a different missing goal.
  const proof=board.lastObjective
  if(top&&proof?.read===board.reads&&proof.results?.[top.number-1]?.ok&&!scene.hold&&
     ["waiting","met"].includes(proof.verdict)&&!board.waiting()){log.stack=[];log.stalled=false}
  const choices=scoutChoices(board,scene,finish,limits)
  if(!choices.length&&!log)return {}
  const routes=choices.map(({detail})=>({...detail,scout:randomUUID()}))
  if(board.fresh)board.fresh.scouts=routes
  return {scouting:{routes,history:log?.history??[],depth:log?.stack.length??0,
    remaining:scoutRoom(board,scene),read:board.reads,authorized:false,
    ...(routes.length?{hint:"用 evolve、version、read 和 scout 编号预览一次导航。每次须在本机核对；不是目标操作。"}:{})}}
}

export function findScout(board,scene,finish,limits,request,source,adopting){
  const seed=adopting?source.scout:source.scouts?.find(s=>s.scout===request.scout)
  if(!seed)return null
  if(seed.scout!==request.scout)return null
  const {scout,...detail}=seed
  const found=scoutChoices(board,scene,finish,limits,adopting?2:1).find(r=>JSON.stringify(r.detail)===JSON.stringify(detail))
  return found?{...found,seed}:null
}

export function installScout(board,scene,selected){
  const t=selected.traversal,n=board.nodes.get(t.via)
  n.scout=t;n.exploration={kind:t.returning?"backtrack":"reveal",goalSlot:t.goal.target.slot,
    window:t.forward.slot,why:selected.detail.why,source:t.basis,outcome:t.number,exploratory:true}
  if(!logFor(board,scene.binding))board.scouting={lease:scene.binding,used:new Set(),stack:[],history:[]}
  if(!t.returning){board.scoutUsed=(board.scoutUsed??0)+1;board.scouting.used.add(t.marker)}
}

export function scoutBlock(board,node,scene){
  const t=node.scout
  if(!t||node.status==="check-result")return null
  if(t.grant!==scene.binding||node.attempts||!logFor(board,scene.binding))return {reason:"route-obsolete",next:"reshape"}
  const r=board.lastObjective?.results?.[t.number-1]
  if(!r||r.reason!=="missing")return {reason:"scout-found",number:t.number,next:"reshape"}
  const top=board.scouting.stack.at(-1)
  if(top&&!atLanding(scene,top)||t.returning&&!top)return {reason:"route-obsolete",next:"reshape"}
  const goal=board.objective.goals[t.number-1]
  if(t.forward.slot!==goal.target.slot&&(!board.objective.search?.[t.number-1]?.includes(t.forward.slot)||
    !scene.items.some(x=>x.slot===goal.target.slot&&x.stable)))return {reason:"route-obsolete",next:"reshape"}
  if(JSON.stringify(t.goal)!==JSON.stringify(goal))return {reason:"route-obsolete",next:"reshape"}
  const route=locate(scene,t.forward).item
  if(!route||route.op==="tab"&&selectedPeer(scene,route)?.ref!==t.back?.ref)return {reason:"route-obsolete",next:"reshape"}
  return null
}

export function recordScout(board,node,scene){
  const t=node.scout,log=logFor(board,scene.binding)
  if(!log||!t||t.grant!==scene.binding||scene.hold||scene.changes?.block||!board.submission?.dispatched||
     node.evidence?.phase!=="after"||node.evidence.verdict!=="met"||node.evidence.read!==board.reads)return
  const after=navigation(scene,{target:t.goal.target,searchWindows:t.searchWindows},t.forward.slot)
  const hit=locate(scene,t.goal.target,board.objective.pins.get("expect:"+(t.number-1)))
  const newCount=[...after.entrances].filter(ref=>!t.before.entrances.has(ref)&&ref!==t.back.ref&&ref!==t.forward.ref).length
  if(t.returning)log.stack.pop()
  else if(atLanding(scene,t))log.stack.push(t)
  const revisited=after.layout===t.before.layout||log.stack.some(e=>e!==t&&e.before.layout===after.layout)
  log.stalled=hit.status==="missing"&&(!newCount||revisited)&&!t.returning
  log.history.push({id:node.step.id,number:t.number,read:board.reads,result:t.returning?"returned":hit.status==="found"?
    "target-visible":hit.status!=="missing"?"check-identity":revisited?"revisited":newCount?"new-entrances":"no-new-entrance",newCount,causal:false})
  if(!t.returning){
    board.metrics.scoutVisits++;if(hit.status==="found")board.metrics.scoutFinds++
    learnRoute(board,t.forward,t.goal.target,log.history.at(-1).result)
  }
  if(log.history.length>6)log.history.shift()
}

export function scoutFeedback(routes){
  const back=routes.find(r=>r.kind==="scout-return")
  if(back&&routes.length===1)return "seek-return-only"
  if(back?.preferred)return "seek-return-first"
  return routes.length>1&&!routes.some(r=>r.preferred)?"seek-compare":"seek-ready"
}
