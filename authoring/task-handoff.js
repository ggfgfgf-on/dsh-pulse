import {randomUUID} from "node:crypto"
import {locate} from "./task-world.js"
import {canvasObservation} from "./task-canvas.js"
import {gate} from "./task-stages.js"

const same=(a,b)=>a&&b&&a.ref===b.ref&&a.label===b.label&&a.slot===b.slot&&a.role===b.role&&!a.group&&!a.aliases
const readsFor={frame:5,mark:4,steer:3}
const remaining=h=>Math.max(0,Math.floor(h.until-performance.now()))
const transient=t=>!!t?.ref||t?.role==="canvas"
const keys=(args,list)=>Object.keys(args).every(k=>["action","version",...list].includes(k))

function portable(board,finish){
  const o=board.objective
  if(o&&(o.source!=="desktop"||[...o.goals,...o.reject].some(c=>transient(c.target))))return false
  for(const n of board.nodes.values()){
    if(finish.has(n.status))continue
    const s=n.step
    if(n.redacted||n.restoreLease!==undefined||n.exploration||n.unsentLease||s.do==="tap"||s.source&&s.source!=="desktop"||
       [s.target,s.from,...s.via??[],...s.alternatives??[]].some(transient)||
       [s.expect,...s.when??[],...s.also??[],...s.reject??[]].some(c=>transient(c?.target)))return false
  }
  return true
}

export function handoffChoices(board,channel,finish){
  if(!channel?.windowA||!channel.windows||channel.canvas||!board.currentRead(channel)||!board.version||board.bridge||
     board.generation||board.group||board.waiting()||board.channel||board.hasRetired()||board.lastHold||board.stopReason||
     board.changePaused||board.submission||board.reads>board.readLimit-6||board.offers>=board.offerLimit||channel.remainingReads<1||
     (board.bridgeUses??0)>=2||!portable(board,finish))return []
  const result=[]
  for(const n of board.nodes.values()){
    const s=n.step,b=n.block
    if(n.status!=="waiting"||n.attempts||n.boundLease!==channel.link||b?.reason!=="missing")continue
    const spec=gate(s)&&b.number>1?s.when?.[b.number-2]?.target:b.field==="from"?s.from:
      b.field==="target"||gate(s)&&b.field==="expect:0"?s.target:null
    if(spec?.slot==="A")result.push({id:s.id,slot:"A",field:b.field,action:"handoff",requiresSeparateShare:true})
  }
  return result
}

export function bridgeStatus(board,channel){
  const h=board.bridge;if(!h)return {}
  const n=h.node,review=["unknown","visual-change"].includes(n?.status)
  const sameA=h.a===channel?.windowA,canvas=sameA&&channel?.canvas,controls=sameA&&h.windows===channel?.windows&&!channel?.canvas
  const step=canvas&&h.lease===channel.link?(h.mark?"steer":h.frame?"mark":"frame"):"frame"
  const retry=!n&&remaining(h)>0&&board.readLimit-board.reads>=readsFor[step]&&board.offers<board.offerLimit
  const canReturn=controls&&channel.link!==h.original
  const next=review?"review":board.channel?"panel":canReturn?"rebind":!retry?
    (controls?"withdraw":"share-controls"):canvas?step:channel?.canvas?"wrong-window":"share-canvas"
  const hint={review:"在面板核对本次滚动的原号。视觉变化不证明控件已找到。",
    panel:"等待本机核对这一次滚动，未允许原任务继续。",rebind:"原窗口已重新共享。用 rebind 和当前版本回到控件任务。",
    withdraw:"交接已失效，用 withdraw 放弃交接，再重新观察。",
    "share-controls":(channel?.canvas?"点「结束画面」，":channel?.available?"点「结束共享」，":"")+"在原面板重新共享原窗口组合及原文字范围，再 rebind。",
    "wrong-window":"画面不属于原窗口 A。点「结束画面」，在原面板选择原 A 并重新共享画面。",
    "share-canvas":(channel?.available?"点「结束共享」，":"")+"保留原面板及窗口 A，另选「共享画面 · 窗口 A」。仅一次滚动，交接最多 120 秒。",
    frame:"用 frame 和当前版本查看窗口 A；不得复用补看图。",mark:"用 mark 加本次 frame、target、region 和 feedback 标记滚动锚点和结果区。",
    steer:"用 steer、当前 version、原步骤 id、最新 mark 的 target 和 wheel（wheelUp 或 wheelDown）提议一次滚动。"}
  return {needsReview:review?[h.id]:[],allObserved:false,handoff:{id:h.id,paused:true,slot:"A",remainingMs:remaining(h),next,hint:hint[next],
    sameWindow:!!sameA,review,scroll:n?.status??null,confirmed:n?.status==="user-confirmed",authorized:false}}
}

