const clock=()=>performance.now()
const protect=new Set(["unknown","retired","withdrawn","visual-change","withheld"])

// Use the same compiler, readback, review and dispatch paths as individual calls.
// Automation stops at the first pending review, regardless of remaining budget.
export async function cycle(args,board,channel,signal,invoke,current){
  if(!board?.version||args.version!==board.version||!channel?.available||channel.canvas||board.bridge||
     board.changePaused||board.group||board.hasRetired()||board.savedFailed)throw Error("请在原控件共享中提供当前 version，先处理变更、断点或未决组。")
  const lease=channel.link,start=clock(),events=[]
  const live=()=>{
    signal.throwIfAborted()
    if(!current()||channel.link!==lease||channel.canvas||clock()>=board.until)throw Error("任务、共享或版本失效，请核对原任务。")
  }
  const wrap=(value,stop)=>({...value,cycle:{events,stop,elapsedMs:Math.ceil(clock()-start),authorized:false}})
  const call=async request=>{
    live()
    const answer=await invoke(request)
    live()
    events.push({action:request.action,read:answer.read??board.reads,changed:!!answer.changed,
      reason:answer.reason??answer.stopReason??null})
    return answer
  }
  if(board.channel||board.waiting()&&board.waiting().status!=="check-result")return wrap(board.status(channel),"check-original")
  let result=await call({action:board.waiting()?"wait":"observe",version:board.version})
  for(let i=0;i<=2;i++){
    if(board.waiting()||board.channel||result.hold||board.hasRetired()||result.needsReview?.length||
      result.steps?.some(s=>protect.has(s.status)))return wrap(result,"check-original")
    if(result.program?.hold)return wrap(result,result.program.hold)
    if(result.allObserved||board.stopReason||result.program?.partObserved){
      if(board.objective&&!board.waiting()&&board.stopReason==="already-at-goal"&&board.reads<board.readLimit&&channel.remainingReads){
        const proof=await call({action:"verify",version:board.version})
        return wrap({...board.status(channel),proof},proof.verdict!=="met"?"drift":board.program?.remaining.length?"proceed":"checked-conditions")
      }
      return wrap(result,result.allObserved?"review-results":"inspect")
    }
    if(clock()-start>10000||channel.remainingReads<2||board.reads>=board.readLimit-1||board.offers>=board.offerLimit)return wrap(result,"budget")
    const plan=result.planning
    if(result.ready?.length){
      if(!args.offer)return wrap(result,"ready")
      const id=plan?.queue?.[0]?.id,n=board.nodes.get(id)
      if(plan?.queue?.[0]?.caution||!n||n.status!=="ready"||n.attempts||n.reissued||n.correction||n.exploration||n.redacted||
        !["on","off","expand","collapse","select"].includes(n.step.do)||!n.step.expect||n.step.expect.state!==n.step.do||
        !n.pins.get("target")||n.pins.get("target")!==n.pins.get("expect:0"))return wrap(result,"choose-manually")
      return wrap(await call({action:"propose",version:board.version,id}),"local-review")
    }
    if(i===2||!plan?.proposal)return wrap(result,plan?.next??"inspect")
    const suggestion=plan.proposal
    if(suggestion.action==="revise")return wrap(result,"compare-routes")
    if(suggestion.action!=="amend"&&suggestion.action!=="evolve")return wrap(result,"inspect")
    if(Math.min(board.readLimit-board.reads,channel.remainingReads)<6)return wrap(result,"budget")
    const preview=await call(suggestion)
    if(!preview.changeId||!args.continueStages||suggestion.action!=="evolve"||!suggestion.auto||
      preview.preview?.auto?.kind!=="next-wave"||!preview.preview?.actions?.length||
      preview.preview.actions.some(a=>!["on","off","expand","collapse","select"].includes(a.do)))return wrap(preview,"review-change")
    result=await call({action:"evolve",version:board.version,changeId:preview.changeId})
    if(!result.changed)return wrap(result,"review-change")
  }
  return wrap(result,"inspect")
}
