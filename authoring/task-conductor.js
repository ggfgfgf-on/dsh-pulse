import {purposeKey} from "./task-advisor.js"
import {chooseEntrance} from "./task-routes.js"
import {readCost} from "./task-pilot.js"

const states=new Set(["on","off","expand","collapse","select"])
const stopState=new Set(["unknown","visual-change","retired","withdrawn","withheld"])
const clock=()=>performance.now()
const windows=new Set(["missing","replaced","wrong-role","unavailable"])

function safeStep(n,lease,approved){
  return n&&n.status==="ready"&&n.boundLease===lease&&!n.attempts&&!n.redacted&&!n.rejected&&!n.reissued&&
    (!n.exploration||approved?.step===n.step.id&&n.scout?.grant===lease&&n.scout.forward.ref===approved.entry.ref&&
      n.pins.get("target")===approved.entry.ref&&n.step.do===approved.do)&&!n.correction&&!n.step.receipt&&states.has(n.step.do)&&n.step.expect?.state===n.step.do&&
    !!n.pins.get("target")&&n.pins.get("target")===n.pins.get("expect:0")
}

// Calls go through the same version, identity, readback and native review path as
// manual steps. Only a matched local receipt can initiate one follow-up turn.
export async function pursue(args,ctx,signal,invoke,current){
  const {session,agent}=ctx,channel=session?.scene,lease=channel?.link,route=agent.model?.current()
  const log=[],start=clock(),auto=!!ctx.resume
  let board=current(),draft,once=false
  if(!lease||channel.canvas||board?.bridge||board?.changePaused&&!args.changeId||board?.savedFailed||board?.group||
    (board?.version??null)!==(args.version??null)||(!args.intent&&!board?.version&&!args.decisionId))
    throw Error("用当前控件共享和 version 推进，空任务需用户原话或待采纳 decisionId。先处理未决、断点和改口。")
  if(args.followThrough&&(!channel.advisor?.followThrough||!args.offer))throw Error("请先在现场推理勾选确认后继续送审，并使用 offer。")
  if(args.decisionId&&(board?.version||args.intent||args.picture||args.focusSlots))throw Error("只采纳原 decisionId，不混用新意图。")
  if(board?.version&&args.intent&&!channel.advisor)throw Error("需要现场推理授权才能请模型诊断。")
  const live=()=>{
    signal.throwIfAborted()
    const now=agent.model?.current()
    if(current()!==board||lease!==channel.link||channel.canvas||now?.model!==route?.model||now?.provider!==route?.provider)
      throw Error("任务、模型或共享已变更，请用 status 核对。")
  }
  const call=async request=>{
    live()
    const value=await invoke(request)
    if(!board||request.action==="proceed"&&value.changed)board=current()
    live();log.push({action:request.action,read:board?.reads??0,changed:!!value.changed,reason:value.reason??value.stopReason??null})
    return value
  }
  function done(value,stop){
    const progress={stop,events:log,elapsedMs:Math.ceil(clock()-start),resumed:auto,awaitingLocalReview:!!board?.channel,
      canFollow:!!board?.followRequest,authorized:false,dispatched:false,automaticSuccess:false}
    if(board)board.conductor={...progress,version:board.version??null,read:board.reads}
    return {...value,version:board?.version??null,...(draft?{planningEvidence:draft}:{}),conductor:progress}
  }
  const approved=args.changeId?board.retargetPreview?.preview?.scout:null
  if(args.changeId&&!approved)throw Error("原导航预览已过期，请核对后重新观察。")
  if(approved){
    const adopted=await call({action:"evolve",version:board.version,changeId:args.changeId})
    if(!adopted.changed||!args.offer)return done(adopted,adopted.changed?"observe":"review-change")
  }
  if(!board?.version){
    if(board?.proposal&&!args.decisionId&&board.proposal.lease===lease&&board.proposal.until>clock()){
      if(board.proposal.purpose!==purposeKey(args)||board.proposal.read!==board.reads||board.proposal.epoch!==board.epoch||
        board.proposal.provider!==route?.provider||board.proposal.model!==route?.model)
        return done({reason:"different-request",next:"withdraw",hint:"先撤回旧建议，再按新目标或不同窗口范围分析。"},"review-draft")
      return done({decisionId:board.proposal.id,next:"accept-or-withdraw"},"review-draft")
    }
    if(!args.decisionId){
      const plan=await call({action:"reason",intent:args.intent,picture:args.picture,focusSlots:args.focusSlots,explore:args.explore})
      if(!plan.decisionId||!args.adopt||plan.exploration)return done(plan,plan.decisionId?"review-draft":"inspect")
      draft={views:plan.views,catalog:plan.catalog,arbitration:plan.arbitration,preview:plan.preview}
      args={...args,decisionId:plan.decisionId}
    }
    const accepted=await call({action:"accept",decisionId:args.decisionId})
    if(!board.version||clock()-start>17000)return done(accepted,board.version?"observe":"inspect")
  }
  board.followRequest=null
  if(board.channel||board.waiting()&&board.waiting().status!=="check-result"||board.hasRetired())return done(board.status(channel),"check-original")
  const has=(n,ms=0)=>Math.min(channel.remainingReads,board.readLimit-board.reads)>=n&&
    Math.min(channel.remaining,board.until-clock(),23500-(clock()-start))>Math.max(ms,n*readCost(board)+300)
  let state
  while(has(1,1100)){
    const wait=board.waiting()||state?.planning?.next==="wait"||state?.stopReason==="app-busy"
    state=await call({action:wait?"wait":"observe",version:board.version,...(wait?{waitMs:Math.max(250,Math.min(4000,Math.floor(17500-(clock()-start))))}:{})})
    if(board.waiting()||board.channel||board.changePaused||board.group||board.savedFailed||state.hold||board.hasRetired()||
       state.steps?.some(s=>stopState.has(s.status)))return done(state,"check-original")
    if(state.program?.hold)return done(state,state.program.hold)
    if(state.allObserved||state.program?.partObserved||board.stopReason==="already-at-goal"){
      if(!has(2,4500))return done(state,"audit-needed")
      const report=await call({action:"audit",version:board.version})
      if(report.fileReview?.length)return done(report,"review-file")
      if(report.missing?.length)return done(report,"review-receipt")
      if(!report.stable||!report.historicalSteps)return done(report,"verify-result")
      if(!report.moreParts||!args.continueStages||auto||board.awaitStore||!has(4,6800))return done(report,report.moreParts?"proceed":"review-effect")
      state=await call({action:"proceed",version:board.version})
      if(!state.changed)return done(state,"check-part")
      once=false;continue
    }
    if(board.stopReason&&board.stopReason!=="app-busy")return done(state,"inspect")
    if(state.environment?.loop)return done(state,"compare-routes")
    const plan=state.planning
    if(state.ready?.length){
      const head=plan?.queue?.[0],node=board.nodes.get(head?.id)
      if(!args.offer||head?.caution||approved&&head?.id!==approved.step||!safeStep(node,lease,approved)||!has(2,1800))return done(state,"choose-ready")
      const result=await call({action:"propose",id:head.id,version:board.version})
      if(args.followThrough&&result.proposed&&node.status==="preview"&&node.attempt&&board.channel===channel){
        board.followRequest={attempt:node.attempt,lease,version:board.version,epoch:board.epoch,model:route?.model,provider:route?.provider,
          continueStages:!!args.continueStages}
      }
      return done(result,result.proposed?"local-review":"inspect")
    }
    if(approved)return done(state,"inspect")
    const routes=state.scouting?.routes??[]
    if(!plan?.proposal&&routes.length&&!board.stopReason){
      if(!auto&&routes.length>1&&args.explore&&args.intent&&args.version&&!args.picture&&channel.advisor&&has(6,7600)){
        const ms=Math.min(board.until-clock(),channel.remaining,23500-(clock()-start))-5200
        const review=await chooseEntrance(board,state,args,ctx,signal,live,ms)
        live();log.push({action:"compare-entrances",read:board.reads,requests:review.requests??0,reason:review.reason})
        if(!review.scout||!has(5,4900))return done({...state,routeAdvice:review},"compare-routes")
        const preview=await call({action:"evolve",version:board.version,read:state.read,scout:review.scout})
        return done({...preview,routeAdvice:review},"review-change")
      }
      const only=routes.length===1&&routes[0]
      if(!args.explore||auto||!only||!has(5,4900)||only.crossWindow||only.prediction?.conflicted||only.prediction?.likely==="empty")
        return done(state,"compare-routes")
      return done(await call({action:"evolve",version:board.version,read:state.read,scout:only.scout}),"review-change")
    }
    if((plan?.next==="wait"||board.stopReason==="app-busy")&&!once&&has(3,6000)){once=true;continue}
    const suggestion=plan?.proposal
    if(suggestion?.action==="revise")return done(state,"compare-routes")
    if(suggestion&&["amend","evolve"].includes(suggestion.action)&&has(5,4900)){
      if(auto&&(!suggestion.auto||!args.continueStages))return done(state,"review-change")
      const preview=await call(suggestion)
      if(!args.continueStages||!preview.changeId||!suggestion.auto||preview.preview?.auto?.kind!=="next-wave"||
         !preview.preview.actions?.length||preview.preview.actions.some(a=>!states.has(a.do))||!has(4,4300))return done(preview,"review-change")
      state=await call({action:"evolve",version:board.version,changeId:preview.changeId})
      if(!state.changed)return done(state,"review-change")
      once=false;continue
    }
    if(!auto&&args.intent&&channel.advisor&&has(5,9400)&&!board.objective&&!board.generated&&!board.stopReason){
      const blocked=[...board.nodes.values()].filter(n=>!n.step.stage&&n.status==="waiting"&&states.has(n.step.do)&&
        !n.attempts&&!n.redacted&&windows.has(n.block?.reason))
      if(blocked.length===1){
        const note=await call({action:"reason",intent:args.intent,version:board.version,id:blocked[0].step.id,picture:args.picture,focusSlots:args.focusSlots})
        if(note.preview?.action==="amend"&&has(3,2700))return done({...await call(note.preview),views:note.views},"review-change")
        return done(note,"inspect")
      }
    }
    return done(state,plan?.next??"inspect")
  }
  return done(state??board.status(channel),"budget")
}
