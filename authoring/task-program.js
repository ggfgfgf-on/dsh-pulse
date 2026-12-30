import {partHold} from "./task-holds.js"
import {taskCap,reserveCapacity} from "./task-capacity.js"
import {z} from "zod"
import {outcomes,outcomeObjective,prepareOutcomes,bindOutcomes} from "./task-frontier.js"
import {check,compare} from "./task-world.js"
import {assessContract} from "./task-outcome.js"
import {inspectChanges} from "./task-changes.js"

const chapter=z.strictObject({outcomes,reject:z.array(check).max(6).default([])})
  .refine(c=>!c.outcomes.some(o=>o.use||o.target.ref)&&!c.reject.some(o=>o.target.ref))
const completed=z.strictObject({part:z.number().int().min(1).max(taskCap.counter),goals:z.number().int().min(1).max(taskCap.goals),
  reads:z.number().int().min(1).max(taskCap.counter),offers:z.number().int().min(0).max(taskCap.counter),verified:z.literal(true)})
const queue=z.array(chapter).max(taskCap.queued).refine(list=>Buffer.byteLength(JSON.stringify(list))<=taskCap.queuedBytes)
export const program=queue.refine(list=>list.length>0)
export const journal=z.strictObject({remaining:queue,history:z.array(completed).max(taskCap.history),
  earlier:z.number().int().min(0).max(taskCap.counter).default(0)})
  .refine(x=>x.history.every((h,i)=>h.part===x.earlier+i+1)&&x.earlier+x.history.length+x.remaining.length<taskCap.counter)

export function extendQueue(board,chapters){
  if(!board.program||!board.objective?.links||board.waiting()||board.channel||board.hasRetired()||board.changePaused||
     board.awaitStore||board.savedFailed||board.bridge||board.group)throw Error("请在分段任务中先核对未决操作、改口与保存回执。")
  for(const c of chapters)outcomeObjective(c.outcomes,c.reject)
  const next=journal.safeParse({...board.program,remaining:[...board.program.remaining,...chapters]})
  if(!next.success)throw Error("后续段队列过大。请先核对并推进前段，再逐批追加。")
  return next.data
}

export function progressOf(board,done){
  const p=board.program;if(!p)return {}
  const history=p.history,part=(p.earlier??0)+history.length+1,remaining=p.remaining.length
  const hold=partHold(board)
  const met=!hold&&board.lastObjective?.verdict==="met"&&board.lastObjective.read===board.reads&&!board.lastHold&&!board.waiting()&&
    !board.changePaused&&!board.hasRetired()&&[...board.nodes.values()].every(n=>done.has(n.status))
  return {program:{part,total:part+remaining,history,earlier:p.earlier??0,remaining,queueSlots:taskCap.queued-remaining,
    queueBytesLeft:Math.max(0,taskCap.queuedBytes-Buffer.byteLength(JSON.stringify(p.remaining))),partObserved:met,
    ...(hold?{hold}:{}),next:hold??(met&&remaining?"proceed":met?"verify":"observe"),historicalOnly:true},allObserved:!!met&&!remaining}
}

// A new segment is built off-board. Failure leaves the previous graph intact.
// It inherits no pins, ready items, tickets for dispatch or historical success.
export async function advance(board,args,context,signal,alive,make,done){
  const {session,verify}=context,channel=session.scene
  const starting=args.action==="program",lease=channel.link,epoch=board.epoch
  const chain=starting?args.program:board.program?.remaining
  if(channel.canvas||board.waiting()||board.channel||board.hasRetired()||board.changePaused||board.bridge||
     !chain?.length||starting&&board.version||!starting&&(!board.version||board.version!==args.version||!board.objective?.links||
       board.objective.binding!==lease||[...board.nodes.values()].some(n=>!done.has(n.status)))||board.awaitStore||board.savedFailed)
    throw Error("需要原控件共享、已核对的本段及完整断点回执。初次 program 使用空任务，续接用 proceed 和当前版本。")
  const hold=starting?null:partHold(board)
  if(hold)return {...board.status(channel),reason:hold,changed:false,dispatched:false,mayReplay:false}
  if(board.reads>=board.readLimit||channel.remainingReads<3)throw Error("需要本段最终核对和新段读取余量。")
  if(starting)for(const c of chain)outcomeObjective(c.outcomes,c.reject)
  board.reads++;board.fresh=null;board.routes=[]
  const scene=await channel.read(signal);await verify();signal.throwIfAborted()
  if(!alive()||board.epoch!==epoch||channel.link!==lease||scene.binding!==lease||scene.hold)throw Error("现场或任务已变化，请重新核对。")
  const old=board.previous.get("desktop"),{previous,delta}=compare(old,scene)
  inspectChanges(board,scene,delta,previous);board.previous.set("desktop",previous)
  if(scene.changes?.block)return {...board.status(channel),reason:"check-feedback",dispatched:false}
  let earlier=starting?0:board.program.earlier??0
  const history=starting?[]:[...board.program.history]
  if(!starting){
    const proof=assessContract(scene,board.objective,new Map(board.objective.pins),board.reads)
    board.lastObjective=proof;board.lastHold=null
    if(proof.verdict!=="met")return {...board.status(channel),reason:"part-drift",proof,dispatched:false}
    const afterRead=partHold(board)
    if(afterRead||board.changePaused||board.awaitStore||board.savedFailed||board.channel||board.bridge)
      return {...board.status(channel),reason:afterRead??"recheck-checkpoint",changed:false,dispatched:false,mayReplay:false}
    history.push({part:earlier+history.length+1,goals:board.objective.goals.length,reads:board.reads,offers:board.offers,verified:true})
  }
  const next=make(),c=chain[0],objective=outcomeObjective(c.outcomes,c.reject,scene)
  objective.binding=lease;next.reads=starting?board.reads:1;next.previous.set("desktop",previous)
  const draft=prepareOutcomes(next,scene,c,objective,null,true)
  if(!draft.steps)return {...board.status(channel),nextSegment:draft,changed:false,dispatched:false}
  next.plan(draft.steps,false);bindOutcomes(next,objective,scene,draft)
  if(history.length>taskCap.history){history.shift();earlier++}
  next.program={remaining:chain.slice(1),history,earlier}
  reserveCapacity(next,channel)
  for(const k of ["lessons","patterns","recalled","generation","queueSlot","serial","storage","lastSettled","pace","metrics","outcomeMemory","environment"])
    if(board[k]!==undefined)next[k]=board[k]
  return {adopt:next,outline:draft.outline}
}
