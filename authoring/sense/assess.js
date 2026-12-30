import {assess,planFusion,fusionSpec,requested} from "./fusion.js"
import {featureFeed} from "./features.js"
import {bindAdvisors,consultPanel} from "./ensemble.js"

const remedies={
  missing:"renew-required-channels",expired:"acquire-again",misaligned:"synchronize-sources",
  ambiguous:"isolate-event",unstable:"check-continuity",conflict:"resolve-disagreement",
  rejected:"check-veto",incomplete:"check-coverage",unconfirmed:"inspect-models",
  "no-match":"inspect-condition",match:"verify-independently"
}

export async function evaluateGrant(feed,spec,stop,panel,verify){
  const input=spec.fusion
  const report=await feed.collect(spec,stop,{});stop.throwIfAborted()
  const checkedAt=performance.now()
  const current=()=>{
    stop.throwIfAborted()
    if(feed.collect.valid&&feed.collect.valid()!==true)throw Error("feature-changed")
    return assess(input,report,performance.now()-checkedAt)
  }
  await verify()
  let verdict=current(),review=null
  const stability=report.stability??null
  if(stability?.vetoes?.length)verdict={...verdict,state:verdict.state==="conflict"?"conflict":"rejected",matched:null,next:"inspect-conflict"}
  else if(verdict.state==="match"&&(!stability||stability.streak<input.confirmations||(stability.spanMs??0)<input.minSpanMs))
    verdict={...verdict,state:"unstable",matched:null,next:"fresh-observation"}
  if(panel&&verdict.state==="match"){
    review=await consultPanel(panel,feed.collect.advisors,{...report,ages:verdict.ages},input,stop,feed.collect.valid)
    await verify();verdict=current()
    if(verdict.state==="match"&&review.state!=="supported")verdict={...verdict,
      state:review.state==="opposed"?"conflict":"unconfirmed",matched:null,next:"review-advisors"}
  }
  return {...verdict,stability,review,origin:feed.descriptor?.fusion?.representation??feed.fusion.representation,
    guidance:remedies[verdict.state],mayReplay:false,requiresNewGrant:true}
}

// Standalone owners can use the same projection and timing rules without a DSH
// session. This entry point has no source discovery, device or input capability.
export async function observeFeatures({contract,read,valid,signal,advisors,input,durationMs=600}){
  if(!(signal instanceof AbortSignal)||!Number.isInteger(durationMs)||durationMs<100||durationMs>3000)throw Error("feature-window")
  const feed=featureFeed(contract,read,valid),fusion=fusionSpec.parse(input),d=feed.descriptor
  feed.collect.advisors=bindAdvisors(advisors)
  const plan=planFusion(fusion,d.fusion.channels,feed.collect.advisors.map(r=>r.meta),d.fusion.maxReads,d.fusion.representation)
  if(fusion.minSpanMs>=durationMs)throw Error("feature-window-too-short")
  if(plan.next!=="fuse")return plan
  const stop=AbortSignal.any([signal,AbortSignal.timeout(d.leaseMs)])
  const spec={action:"sample",mode:"window",channels:requested(fusion),durationMs,fusion}
  return evaluateGrant(feed,spec,stop,plan.panel,()=>stop.throwIfAborted())
}
