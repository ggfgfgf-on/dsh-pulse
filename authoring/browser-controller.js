import {randomUUID} from "node:crypto"
import {readOnce} from "./action-window.js"
import {setTimeout as wait} from "node:timers/promises"
import {z} from "zod"
import {opaquePixels} from "./frame-encoder.js"
import {withLease} from "./program-browser.js"
import {timingWindow} from "./program-budget.js"
import {stat} from "./program-frames.js"

const unit=z.int().min(0).max(1000)
const region=z.tuple([unit,unit,unit,unit]).refine(([l,t,r,b])=>l<r&&t<b)
const action=z.enum(["move","tap"])
const hold=z.union([z.literal(0),z.int().min(20).max(1500)]).default(0)
const effect=z.strictObject({action,region,hold}).refine(e=>e.action!=="move"||!e.hold)
const maxRunMs=1800000
const options=z.strictObject({
  name:z.string().trim().min(1).max(100),ms:z.int().min(100).max(maxRunMs).default(10000),
  tick:z.int().min(8).max(2000).default(16),maxAgeMs:z.int().min(10).max(250).default(120),
  reserveMs:z.int().min(0).max(249).default(0),
  appAck:z.enum(["finish","continue"]).optional(),
  requireHoldTiming:z.boolean().default(false),
  limit:z.int().min(0).max(1000000).default(0),effects:z.array(effect).max(32).default([])
})
const ack=z.boolean().optional()
const decision=z.union([z.strictObject({ack,done:z.boolean().optional()}),
  z.strictObject({action,x:z.int(),y:z.int(),hold,ack})])

