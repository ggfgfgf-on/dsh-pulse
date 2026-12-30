import {taskCap} from "./task-capacity.js"
import {randomUUID} from "node:crypto"
import {locate,editBudget} from "./task-world.js"
import {taskRecord} from "./task-checkpoint.js"

// Only already-ready, independent native value changes can share a preview.
// Every referenced source and guard must stay outside the destination set.
function candidate(board,scene,choice){
  const n=choice.node,s=n.step,ref=choice.ref
  if(n.status!=="ready"||n.boundLease!==scene.binding||n.redacted||n.exploration||n.correction||n.reissued||n.rejected||
     n.attempts||s.settle||s.also?.length||s.via?.length||s.alternatives?.length||s.searchWindows||
     !["on","off","set","copy","fill"].includes(s.do)||n.pins.get("target")!==ref)return null
  const ownState=["on","off"].includes(s.do)
  if(s.expect&&(!ownState||s.expect.state!==s.do||n.pins.get("expect:0")!==ref))return null
  if(board.objective){
    if(board.objective.source!=="desktop"||board.lastObjective?.read!==board.reads||board.lastObjective.verdict!=="waiting"||
       !ownState||!board.lastObjective.results.some(r=>r.ref===ref&&!r.ok&&r.expected===s.do))return null
  }
  const guards=[...s.when??[],...s.reject??[],...board.objective?.reject??[]]
  const touches=guards.map(g=>locate(scene,g.target).item?.ref).filter(Boolean)
  if(s.from){
    const from=n.pins.get("from");if(!from)return null
    touches.push(from)
  }
  return {choice,ref,touches}
}

function pick(board,scene,choices,ids){
  if(scene.kind!=="desktop"||scene.canvas||scene.hold||scene.changes?.block||board.stopReason||board.waiting()||
     board.hasRetired()||board.changePaused||board.channel||board.reads>=board.readLimit||scene.remainingReads<1)return []
  const rows=[],writes=new Set(),guards=new Set()
  for(const entry of choices){
    if(rows.length>=taskCap.batch||board.offers+rows.length>=board.offerLimit)break
    const part=entry&&candidate(board,scene,entry)
    if(!part||writes.has(part.ref)||guards.has(part.ref)||part.touches.some(ref=>writes.has(ref)||ref===part.ref)||
       rows.length&&rows[0].node.step.stage!==entry.node.step.stage){if(ids)return [];continue}
    writes.add(part.ref);for(const ref of part.touches)guards.add(ref);rows.push(entry)
  }
  return rows.length>=2&&(!ids||rows.length===ids.length)?rows:[]
}
// Only the immediate predecessor may enable a later toggle. Every control is
// already visible and enabled. Native code must re-read the entire scene twice
// after each write before a new attempt number can be claimed.
function linkedRows(board,scene,choices){
  if(scene.kind!=="desktop"||scene.canvas||scene.hold||scene.changes?.block||board.objective||board.generated||
     board.changePaused||board.hasRetired()||board.waiting()||board.channel||board.stopReason||!board.fresh||
     scene.remainingReads<1||board.reads>=board.readLimit||board.offers>board.offerLimit-2)return []
  const nodes=[...board.nodes.values()]
  function item(n){
    const s=n.step
    if(s.stage||s.source&&s.source!=="desktop"||s.settle||s.reject?.length||s.also?.length||s.from||
       s.alternatives?.length||s.via?.length||s.searchWindows||n.attempts||n.redacted||n.exploration||n.correction||n.rejected||n.reissued||
       !["on","off"].includes(s.do)||!s.target.slot||!s.expect||s.expect.state!==s.do||n.boundLease&&n.boundLease!==scene.binding)return
    const hit=locate(scene,s.target,n.pins.get("target")).item
    if(!hit?.enabled||hit.op!=="toggle"||hit.state!==(s.do==="on"?"off":"on")||
       locate(scene,s.expect.target,n.pins.get("expect:0")).item?.ref!==hit.ref)return
    return hit
  }
  for(const first of choices){
    if(first.node.step.when?.length||first.node.step.after?.length||item(first.node)?.ref!==first.ref)continue
    const rows=[first]
    while(rows.length<Math.min(taskCap.batch,board.offerLimit-board.offers)){
      const last=rows.at(-1),children=nodes.filter(n=>n.status==="waiting"&&n.step.after?.length===1&&n.step.after[0]===last.node.step.id)
      if(children.length!==1)break
      const n=children[0],x=item(n),s=n.step
      if(!x||rows.some(c=>c.ref===x.ref)||n.block?.reason!=="dependency")break
      if(s.when?.length&&(s.when.length!==1||s.when[0].state!==last.node.step.do||
         locate(scene,s.when[0].target,n.pins.get("when:0")).item?.ref!==last.ref))break
      rows.push({node:n,ref:x.ref,line:x.key+" "+s.do})
    }
    if(rows.length>=2)return rows
  }
  return []
}
export function batchHint(board,scene,choices){
  const rows=pick(board,scene,choices),ordered=linkedRows(board,scene,choices)
  const result=rows.length?{batch:{ids:rows.map(c=>c.node.step.id),requiresReview:true,dispatched:false}}:{}
  if(ordered.length){
    const ids=ordered.map(c=>c.node.step.id)
    board.fresh.linked=ids
    result.linkedBatch={ids,ordered:true,afterEach:"native-double-read",requiresReview:true,dispatched:false}
  }
  return result
}

