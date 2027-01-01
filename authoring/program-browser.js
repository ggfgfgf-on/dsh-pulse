import {randomUUID} from "node:crypto"
import {sendInput,readOnce,sourcePages} from "./action-window.js"
import {releaseGraceMs} from "./browser-gesture.js"
import {pageBudget,programBudget,programNumber,seedPixelBudget,timingWindow,slowFrames,frameCosts} from "./program-budget.js"
import {stageLedger,stageEvidence} from "./program-recovery.js"
import {captureLane,latestCapture} from "./program-pipeline.js"
import {latestFrames,demandPixels,changedSpan} from "./program-source.js"
import {pngInfo,stat as summary,chooseFraming,fitFrameArea,checkTrackingArea} from "./program-frames.js"
import {frameEncoder} from "./frame-encoder.js"

const clock=()=>performance.now()
const fail=(ok,code)=>{if(!ok)throw Error(code)}
const round=n=>Math.round(n*100)/100
const dimensions=clip=>[clip.x,clip.y,clip.width,clip.height]
export function clipOf(input){
  const c={x:input?.x,y:input?.y,width:input?.width,height:input?.height}
  fail(dimensions(c).every(Number.isSafeInteger)&&c.x>=0&&c.y>=0&&c.width>=20&&c.height>=20&&c.width<=2560&&c.height<=1600&&c.x+c.width<=32768&&c.y+c.height<=32768,"clip")
  return Object.freeze(c)
}

// A provider may still have a local review dialog open when the owner stops.
export async function withLease(signal,operation){
  signal.throwIfAborted()
  // A synchronous operation may abort and throw before Promise.race is built.
  // Wake the waiter without leaving a rejected promise without a handler.
  const stop=Promise.withResolvers(),abort=()=>stop.resolve()
  signal.addEventListener("abort",abort,{once:true})
  try{
    const value=await Promise.race([operation(),stop.promise])
    if(signal.aborted)throw Error("interrupted")
    return value
  }finally{signal.removeEventListener("abort",abort)}
}

export function bindDelivery(delivery,parts,ports,plan){
  if(delivery===undefined)return
  const source=ports[parts[0].slot],program=parts[0].program
  const strategy=program.strategy??"auto"
  const interactive=strategy==="react"||strategy==="track"||strategy==="auto"&&["auto","fast"].includes(program.profile)
  if(delivery!=="latest"||parts.length!==1||ports.length!==1||parts[0].followView||
     source.subscribe||source.sharedRead||!source.latest||typeof source.captureAhead!=="function"||
     !interactive||(program.tick??16)>32)
    throw Error("连续取图需要单页原图或固定取景、提供方支持、非订阅的交互程序。可省略 delivery 使用原方式。")
  if(plan)plan[0].delivery=delivery
}