export function pauseForCanvas(board,scene,channel,args,seed){
  if(!seed||seed.epoch!==board.epoch||seed.version!==board.version||seed.lease!==scene.binding||channel.link!==scene.binding||
     seed.stamp!==scene.stamp||performance.now()>=seed.until||scene.hold||scene.changes?.block||
     board.reads!==seed.read+1||board.generation||board.waiting()||!channel.windowA||!channel.windows||scene.canvas)throw Error("现场已改变，请重新观察控件并核对交接候选。")
  board.bridge={id:args.id,a:channel.windowA,windows:channel.windows,original:channel.link,until:Math.min(board.until,performance.now()+120000)}
  board.bridgeUses=(board.bridgeUses??0)+1;board.renewBinding()
  board.fresh=null;board.routes=[];board.prerequisites=[];board.hint=null;board.pair=null
  for(const n of board.nodes.values())if(n.status==="ready")board.update(n,"waiting")
  channel.report(scene,{verdict:"handoff-ready"})
  return {...board.status(channel),dispatched:false}
}

export function finishHandoff(board,channel,scene){
  const h=board.bridge
  if(!h||board.waiting()||board.channel||scene.canvas||scene.hold||scene.changes?.block||h.a!==channel.windowA||
    h.windows!==channel.windows||!channel.available||channel.canvas||channel.link!==scene.binding||scene.binding===h.original)throw Error("请先核对滚动，再重新共享原窗口组合和原文字范围。")
  const result=board.rebind(scene)
  board.lastHandoff={id:h.id,scroll:h.node?.status??"not-requested",read:board.reads,historical:true,undo:false}
  board.bridge=null
  return {resetTargets:result.resetTargets,resetGoals:result.resetGoals,returnedFrom:h.id,scroll:h.node?.status??"not-requested",
    ...board.status(channel),next:"observe",dispatched:false,hint:"控件任务已恢复。请重新观察并核对原目标；滚动不算完成。"}
}

export function discardHandoff(board,channel){
  if(board.channel){board.channel.withdraw();return {...board.status(channel),requested:true}}
  if(board.waiting())throw Error("请先在面板核对原号，不会重发。")
  const scroll=board.bridge.node?.status
  if(["user-confirmed","retired"].includes(scroll)){
    const state=board.status(channel)
    return {...state,requested:false,discardedHandoff:false,undo:false,next:state.handoff.next,
      hint:"已核对的滚动记录保留，撤回不能撤销已发送的动作。请回原控件共享并 rebind。"}
  }
  const original=board.bridge.original===channel?.link
  board.bridge=null;board.fresh=null;board.renewBinding()
  return {...board.status(channel),discardedHandoff:true,dispatched:false,next:original?"observe":"rebind"}
}

export async function useHandoff(board,channel,args,store,validate,signal){
  const h=board.bridge,epoch=board.epoch,version=board.version,lease=channel.link
  const valid=async()=>{
    await validate();signal.throwIfAborted()
    if(board.bridge!==h||board.epoch!==epoch||board.version!==version||!remaining(h)||channel.link!==lease||!channel.canvas||h.a!==channel.windowA)
      throw Error("已超时、窗口标识或共享发生变化，未使用本次画面结果。")
  }
  if(!h||h.node||board.waiting()||board.channel||board.generation||board.offers>=board.offerLimit||
     board.readLimit-board.reads<readsFor[args.action]||h.a!==channel.windowA||!channel.canvas||!remaining(h))throw Error("请查 status，按交接提示核对同一面板、原窗口和余量。")
  if(args.action!=="steer"){
    if(h.mark&&h.lease===lease)throw Error("已有滚动锚点。要更换，请结束画面，在原 A 重新共享并取图。")
    const framing=args.action==="frame"
    if(!keys(args,framing?["outlines","priorFrame","region"]:["target","region","feedback","frame"])||!framing&&(!h.frame||args.frame!==h.frame||h.lease!==lease))
      throw Error("请使用本次交接版本和原窗口最新一帧。")
    if(args.priorFrame&&(h.frame!==args.priorFrame||h.lease!==lease))throw Error("请用本次交接最新的 A 窗口画面。")
    h.mark=null;h.frame=null;board.reads++
    const answer=await canvasObservation(args,channel,store,valid,signal,board)
    await valid();h.lease=lease
    if(framing)h.frame=answer.frame;else h.mark=answer.target
    return {...answer,version:board.version,...bridgeStatus(board,channel),notice:framing?answer.notice:
      "只作为本次滚动锚点，不能用作原任务操作或结果。"}
  }
  if(!keys(args,["id","target","wheel"])||args.id!==h.id||!args.wheel||!h.mark||!same(args.target,h.mark)||h.lease!==lease)
    throw Error("请提供原步骤 id、当前 version、最新标记的完整 target 和 wheel 方向。")
  board.reads++
  const scene=await channel.read(signal);await valid()
  const x=locate(scene,h.mark,h.mark.ref).item
  if(!scene.canvas||scene.binding!==lease||scene.hold||!x?.enabled||x.op!=="canvas"||x.state!=="candidate"||scene.items.length!==1)
    throw Error("需要本次画面中唯一稳定的完整标记。请核对窗口；更换锚点需结束画面，在原 A 重新共享。")
  const id="wheel_"+randomUUID().replaceAll("-","").slice(0,16)
  if(board.nodes.has(id)||board.retired.has(id))throw Error("操作号冲突，请重新核对。")
  const node={step:{id,do:"tap",gesture:args.wheel,target:h.mark},status:"ready",attempts:0,pins:new Map(),auxiliary:true}
  h.node=node;h.mark=null
  await board.propose({node,line:"tap:"+x.ref,ref:x.ref},scene,channel,signal)
  return {...board.status(channel),submitted:node.status==="preview",authorized:false}
}