function summary(group){
  const {nodes,index,finished,reason}=group
  const verified=finished+(!reason&&group.ack?1:0)
  return {ids:nodes.map(n=>n.step.id),verified,
    current:!reason&&index>=verified?nodes[index]?.step.id:null,remaining:nodes.slice(Math.max(verified,index+1)).map(n=>n.step.id),
    ...(reason?{reason}:{}),businessConfirmed:false}
}
export const batchStatus=board=>board.group?{batchProgress:summary(board.group)}:board.lastGroup?{lastBatch:board.lastGroup}:{}

export function resumable(board,channel){
  if(!channel?.link||!board.currentRead(channel)||board.lastHold||board.stopReason||board.group||board.waiting()||
     board.channel||board.changePaused||board.hasRetired()||board.generated||editBudget(board,channel.remainingReads,"offer"))return []
  return [...board.nodes.values()].filter(n=>n.status==="withdrawn"&&n.unsentLease===channel.link&&
    n.boundLease===channel.link&&!n.redacted&&!n.reissued&&!n.correction).map(n=>n.step.id)
}

function confirmPart(board,g,same){
  const n=g.nodes[g.index]
  board.update(n,same?"same":"matched");g.finished++
}

// This is reached only by the private panel channel after local review.
// The previous item must have two matching native reads before advancing.
export function claimPart(board,channel,args){
  const g=board?.group,denied={active:false}
  if(!g||board.channel!==channel||g.epoch!==board.epoch||g.id!==args.id||g.lease!==args.lease||
     args.preflight||args.part!==g.index+1||args.part>=g.nodes.length||!channel.current(args.lease,args.id))return denied
  if(g.index>=0){
    const previous=g.nodes[g.index]
    if(previous.status!=="started"||args.previous!==previous.attempt||typeof args.same!=="boolean")return denied
    if(!g.ack||g.ack.same!==args.same||g.ack.completed!==args.part||g.ack.attempt!==args.previous)return denied
    confirmPart(board,g,args.same);g.ack=null
  }else if(args.previous!==undefined||args.same!==undefined)return denied
  const n=g.nodes[++g.index]
  n.attempt=randomUUID();n.proposedScope=g.lease;board.update(n,"started")
  const journal=board.generation?JSON.stringify(taskRecord(board)):null
  return {active:true,attempt:n.attempt,journal}
}