// The caller owns the page and its explicit grant. Never discover a browser,
// open a URL, access the DOM, activate a window or inject a global event here.
export async function runStream({parts,ports,compiler,signal,verify,progress,valid,delivery,gate}){
  bindDelivery(delivery,parts,ports)
  const life=new AbortController(),start=clock(),id=randomUUID()
  const active=AbortSignal.any([life.signal,signal,...ports.map(p=>p.signal)])
  const allowances=reviewStreams(parts,ports).flatMap(p=>p.stages).sort((a,b)=>a.stage-b.stage),perStage=parts.map(()=>0)
  const limits=parts.reduce((n,p)=>n+(p.program.limit??0),0)
  const {duration,setup,deadline}=pageBudget(parts,ports)
  const images=timingWindow(),checks=timingWindow(),liveTimes=timingWindow(),costs=frameCosts()
  const inputs=timingWindow(),decisions=timingWindow(),ownership=timingWindow()
  const seeds=[],events=[],bound=parts.map(s=>ports[s.slot]),counts=ports.map(()=>0)
  // Progress can lag a dispatched input. Keep the last serial per source even
  // when the worker closes before it can acknowledge the input.
  const lastSerial=ports.map(()=>0)
  const validReport=r=>{
    const ledger=stageLedger(parts,r,latest)
    return ledger&&r.sent<=sent&&ledger.used===perStage[ledger.stage-1]&&
      r.history.every((row,i)=>row.sent===perStage[i])
  }
  let sent=0,ticket=0,total=0,lastFrame,frameNumber=0,frameUsed=0,step=-1,worker,until=0,startedAt=0,reply,reason,ended=false,busy=false,status,latest=null
  const done=Promise.withResolvers(),abort=()=>finish("interrupted")
  let cropped=0,reviewPixels=0,fullReviewPixels=0,stream,streamIndex=-1,prevFormat,afterInput=0,lastEvidenceAt=0
  const feed={consumed:0,dropped:0,raw:0,fallback:0,reviews:0,shared:0,overwritten:0,copyExpired:0,stallBypass:0,
    pullReads:0,lateCapture:0,lateDecode:0,nonOpaque:0,decodeSkipped:0,copySkipped:0,capturePeakMs:0,decodePeakMs:0,retired:0,latePublish:0,reviewMisses:0,reviewFastFallback:0,coalesced:0,shortWaits:0,longestMisses:0,waitPeakMs:0,overlapReads:0,independentReads:0},ages=timingWindow()
  const lane=captureLane(active,why=>finish(why))
  const slow=slowFrames(active)
  let aligned=0,priorLive,latestLive;const decisionAge=timingWindow(),reviewAge=timingWindow()
  let pendingIO,prevIndex=-1,prevFrame,identical=0,wireBytes=0,verifiedAt=0,linkDeadline=Infinity
  let frameEpoch=0
  const current=()=>!ended&&clock()-verifiedAt<280&&valid()&&clock()<until
  const pump=delivery==="latest"?latestCapture(bound[0],active,current,why=>finish(why)):null
  // Only a direct page can offer a full, independently ordered choice check.
  const choiceChecks=parts.map(({followView},i)=>!pump&&!followView&&bound[i].choiceReview===true&&
    bound[i].lookahead===true&&!bound[i].subscribe&&!bound[i].sharedRead&&allowances[i].effects.some(e=>e.choiceReview))
  let spans=0,savedBytes=0,multiSpans=0,regionsSent=0,earlyReceipts=0
  let holds=0,verifiedHolds=0
  const demand=timingWindow(),fallback=timingWindow(),firstEvidence=timingWindow(),inputTail=[]
  let peakCapture=null,liveOrdinal=0
  function finish(why,msg){
    if(ended)return
    ended=true;reason=why;reply=msg;life.abort();done.resolve()
  }
  const checkpoint=()=>{active.throwIfAborted();fail(!ended&&valid()&&clock()<until,"expired")}
  const confirm=async()=>{checkpoint();const start=clock();await verify(active);checkpoint();verifiedAt=clock();ownership.push(verifiedAt-start)}
  let timer
  const arm=ms=>{clearTimeout(timer);timer=setTimeout(()=>finish("transport-timeout"),ms);timer.unref?.()}
  const send=(turn,header,body)=>{checkpoint();worker.writePacket({turn,...header},body)}
  async function handle(msg){
    if(ended||msg.kind==="ready")return
    if(msg.kind==="progress"){
      if(!validReport(msg.report)){finish("bad-receipt");return}
      const prev=latest;latest=msg.report
      if(!prev||prev.stage!==latest.stage||prev.eventNo!==latest.eventNo){
        if(events.length>=20)events.shift()
        events.push({stage:latest.stage,frames:latest.frames,sent:latest.sent,seen:latest.seen,label:latest.event??null,at:latest.elapsedMs})
      }
      try{progress?.(structuredClone(latest))}catch{finish("observer-closed")}return
    }
    if(msg.kind==="finished"||msg.kind==="failed"){
      const r=msg.report
      if(r&&(!validReport(r)||r.sent!==sent)){finish("bad-receipt");return}
      if(msg.kind==="finished"&&!r||r?.reason==="complete"&&(msg.kind!=="finished"||r.pending)){finish("bad-receipt");return}
      finish(r?.reason??msg.reason??"transport",msg);return
    }
    if(busy){finish("out-of-order");return}
    busy=true
    try{
      checkpoint();fail(msg.turn===++ticket&&Number.isSafeInteger(msg.index)&&!!bound[msg.index],"out-of-order")
      const i=msg.index,p=bound[i],entry=parts[i],slot=entry.slot
      if(msg.kind==="picture"){
        const seed=msg.phase==="seed"
        fail(seed?i===seeds.length&&step===-1:seeds.length===parts.length&&(msg.phase==="live"&&(step===i||step+1===i)||msg.phase==="confirm"&&step===i),"stage-order")
        if(msg.phase==="live"){
            // While paused, only the trusted worker can request the closing
            // reads of an issued stage. Never advance the epoch on those reads.
            const draining=msg.purpose==="ack"||msg.finishing===true&&step===i&&perStage[i]>0
            if(!draining){
                if(gate&&(gate.paused||gate.epoch!==frameEpoch)){
                    lane.cancelTimer();await gate.ready(active);await confirm()
                    priorLive=latestLive=null;afterInput=clock()
                }
                frameEpoch=gate?.epoch??0
            }
            gate?.enter(draining?"receipt":step!==i&&step>=0?"handoff":"waiting")
        }
        if(seed||step!==i||clock()-verifiedAt>=300)await confirm()
        if(!seed&&step!==i){
          await withLease(active,()=>lane.discard())
          const ttl=entry.program.compare?.maxAgeMs
          linkDeadline=ttl==null?Infinity:lastEvidenceAt+ttl
          if(ttl!=null)fail(step===i-1&&lastEvidenceAt>0,"handoff-expired")
          priorLive=latestLive=null;lastEvidenceAt=0;step=i;liveOrdinal=0
        }
        let patch=msg.region==null?null:clipOf(msg.region)
        const choiceReview=msg.choiceReview===true
        // An early full confirmation is evidence for the next read, never
        // another input. A crop, stage switch or consumed frame cannot qualify.
        const priorChoice=lastFrame?.choiceReview&&lastFrame.i===i&&lastFrame.id>frameUsed&&lastFrame.at>=afterInput
        if(priorChoice){
          latestLive=lastFrame
          lastEvidenceAt=lastFrame.at
        }
        if(choiceReview)fail(choiceChecks[i]&&msg.phase==="confirm"&&!patch&&lastFrame?.i===i&&
          (!lastFrame.confirmed||priorChoice)&&latestLive?.id===lastFrame.id&&lastFrame.id>frameUsed&&
          lastFrame.at>=afterInput,"choice-review-order")
        if(patch)fail((msg.phase==="confirm"||msg.phase==="live"&&entry.followView&&!limits)&&
          typeof p.captureRegion==="function"&&
          patch.x+patch.width<=p.clip.width&&patch.y+patch.height<=p.clip.height,"out-of-zone")
        arm(4500);slow.start();const t=clock()
        let pushed=null,ahead=null
        const tick=entry.program.tick??(entry.program.profile==="fast"||!entry.program.profile&&msg.strategy==="react"?8:16)
        if(msg.phase==="live"){
          if(streamIndex!==i){
            if(stream)await stream.close();stream=null;streamIndex=i;afterInput=t
            if(p.sharedRead===true)stream=demandPixels(p,active,feed)
            else if(p.subscribe)stream=latestFrames(p,active,feed,why=>finish(why))
          }
          const urgent=entry.program.limit>0||msg.purpose==="ack"||msg.strategy==="track"
          if(stream)stream.regulate(msg.interval??tick,urgent)
          const independent=p.pairedReview&&(!stream||msg.needsIndependent!==false)
          const oldest=msg.acceptAhead?Math.max(afterInput,t-32,lastEvidenceAt+tick,independent?latestLive?.received??0:0):t
          if(pump){
            if(msg.acceptAhead)ahead=await withLease(active,()=>pump.take(oldest,Math.min(72,(entry.program.gap??450)/2),false,msg.purpose==="ack"))
            else await withLease(active,()=>pump.fence())
          }else if(stream){
            pushed=await stream.observe(oldest,Math.min(65,Math.floor((entry.program.gap??450)/3)),urgent)
            if(!pushed&&stream.stalled?.()){
              // A free-running source can serialize all direct screenshots behind
              // stale producer requests. Retire it once per stage, never on one miss.
              stream.close();stream=null;feed.retired++
            }
            if(pushed&&latestLive){
              if(pushed.at<latestLive.received)feed.overlapReads++
              else feed.independentReads++
            }
          }
          else if(!entry.followView&&msg.acceptAhead)ahead=await withLease(active,()=>lane.take(i,oldest,Math.min(72,(entry.program.gap??450)/2)))
          else await withLease(active,()=>lane.discard())
          if(msg.purpose==="ack"&&ahead?.receipt&&ahead.at>=afterInput)earlyReceipts++
        }else if(msg.phase==="confirm"){
          // A separate capture started only after delivery of the observation
          // may cover the review while the native worker is still computing.
          const maxAge=Math.min(65,(entry.program.gap??450)/2)
          if(stream&&p.streamReview===true&&entry.program.strategy!=="strict"&&entry.program.strategy!=="standard")
            pushed=await stream.review(lastFrame.received,maxAge,
              Math.min(320,entry.program.gap??450)-(t-lastFrame.at)-Math.max(45,tick*2))
          if(pump)ahead=await withLease(active,()=>pump.take(lastFrame.received,maxAge,true))
          else if(!pushed){
            const earliest=choiceReview?Math.max(lastFrame.received,lastEvidenceAt+tick):lastFrame.received
            ahead=await withLease(active,()=>lane.take(i,earliest,maxAge,true))
          }
          if(ahead||pushed)patch=null
        }
        const scope=patch??p.clip,acquired=pushed?.at??ahead?.at??clock()
        const raw=pushed?.bytes??ahead?.bytes??(seed&&entry.seed?entry.seed:await withLease(active,()=>readOnce(p,()=>patch?p.captureRegion(patch,active):p.capture(active))))
        const bytes=Buffer.isBuffer(raw)?raw:Buffer.from(raw),bgrx=!!pushed?.raw
        checkpoint();const {width,height}=pushed||ahead?scope:pngInfo(bytes)
        if(pushed)ages.push(clock()-pushed.at)
        if(ahead?.latest){
          fail(!patch&&acquired>=afterInput,"pre-input-frame")
          if(msg.phase==="confirm")fail(acquired>=lastFrame.received,"review-order")
        }
        if(msg.phase==="live"){
          priorLive=latestLive;latestLive={i,at:acquired,received:clock(),id:frameNumber+1};lastEvidenceAt=acquired
        }
        fail(width===scope.width&&height===scope.height,"geometry")
        const now=clock(),duration=now-t
        const age=now-acquired
        costs.add(bytes.length,duration,pushed||ahead||seed&&entry.seed?undefined:age)
        slow.add(t,now,{stage:i+1,phase:msg.phase,ordinal:msg.phase==="live"?liveOrdinal+1:null,
          purpose:msg.purpose,method:pushed?.pulled?"shared-read":pushed?"subscription":ahead?.latest?"latest":ahead?"prefetch":patch?"region":"direct",
          beforeReadMs:round(Math.max(0,acquired-t)),ageMs:round(age),bytes:bytes.length})
        if(msg.phase==="live"){
          liveOrdinal++
          const queued=acquired-t,method=pushed?.pulled?"shared-read":pushed?"subscription":ahead?.latest?"latest":ahead?"prefetch":"direct"
          if(!ahead&&!pushed){
            demand.push(now-acquired);if(queued>=1)fallback.push(queued)
            if(pump)pump.required(now-acquired,Math.min(72,(entry.program.gap??450)/2))
            else if(!stream&&p.lookahead)lane.observeRead(i,now-acquired,Math.min(72,(entry.program.gap??450)/2))
          }
          if(!peakCapture||duration>peakCapture.totalMs)peakCapture={stage:i+1,frame:liveOrdinal,method,
            purpose:msg.purpose,totalMs:round(duration),waitBeforeFreshMs:round(Math.max(0,queued)),ageMs:round(now-acquired)}
        }
        if(seed)seeds.push(i)
        else {
          if(choiceReview){
            fail(acquired>=lastFrame.received,"choice-review-order")
            liveOrdinal++
          }
          lastFrame={i,confirmed:msg.phase==="confirm",choiceReview,at:acquired,received:now,id:++frameNumber}
          if(lastFrame.confirmed){
            checks.push(duration);reviewPixels+=width*height;fullReviewPixels+=p.clip.width*p.clip.height
            if(patch)cropped++
          }else liveTimes.push(duration)
        }
        total+=bytes.length;images.push(duration);arm(6400)
        // A partial review is never eligible to replace a full observation.
        const whole=!!(ahead||pushed)&&msg.phase==="confirm"
        const canPair=msg.phase==="live"&&p.pairedReview===true&&msg.strategy==="react"&&
          priorLive?.i===i&&priorLive.id>frameUsed&&priorLive.id===frameNumber-1&&priorLive.at>=afterInput&&
          acquired>=priorLive.received&&now-acquired<55&&now-priorLive.at<Math.min(120,(entry.program.gap??450)-20)
        if(!patch&&prevIndex===i&&prevFormat===bgrx&&prevFrame?.equals(bytes)){identical++;send(ticket,{width,height,same:true,whole,canPair})}
        else {
          const span=!patch&&bgrx&&prevIndex===i&&prevFormat?changedSpan(prevFrame,bytes,width):null
          if(!patch){prevIndex=i;prevFormat=bgrx;prevFrame=pushed||ahead?bytes:Buffer.from(bytes)}
          if(span){
            spans++;savedBytes+=bytes.length-span.bytes.length;regionsSent+=span.ranges?span.ranges.length/2:1
            if(span.ranges)multiSpans++
          }
          const body=span?.bytes??bytes
          wireBytes+=body.length
          send(ticket,{width,height,...(bgrx?{bgrx:true}:{}),...(span?.ranges?{ranges:span.ranges}:span?{offset:span.start}:{}),whole,canPair},body)
        }
        // The worker suppresses ahead when the preceding target could form a pair.
        // Ordered timestamps by themselves do not imply a possible click.
        if(msg.phase==="live"&&!entry.followView&&msg.ahead&&!p.subscribe&&!p.sharedRead&&clock()-verifiedAt<280&&valid()&&clock()<until){
          const maxAge=Math.min(72,(entry.program.gap??450)/2)
          if(pump)pump.offer(acquired+tick,Math.max(tick,msg.interval??tick),maxAge)
          else if(clock()-acquired>=tick)lane.offer(p,i,false,maxAge)
          else if(msg.strategy==="react"&&tick<=16&&entry.program.limit>0)
            lane.schedule(p,i,acquired+tick,maxAge,()=>!ended&&step===i&&clock()-verifiedAt<280&&valid()&&clock()<until)
        }
        return
      }
      lane.cancelTimer()
      if(pump)await withLease(active,()=>pump.fence())
      fail(msg.kind==="input"&&step===i&&lastFrame?.i===i&&frameUsed<lastFrame.id,"duplicate")
      const paired=msg.aligned===true
      fail((msg.choiceReview===true)===lastFrame.choiceReview,"choice-review-mismatch")
      if(lastFrame.choiceReview)fail(!paired&&msg.gesture==="tap"&&msg.hold===0&&!msg.signal&&
        latestLive?.id===lastFrame.id-1&&latestLive.id>frameUsed&&lastFrame.at>=latestLive.received,"choice-review-scope")
      if(paired){
        fail(p.pairedReview===true&&entry.program.strategy==="react"&&msg.gesture==="tap"&&msg.hold===0&&
          !lastFrame.confirmed&&latestLive?.id===lastFrame.id&&priorLive?.i===i&&priorLive.id===lastFrame.id-1&&
          priorLive.id>frameUsed&&priorLive.at>=afterInput&&latestLive.at>=priorLive.received&&
          allowances[i].effects.some(e=>e.zone===msg.zone&&e.focus===msg.signal&&e.focus&&e.paired),"pair-order")
      }else fail(lastFrame.confirmed,"review-required")
      fail(sent<limits&&counts[slot]<p.limit&&p.gestures.includes(msg.gesture)&&["move","tap"].includes(msg.gesture),"scope")
      const {x,y,hold}=msg,c=p.clip,zone=entry.program.zones[msg.zone]
      fail(Array.isArray(zone)&&Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<c.width&&y<c.height&&Number.isSafeInteger(hold)&&hold>=0&&hold<=1500,"bounds")
      fail(perStage[i]<(entry.program.limit??0)&&allowances[i].effects.some(e=>e.action===msg.gesture&&e.zone===msg.zone&&
        e.hold===hold&&e.focus===(msg.signal??null)&&(!lastFrame.choiceReview||e.choiceReview)),"scope")
      const [l,t,r,b]=zone
      fail(x>=Math.floor(l*c.width/1000)&&x<Math.ceil(r*c.width/1000)&&y>=Math.floor(t*c.height/1000)&&y<Math.ceil(b*c.height/1000),"out-of-zone")
      await confirm();const before=clock()
    // A native input packet cannot be re-planned here. If its observation
    // preceded a pause, require a new program check rather than replay it.
    fail(!gate||!gate.paused&&frameEpoch===gate.epoch,"pause-recheck")
      const expires=paired?Math.min(latestLive.at+85,priorLive.at+Math.min(150,entry.program.gap??450)):
        Math.min(lastFrame.at,lastEvidenceAt)+Math.min(320,entry.program.gap??450)
      // A handoff must be fresh at dispatch. Only the hard lease bounds release.
      const startBy=perStage[i]===0?Math.min(linkDeadline,expires):expires
      fail(before<linkDeadline||perStage[i]>0,"handoff-expired")
      fail(before<startBy&&before+hold<until,"stale")
      if(paired)aligned++
      decisionAge.push(before-lastEvidenceAt);reviewAge.push(before-lastFrame.at)
      frameUsed=lastFrame.id;sent++;perStage[i]++;counts[slot]++;lastSerial[slot]=sent;decisions.push(before-lastFrame.received);arm(2200+hold)
      const key=id+":"+sent
      const first=paired?priorLive:latestLive
      firstEvidence.push(before-first.at)
      if(inputTail.length===12)inputTail.shift()
      const timing={stage:i+1,serial:sent,localSerial:perStage[i],frame:liveOrdinal,mode:paired?"paired":lastFrame.choiceReview?"choice-review":"separate",
        sinceLastInputMs:sent>1&&parts.length===1?round(first.at-afterInput):null,
        firstAgeMs:round(before-first.at),lastAgeMs:round(before-lastFrame.at),
        betweenMs:round(lastFrame.at-first.received),deliveryMs:null}
      inputTail.push(timing)
      if(hold)holds++
      gate?.enter("executing")
      pendingIO=sendInput(p,{x:c.x+x,y:c.y+y,gesture:msg.gesture,hold,key,finishBy:until,expires:Math.min(startBy,until-hold),paired,choiceChecked:lastFrame.choiceReview,focus:msg.signal},active)
      const receipt=await pendingIO;pendingIO=null
      if(ended)return
      if(receipt?.key===key){
        const state=receipt.delivery
        if(["confirmed","not-sent","unconfirmed"].includes(state?.press))timing.press=state.press
        if(["confirmed","not-needed","unconfirmed"].includes(state?.release))timing.release=state.release
        if(state?.timing&&hold){
          const {level,status,actualMs,dispatchMs,replyMs}=state.timing
          if(["dispatch","receiver","executor"].includes(level)&&["verified","unverified","mismatch"].includes(status))
            timing.hold={level,status,requestedMs:hold,...Object.fromEntries(Object.entries({actualMs,dispatchMs,replyMs}).filter(([,v])=>Number.isFinite(v)&&v>=0))}
        }
        if(["not-sent","feedback-unavailable","driver-timeout","hold-unverified","hold-mismatch"].includes(receipt.reason))throw Error(receipt.reason)
      }
      if(timing.hold?.status==="verified")verifiedHolds++
      priorLive=latestLive=null;afterInput=clock();inputs.push(afterInput-before);checkpoint()
      fail(receipt?.key===key&&receipt.applied===true,"transport-unknown")
      if(receipt.feedback?.conflict)throw Error("feedback-conflict")
      if(receipt.feedback?.missing)throw Error("feedback-missing")
      const early=!!p.appSignal&&receipt.feedback?.value===p.appSignal&&Number.isSafeInteger(receipt.feedback.revision)&&receipt.feedback.revision>0
      if(early)timing.appReceipt=true
      timing.deliveryMs=round(afterInput-before);arm(6400);send(ticket,early?{applied:true,readNow:true}:{applied:true})
      gate?.enter("receipt")
      // Only start after an acknowledged input. The worker still asks for and
      // validates the actual feedback; this capture is never an approval.
      const strategy=entry.program.strategy??"auto",profile=entry.program.profile
      if((strategy==="react"||strategy==="track"||strategy==="auto"&&["fast","auto"].includes(profile))&&
         (entry.program.tick??16)<=32&&clock()-lastEvidenceAt>=(entry.program.tick??16)&&
         clock()-verifiedAt<280&&valid()&&clock()<until){
        const maxAge=Math.min(72,(entry.program.gap??450)/2)
        if(pump)pump.offer(afterInput,entry.program.tick??16,maxAge)
        else lane.offer(p,i,true,maxAge)
      }
    }catch(error){finish(active.aborted?"interrupted":/^[a-z-]{2,32}$/.test(error?.message??"")?error.message:"provider")}
    finally{busy=false}
  }
  try{
    active.throwIfAborted();active.addEventListener("abort",abort,{once:true});arm(18000)
    worker=await compiler.start("--program-stream",handle,active)
    startedAt=clock();until=Math.min(deadline,startedAt+duration+setup)
    fail(deadline-startedAt>=duration+setup,"page-lease")
    worker.finished.then(()=>finish("worker-closed"))
    await confirm();arm(6400);send(0,{parts:parts.map(({program,carry,slot,followView},i)=>({
      program,carry:carry??[],followView:followView===true,regions:typeof ports[slot].captureRegion==="function",
      paired:ports[slot].pairedReview===true&&program.strategy==="react",choiceReview:choiceChecks[i]
    }))})
    await done.promise
  }catch(error){finish(active.aborted?"interrupted":error?.message==="page-lease"?"page-lease":"startup")}
  finally{
    clearTimeout(timer);active.removeEventListener("abort",abort);life.abort()
    // The remote driver may never reply. Wait only for ordered release; the
    // provider stays fenced independently of the worker and of this result.
    const draining=pendingIO?withLease(AbortSignal.timeout(releaseGraceMs+40),()=>pendingIO).catch(()=>{}):null
    await stream?.close();await pump?.close();await lane.close()
    if(worker)await worker.finished
    await draining
  }
  status=reply?.report??latest
  const seen=status?.seen??0,chain=reply?.report?stageEvidence(parts,reply.report):null
  const pendingSlots=lastSerial.flatMap((n,i)=>n>seen?[i]:[])
  const programComplete=reason==="complete"&&sent===seen&&!status?.pending&&!!chain
  const needsResultCheck=!!sent&&(!programComplete||!chain.allVisual||!!chain.resultReview.length)
  return {phase:reason==="complete"?"finished":"stopped",reason,report:status,events,attempted:sent,seen,bySource:counts,
    holdTiming:{requested:holds,verified:verifiedHolds,unverified:holds-verifiedHolds},
    resultReview:chain?.resultReview??null,chain,pendingSlots,pending:sent!==seen||!!status?.pending,programComplete,
    observedComplete:programComplete&&!needsResultCheck,needsResultCheck,
    visualVerified:programComplete&&chain.allVisual&&!needsResultCheck,businessConfirmed:false,
    next:sent!==seen||status?.pending?"check-original":needsResultCheck?"inspect-result-signal":chain?.recheck?.action??"inspect-stage",
    transport:{byPayload:costs.report(summary),latest:pump?.stats()??null,slowReads:slow.report(),pixels:reply?.pixels??null,warm:!!worker?.warm,startupMs:worker?.startupMs??null,totalMs:round(clock()-start),frames:images.length,bytes:total,wireBytes,identical,spans,savedBytes,multiSpans,regionsSent,earlyReceipts,
      captureMs:summary(images),liveCaptureMs:summary(liveTimes),directMs:summary(demand),fallbackWaitMs:summary(fallback),peakCapture,confirmCaptureMs:summary(checks),cropped,reviewPixels,fullReviewPixels,
      paired:aligned,inputTail,firstEvidenceAgeMs:summary(firstEvidence),observationAgeMs:summary(decisionAge),reviewAgeMs:summary(reviewAge),pipeline:lane.stats(),stream:{...feed,ageMs:summary(ages)},ownershipMs:summary(ownership),readyToInputMs:summary(decisions),inputMs:summary(inputs)}}
}