// This is a trusted Node callback, never a source string or a Host tool payload.
// Own the serial, clock and grant here. The caller only sees local frame coordinates.
export async function runController(source,valid,life,step,raw,gate){
  const {name,ms,tick,maxAgeMs,reserveMs,limit,effects,appAck,requireHoldTiming}=options.parse(raw)
  if(reserveMs>=maxAgeMs)throw Error("Input reserve must be shorter than maxAgeMs")
  if(appAck&&(!source.appSignal||!limit||appAck==="finish"&&limit!==1))throw Error("invalid-feedback")
  const {clip}=source,{width,height}=clip
  if(typeof step!=="function"||Boolean(limit)!==Boolean(effects.length)||limit>source.limit||
     effects.some(e=>!source.gestures.includes(e.action))||width>1280||height>900||width*height>1048576)
    throw Error("Invalid JS controller or page scope")
  // Reserve the last gesture, pointer travel and a fresh receipt up front. Approval
  // sees the full bound. Finishing time cannot start another action.
  const maxHold=effects.reduce((n,e)=>Math.max(n,e.hold),0)
  if(requireHoldTiming&&maxHold&&!source.holdTiming)throw Error("hold-timing-required")
  const feedbackMode=appAck??(limit&&source.appSignal?"wake":undefined)
  const requireFeedback=!!feedbackMode&&(source.requireFeedback||feedbackMode==="continue"||limit>1)
  const ackMs=feedbackMode?source.appWaitMs:0
  const totalMs=limit?Math.min(maxRunMs,ms+maxHold+2*maxAgeMs+tick+ackMs):ms
  const plan={kind:"javascript",name,label:source.label,clip,ms:totalMs,...(limit?{triggerMs:ms}:{}),tick,maxAgeMs,limit,
    ...(maxHold?{holdTiming:source.holdTiming??{level:"dispatch"}}:{}),
    ...(feedbackMode?{appAck:{mode:feedbackMode,value:source.appSignal},requireFeedback,ackMs}:{}),
    stages:[{stage:1,effects:effects.map(e=>({...e,dynamic:true}))}]}
  const attempt=randomUUID(),start=performance.now(),triggerUntil=start+ms
  const finishBy=Math.min(start+totalMs,source.expires??Infinity)
  const execution=AbortSignal.any([life,source.signal,AbortSignal.timeout(totalMs)])
  const listening=totalMs===ms?execution:AbortSignal.any([execution,AbortSignal.timeout(ms)])
  const capture=timingWindow(),compute=timingWindow(),ages=timingWindow(),tail=[]
  const receipts=timingWindow(),resumes=timingWindow()
  let sentAt=null,confirmedAt=null,reviewMs=null,firstDispatchMs=null,firstPressMs=null,refreshed=0
  const received=()=>{
    confirmedAt=performance.now()
    if(sentAt!==null)receipts.push(confirmedAt-sentAt)
    sentAt=null
  }
  let frames=0,dropped=0,attempted=0,applied=0,seen=0,previous=null,phase="review"
  let holds=0,verifiedHolds=0,appReceipts=0,confirmed=null
  const finish=reason=>({attempt,reason,frames,dropped,attempted,applied,seen,pending:!!previous,
    holdTiming:{requested:holds,verified:verifiedHolds,unverified:holds-verifiedHolds},
    programComplete:reason==="complete",observedComplete:reason==="complete"&&!previous,
    appReceipts,feedback:appReceipts?"application-readback":"controller-reported",businessConfirmed:false,tail,elapsedMs:Math.round(performance.now()-start),
    timing:{reviewMs,firstDispatchMs,firstPressMs,refreshed,captureMs:stat(capture),stepMs:stat(compute),inputAgeMs:stat(ages),
      dispatchToAckMs:stat(receipts),ackToNextInputMs:stat(resumes)}})
  const canStart=()=>!listening.aborted&&performance.now()<triggerUntil
  const stopped=()=>life.aborted?"stopped":source.signal.aborted?"source-ended":"timeout"
  let nextCapture=start
  try{
    const approved=await withLease(listening,()=>source.review(plan,execution))
    reviewMs=Math.round(performance.now()-start)
    if(!approved)return finish("declined")
    for(;;){
      const verifying=!!previous
      const signal=verifying?execution:listening
      const deadline=verifying?finishBy:Math.min(triggerUntil,finishBy)
      if(!verifying&&gate.paused)await gate.ready(signal)
      gate.enter(verifying?"receipt":"waiting")
      const epoch=gate.epoch
      const at=performance.now()
      if(signal.aborted||at>=deadline)return finish(stopped())
      if(at<nextCapture){
        await wait(Math.ceil(nextCapture-at),undefined,{signal})
        continue
      }
      // Every capture consumes a tick, including stale frames discarded below.
      nextCapture=at+tick
      phase="capture"
      const png=await withLease(signal,()=>readOnce(source,()=>source.capture(signal)))
      // A cold browser connection can outlive a frame. Drop it before invoking
      // user logic; a late decision or an uncertain send must never be retried.
      if(performance.now()-at>=maxAgeMs){capture.push(performance.now()-at);dropped++;continue}
      const pixels=opaquePixels(png,width,height)
      if(!pixels)return finish("non-opaque")
      capture.push(performance.now()-at);valid(signal)
      if(performance.now()>=deadline)return finish(stopped())
      if(performance.now()-at>=maxAgeMs){dropped++;continue}
      // A stale proposal is replaceable only before dispatch. Pending inputs
      // must still receive fresh evidence; never retry a submitted action.
      if(reserveMs&&!verifying&&!confirmed&&performance.now()-at>=maxAgeMs-reserveMs){refreshed++;continue}
      phase="step"
      const ready=performance.now()
      if(!verifying&&(gate.paused||gate.epoch!==epoch))continue
      const value=await withLease(signal,()=>step({pixels,width,height,frame:++frames,atMs:at-start,
        remaining:canStart()?limit-attempted:0,confirmed,previous:previous?structuredClone(previous):null,signal}))
      confirmed=null
      compute.push(performance.now()-ready)
      const parsed=decision.safeParse(value??{})
      phase="source";valid(signal)
      if(performance.now()>=deadline)return finish(stopped())
      if(!parsed.success)return finish("invalid-decision")
      const d=parsed.data,expires=Math.min(at+maxAgeMs,finishBy)
      if((d.ack||d.action)&&performance.now()>=expires)return finish("stale")
      if(d.ack){
        if(!previous)return finish("unexpected-ack")
        received();previous.ackFrame=frames;seen++;previous=null
      }
      if(previous&&(d.done||d.action))return finish("missing-ack")
      if(d.done)return finish("complete")
      if(d.action){
        // Discard the decision, not its receipt, if the user paused during step.
        if(gate.paused||gate.epoch!==epoch)continue
        if(!canStart())return finish(stopped())
        if(attempted>=limit)return finish("limit")
        const {action:gesture,x,y,hold}=d
        if(!effects.some(e=>{
          const [l,t,r,b]=e.region
          return e.action===gesture&&e.hold===hold&&x>=Math.floor(l*width/1000)&&x<Math.ceil(r*width/1000)&&
            y>=Math.floor(t*height/1000)&&y<Math.ceil(b*height/1000)
        }))return finish("out-of-zone")
        if(reserveMs&&expires-performance.now()<=reserveMs){refreshed++;continue}
        if(hold&&performance.now()+hold>=finishBy)return finish("hold-budget")
        const key=attempt+":"+(++attempted)
        if(hold)holds++
        previous={serial:attempted,frame:frames,action:gesture,x,y,hold,applied:false,locatedMs:Math.round(performance.now()-start)}
        tail.push(previous);if(tail.length>32)tail.shift()
        phase="input";gate.enter("executing");ages.push(performance.now()-at)
        sentAt=performance.now()
        previous.dispatchedMs=Math.round(sentAt-start);firstDispatchMs??=previous.dispatchedMs
        if(confirmedAt!==null)resumes.push(sentAt-confirmedAt)
        confirmedAt=null
        const receipt=await source.input({key,gesture,x:x+clip.x,y:y+clip.y,hold,expires,finishBy,frameAt:at},execution)
        if(receipt?.delivery)previous.delivery=receipt.delivery
        if(Number.isFinite(receipt?.delivery?.pressAt))firstPressMs??=Math.round(receipt.delivery.pressAt-start)
        if(Number.isFinite(receipt?.delivery?.pressAgeMs))firstPressMs??=Math.round(at-start+receipt.delivery.pressAgeMs)
        previous.returnedMs=Math.round(performance.now()-start)
        if(hold&&receipt?.delivery?.timing?.status==="verified")verifiedHolds++
        if(execution.aborted)return finish(stopped())
        if(receipt?.key===key&&["hold-budget","driver-timeout","not-sent","feedback-unavailable","hold-unverified","hold-mismatch"].includes(receipt.reason))return finish(receipt.reason)
        if(receipt?.key!==key||receipt.applied!==true)return finish("input-uncertain")
        previous.applied=true;applied++
        if(receipt.feedback?.conflict)return finish("feedback-conflict")
        if(receipt.feedback?.missing)return finish("feedback-missing")
        if(appAck&&receipt.feedback?.revision){
          valid(execution);if(performance.now()>=finishBy)return finish(stopped())
          received();previous.readback={...receipt.feedback};appReceipts++;seen++
          confirmed={serial:previous.serial,...previous.readback};previous=null
          if(appAck==="finish")return finish("complete")
          // The confirmed operation needs no second ack. The next decision
          // still has to see a new frame and pass the original trigger gate.
          nextCapture=performance.now()
        }
      }
    }
  }catch{
    if(execution.aborted||performance.now()>=finishBy||(!previous&&!canStart()))return finish(stopped())
    return finish(phase==="input"?"input-uncertain":phase+"-error")
  }
}