function closeBatch(board,g,event,receipt){
  if(board.group!==g||board.epoch!==g.epoch)return
  const n=g.nodes[g.index]
  if(n){
    const completed=g.ack??(["matched","unsent"].includes(event)?receipt:null)
    if(completed?.completed===g.index+1&&completed.attempt===n.attempt&&typeof completed.same==="boolean"){
      confirmPart(board,g,completed.same)
    }else if(event==="unsent"&&receipt?.completed===g.index&&receipt.attempt===n.attempt){
      n.unsentLease=g.lease;board.update(n,"withdrawn")
    }
    else board.update(n,"unknown")
  }
  for(const rest of g.nodes.slice(g.index+1)){
    // Only an unclaimed suffix or a native unsent receipt qualifies. A
    // missing receipt for the claimed item is always unresolved.
    if(g.index>=0)rest.unsentLease=g.lease
    board.update(rest,"withdrawn")
  }
  g.reason=g.finished===g.nodes.length?"read-back":n?.status==="unknown"?"review":event==="cancelled"?"cancelled":"paused"
  board.lastGroup={...summary(g),historical:true,needsCheckAtStop:n?.status==="unknown"?n.step.id:null,
    notSent:g.nodes.filter(row=>row.status==="withdrawn").map(row=>row.step.id)}
  board.channel=null;board.group=null;board.fresh=null;board.saveProgress()
}

export async function offerBatch(board,scene,choices,ids,channel,signal,describe,linked=false){
  if(!channel.available||scene.binding!==channel.link)throw Error("共享已更换，请重新观察再提议。")
  const rows=linked?linkedRows(board,scene,choices):pick(board,scene,ids.map(id=>choices.find(c=>c.node.step.id===id)),ids)
  if(linked&&(ids.length!==rows.length||rows.some((r,i)=>r.node.step.id!==ids[i])))throw Error("依赖顺序或开关状态已变化，请重读。")
  if(!rows.length)throw Error("分组已失效。请重新 observe，使用 batch.ids，或按单步提议。")
  const nodes=rows.map(c=>c.node),limits=new Set()
  if(linked)limits.add("前一开关的实际状态与整组现场连续两次相符，才会尝试下一项。")
  for(const n of nodes){
    for(const c of n.step.when??[])limits.add((linked?n.step.id+" 之前：":"执行前：")+describe(c))
    for(const c of n.step.reject??[])limits.add("出现则停："+describe(c))
  }
  for(const c of board.objective?.reject??[])limits.add("出现则停："+describe(c))
  const context={batch:rows.map(({node,line,ref})=>({step:node.step.id,line,ref})),
    stageId:nodes[0].step.stage,limits:[...limits].join("；")}
  if(context.limits.length>2600)throw Error("本组核对条件过多，请减少项数。")
  const g=board.group={nodes,index:-1,finished:0,lease:scene.binding,epoch:++board.epoch}
  board.channel=channel;board.offers+=nodes.length;board.fresh=null;board.inverse=null
  if(linked)for(const [i,{node,ref}] of rows.entries()){
    node.boundLease=scene.binding;node.pins.set("target",ref);node.pins.set("expect:0",ref)
    if(i&&node.step.when?.length)node.pins.set("when:0",rows[i-1].ref)
  }
  for(const n of nodes){n.attempts++;n.status="waiting";delete n.block}
  board.update(nodes[0],"proposing")
  const notify=(event,id,stats,receipt)=>{
    if(board.group!==g||board.channel!==channel||g.epoch!==board.epoch)return
    if(event==="bound"){if(!g.id)g.id=id;return}
    if(event==="part-read"){
      if(board.group===g&&g.index>=0&&receipt?.completed===g.index+1&&receipt.attempt===g.nodes[g.index].attempt)g.ack=receipt
      return
    }
    closeBatch(board,g,event,receipt)
  }
  try{
    await channel.propose(scene,rows[0].line,signal,notify,context)
    if(board.group===g&&g.index<0)board.update(nodes[0],"preview")
  }catch(error){closeBatch(board,g,"unknown");throw error}
}