// The caller reviews the original program and input envelope. Only the
// private observation view may narrow. Source IDs, leases and input remain
// bound to the original owner. Do not replace a reviewed seed with a live read.
export function observationView(parts,ports,checks,check,plan,read,force=false){
  const stage=parts[0],source=ports[stage.slot]
  const unsupported=parts.length!==1||ports.length!==1||source.subscribe||source.sharedRead||
    typeof source.captureRegion!=="function"||source.clip.width>1280||source.clip.height>900
  if(force&&(unsupported||!read))throw Error("按区采集仅支持一个原像素页面、一个固定程序，无订阅。")
  const choice=unsupported?{mode:"full",reason:"source-or-stages"}:force?{mode:"fixed"}:
    chooseFraming(stage.program,source.clip,checks[0].actions)
  for(const row of plan)row.framing=choice
  if(choice.mode==="full")return {parts,ports,choice}
  if(choice.mode==="follow"){
    const follow={...stage,followView:true}
    return {parts:[follow],ports,choice}
  }
  const {feedArea:a,program}=fitFrameArea(stage.program,source.clip,checks[0].actions)
  const local=[{...stage,program}]
  if(!check(local).ok)throw Error("局部标定无法通过预检，请使用原图。")
  if(stage.seed){
    const encoder=frameEncoder({feedArea:a})
    try{local[0].seed=Buffer.from(encoder.encode(stage.seed).png,"base64")}finally{encoder.close()}
  }
  const clip=clipOf({x:source.clip.x+a.x,y:source.clip.y+a.y,width:a.width,height:a.height})
  plan[0].captureClip=clip
  const region={x:a.x,y:a.y,width:a.width,height:a.height}
  const view={...source,clip,lookahead:!!read&&source.lookahead,
    capture:active=>read?read(active,clip):source.captureRegion({...region},active),
    captureAhead:read?(active,ms)=>read(active,clip,Math.max(1,Math.min(72,Math.floor(ms)))):
      source.latest?(active,ms)=>source.captureRegion({...region},active,ms):undefined,
    captureRegion(area,active){
      const r=clipOf(area)
      if(r.x+r.width>clip.width||r.y+r.height>clip.height)throw Error("out-of-zone")
      return source.captureRegion({...r,x:a.x+r.x,y:a.y+r.y},active)
    }
  }
  if(sourcePages.has(source))sourcePages.set(view,sourcePages.get(source))
  return {parts:local,ports:[view],clip,area:a,choice}
}

export function reviewStreams(parts,ports){
  const plan=new Map();let seedPixels=0
  for(const [i,stage] of parts.entries()){
    const p=ports[stage.slot]
    if(stage.seed!==undefined&&(!Buffer.isBuffer(stage.seed)||!stage.seed.length))throw Error("Invalid seed")
    if(!Number.isInteger(stage.slot)||!p||!p.clip||p.signal.aborted||typeof p.capture!=="function"||typeof p.review!=="function")throw Error("Missing live source")
    checkTrackingArea(stage.program,p.clip)
    seedPixels+=p.clip.width*p.clip.height
    if(seedPixels>seedPixelBudget)throw Error("标定画面合计过大，请缩小各段取景或分组。")
    const m=stage.program,limit=m.limit??0
    if(p.sharedRead===true&&(limit||p.limit!==0||p.subscribe||p.streamReview||p.pairedReview||p.lookahead||
      p.clip.width>1280||p.clip.height>900||p.clip.width*p.clip.height>1048576))throw Error("shared-read-scope")
    if(m.capture)throw Error("Window capture selection is not valid for supplied pages")
    if(Object.values(m.watch).some(x=>x[0]==="sound"))throw Error("Browser sources cannot capture audio")
    const row=plan.get(stage.slot)??{slot:stage.slot,label:p.label,clip:p.clip,ms:0,limit:0,stages:[]}
    row.ms+=programBudget(m).ms;row.limit+=limit
    if(limit&&typeof p.appSignal==="string"&&/^[a-zA-Z0-9_-]{1,40}$/.test(p.appSignal))row.appAck={mode:"wake",value:p.appSignal}
    if(row.appAck){
      row.requireFeedback=!!p.requireFeedback||parts.some(s=>s!==stage&&s.program.limit>0)||row.limit>1
      row.ackMs=Number.isInteger(p.appWaitMs)?p.appWaitMs:80
    }
    if(!Number.isSafeInteger(p.limit)||p.limit<0||p.limit>programNumber||row.limit>p.limit)throw Error("Program exceeds granted inputs")
    const effects=[],choiceZones=new Set()
    function scan(code){
      for(const a of code){
        if(p.choiceReview===true&&m.strategy==="react"&&a[0]==="choose"&&!(a[4]??0)&&
          a[2].every(k=>m.watch[k]?.[0]==="color")){
          for(const key of a[2])choiceZones.add(m.watch[key][1])
        }
        if(a[0]==="send"){
          if(!p.gestures.includes(a[1])||!["tap","move"].includes(a[1])||typeof p.input!=="function")throw Error("Gesture outside grant")
          const focus=a.length===4&&a[1]==="tap"&&Array.isArray(a[3])&&a[3][0]==="focus"?a[3][1]:null
          const follow=a[1]==="move"&&Array.isArray(a[3])&&a[3][0]==="follow"?a[3]:null
          effects.push({action:a[1],...(follow?{follow:structuredClone(follow)}:{}),zone:a[2],region:m.zones[a[2]],hold:a.length===4&&a[1]==="tap"&&!focus?a[3]:0,
            dynamic:a.length===5||a[1]==="move"&&a.length===4||!!focus,focus,paired:!!focus&&m.strategy==="react"&&p.pairedReview===true})
        }
        if(a[0]==="if"||a[0]==="while"){scan(a[2]);if(a[3])scan(a[3])}
      }
    }
    scan(m.code);for(const body of Object.values(m.fn??{}))scan(body)
    for(const e of effects)if(choiceZones.has(e.zone)&&e.action==="tap"&&!e.dynamic&&e.hold===0)e.choiceReview=true
    if(effects.some(e=>e.hold))row.holdTiming=p.holdTiming??{level:"dispatch"}
    const branches=m.code[0]?.[0]==="pursue"?m.code[0][1].map(([when,fn])=>({
      when,zone:m.fn[fn][0][2],ack:m.fn[fn][1].slice(1),maxUses:1
    })):undefined
    row.stages.push({stage:i+1,...(p.sharedRead?{sharedRead:true}:{}),effects,...(branches?{branches}:{}),carry:stage.carry??[],program:m,streamReview:p.streamReview===true&&!!p.subscribe&&!["standard","strict"].includes(m.strategy)});plan.set(stage.slot,row)
  }
  return [...plan.values()]
}
