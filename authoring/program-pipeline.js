import {pngInfo,stat} from "./program-frames.js"
import {timingWindow} from "./program-budget.js"
import {readOnce} from "./action-window.js"

// A reader can ignore both the requested budget and cancellation. Stop
// awaiting it here while readOnce continues to fence only its own page.
async function speculative(port,signal,budget,request){
  const wake=Promise.withResolvers(),stop=()=>wake.reject(Error("capture-interrupted"))
  signal.throwIfAborted()
  const timer=setTimeout(stop,budget+80)
  signal.addEventListener("abort",stop,{once:true})
  try{return await Promise.race([readOnce(port,request),wake.promise])}
  finally{clearTimeout(timer);signal.removeEventListener("abort",stop)}
}

// At most one acquisition in flight. No buffered loop: each actual sample
// can arrange one successor, but there is never a backlog of screenshots.
export function captureLane(signal,stop){
  let pending,started=0,used=0,dropped=0,forReview=0,closed=false,bytes=0
  const overlap=timingWindow(),age=timingWindow(),cost=timingWindow()
  let asleep=0,misses=0,skip=0,penalty=0,stage=-1,expired=0,late=0,slow=0
  const wait=timingWindow(),wasted=timingWindow(),limits=timingWindow()
  let timedOut=0,nearExpiry=0,estimate=0,spread=0,limited=0
  let timer,scheduled=0,dueReads=0,cancelled=0
  let suspended=false,healthy=0,deferrals=0,suspensions=0,recoveries=0
  let demandFloor=0,timeoutPauses=0,skippedByCost=0,drainPauses=0
  let pressure=0,cleanPrefetch=0,skippedBusy=0
  const drain=timingWindow()
  function select(index){
    if(stage===index)return
    asleep=misses=penalty=estimate=spread=healthy=demandFloor=pressure=cleanPrefetch=0;stage=index;suspended=false
  }
  function suspend(){
    if(!suspended){suspensions++;pressure=Math.min(3,pressure+1)}
    cleanPrefetch=0
    suspended=true;healthy=0
  }
  function observeRead(index,elapsed,maxAge){
    select(index)
    // A fast prefetch history must not set a deadline below the cost
    // of recent required reads on the same stage. Cap it by frame age.
    demandFloor=Math.max(elapsed*1.2,demandFloor*.8)
    if(elapsed>=maxAge*.88){
      suspend()
    }else if(suspended){
      healthy=elapsed<=maxAge*.65?healthy+1:0
      if(healthy>=2**pressure){
        suspended=false;recoveries++;healthy=asleep=misses=penalty=0
        estimate=elapsed;spread=0
      }
    }
  }
  const now=()=>performance.now()
  // For a short capture the next eligible tick can fall while the native
  // reader is still waiting. Keep one timer, never a second pending read.
  function cancelTimer(){
    if(timer!==undefined){clearTimeout(timer);timer=undefined;cancelled++}
  }
  function schedule(port,index,notBefore,maxAge,valid){
    if(closed||signal.aborted||pending||timer!==undefined||!port.lookahead||port.subscribe)return
    const delay=notBefore-now()
    if(delay<=0){offer(port,index,false,maxAge);return}
    if(delay>12)return
    select(index)
    if(asleep>0||suspended){if(asleep>0)asleep--;if(suspended)deferrals++;skip++;return}
    scheduled++
    const dispatch=()=>{
      timer=undefined
      if(closed||signal.aborted||pending){cancelled++;return}
      try{if(!valid()){cancelled++;return}}catch{stop("capture-failed");return}
      const remaining=notBefore-now()
      if(remaining>0){timer=setTimeout(dispatch,Math.ceil(remaining));timer.unref?.();return}
      dueReads++;offer(port,index,false,maxAge)
    }
    timer=setTimeout(dispatch,Math.ceil(delay));timer.unref?.()
  }
  function offer(port,index,receipt=false,maxAge=72){
    cancelTimer()
    if(closed||signal.aborted||pending||!port.lookahead||port.subscribe)return
    select(index)
    if(suspended){deferrals++;skip++;return}
    if(asleep>0){asleep--;skip++;return}
    // A measured read already close to expiry leaves no useful margin for
    // a speculative copy. Required reads and receipt checks are unaffected.
    if(!receipt&&estimate&&estimate+spread>=maxAge*.84){skippedBusy++;suspend();return}
    if(!receipt&&demandFloor>=maxAge-3){skippedByCost++;return}
    const at=now();started++
    const bounded=typeof port.captureAhead==="function"
    // Reserve a few milliseconds for decoding and transport. Only the
    // provider times out a read: never race two acquisitions on one page.
    const budget=Math.max(1,Math.floor(Math.min(maxAge-3,estimate?Math.max(34,demandFloor,estimate*1.75+spread*2):maxAge)))
    if(bounded){limited++;limits.push(budget)}
    const read=async()=>{
      const raw=await speculative(port,signal,budget,()=>bounded?port.captureAhead(signal,budget):port.capture(signal))
      signal.throwIfAborted()
      if(bounded&&raw===null){
        // A timed-out request already consumed the speculative budget.
        // Recurrent stalls require a longer streak of healthy demand reads.
        timedOut++;timeoutPauses++;cost.push(now()-at);suspend();return null
      }
      const buffer=Buffer.from(raw)
      const size=pngInfo(buffer)
      if(size.width!==port.clip.width||size.height!==port.clip.height)throw Error("geometry")
      const end=now(),elapsed=end-at;cost.push(elapsed);bytes+=buffer.length
      if(elapsed>=maxAge*.88)suspend()
      spread=estimate?spread*.75+Math.abs(elapsed-estimate)*.25:0
      estimate=estimate?estimate*.75+elapsed*.25:elapsed
      return {bytes:buffer,at,end,receipt}
    }
    const work=read().catch(()=>{if(!signal.aborted&&!closed)stop("capture-failed");return null})
    pending={index,at,work,maxAge}
  }
  function backoff(){
    penalty=Math.min(6,penalty+1);asleep=2**penalty;misses=0
  }
  async function take(index,earliest,maxAge,review=false){
    cancelTimer()
    const item=pending;if(!item)return null
    const request=now(),frame=await item.work
    if(pending===item)pending=null
    signal.throwIfAborted();wait.push(now()-request)
    if(!frame||item.index!==index||frame.at<earliest||now()-frame.at>maxAge){
      if(frame){if(frame.at<earliest)late++;else expired++}
      dropped++
      wasted.push(now()-request)
      // A capture that exceeded its own lifetime cannot be rescued by
      // asking earlier. Use demand reads until the next short probe.
      const slowCapture=frame&&frame.end-frame.at>maxAge
      if(slowCapture)slow++
      if(frame&&(slowCapture||++misses>=2))backoff()
      return null
    }
    if(frame.end-frame.at>=maxAge*.85){nearExpiry++;asleep=Math.max(asleep,1)}
    else {
      penalty=Math.max(0,penalty-1)
      if(++cleanPrefetch>=4){pressure=Math.max(0,pressure-1);cleanPrefetch=0}
    }
    misses=0
    used++;if(review)forReview++
    age.push(now()-frame.at);overlap.push(Math.max(0,Math.min(frame.end,request)-frame.at))
    return frame
  }
  async function discard(){
    cancelTimer()
    if(!pending)return
    const item=pending,at=now();await item.work;const elapsed=now()-at;drain.push(elapsed)
    if(item.index===stage&&elapsed>=item.maxAge*.75){drainPauses++;suspend()}
    if(pending===item){pending=null;dropped++}
  }
  return {offer,take,discard,schedule,cancelTimer,observeRead,async close(){
      closed=true;cancelTimer()
      if(pending){pending=null;dropped++}
    },
    stats:()=>({started,used,dropped,forReview,skippedBusy,skippedByCost,drainPauses,pressure,suspensions,deferrals,recoveries,timeoutPauses,drainMs:stat(drain),scheduled,dueReads,cancelled,skip,expired,tooEarly:late,slow,limited,timedOut,nearExpiry,budgetMs:stat(limits),waitMs:stat(wait),discardWaitMs:stat(wasted),bytes,captureMs:stat(cost),overlapMs:stat(overlap),ageMs:stat(age)})}
}

// Opt-in capture on an already reviewed, single page. Keep one completed
// observation and one read in flight. A grant to look ahead is short lived;
// it cannot cross an input, review, new stage or cancellation.
export function latestCapture(port,signal,valid,fail){
  const clock=()=>performance.now(),age=timingWindow(),cost=timingWindow(),drain=timingWindow()
  const stats={started:0,delivered:0,overwritten:0,discarded:0,timedOut:0,stale:0,
    demand:0,afterInput:0,review:0,pauses:0,recoveries:0,deferrals:0,producerYields:0,backoffLevel:0,avoidedLateStarts:0,skipReplacements:0,longDrains:0,lateByBudget:0,budgetBypass:0,bytes:0}
  let slot,work,timer,closed=false,blocked=false,good=0,until=0,next=0,period=0,limit=0
  let estimate=0,deviation=0,steady=0
  function halt(){clearTimeout(timer);timer=undefined;until=0}
  function discard(){if(slot)stats.discarded++;slot=undefined}
  function pace(elapsed,maxAge){
    if(elapsed>=maxAge*.88){
      if(!blocked){stats.pauses++;stats.backoffLevel=Math.min(3,stats.backoffLevel+1)}
      blocked=true;good=steady=0;halt()
      return
    }
    deviation=estimate?deviation*.75+Math.abs(elapsed-estimate)*.25:0
    estimate=estimate?estimate*.75+elapsed*.25:elapsed
    if(blocked){
      good=elapsed<=maxAge*.65?good+1:0
      if(good>=2**stats.backoffLevel){stats.recoveries++;blocked=false;good=0}
    }else if(++steady>=6){
      steady=0;stats.backoffLevel=Math.max(0,stats.backoffLevel-1)
    }
  }
  function schedule(){
    if(closed||signal.aborted||blocked||work||timer!==undefined||clock()>=until)return
    // A fresh unread slot already covers the next live request. Defer its
    // replacement until it approaches the 32 ms eligibility boundary.
    // take() cancels this timer synchronously, including on an input fence.
    if(slot){
      const spare=Math.min(limit,32)-(clock()-slot.at)
      if(spare>0){
        stats.skipReplacements++;stats.producerYields++
        timer=setTimeout(()=>{timer=undefined;schedule()},Math.ceil(spare))
        timer.unref?.();return
      }
    }
    const delay=next-clock()
    // Never let speculative work near the end of the offer delay the next
    // required capture. Use the measured cost for this source only.
    if(estimate&&clock()+Math.max(0,delay)+estimate+deviation>=until){
      stats.avoidedLateStarts++;halt();return
    }
    if(delay>0){timer=setTimeout(()=>{timer=undefined;schedule()},Math.ceil(delay));timer.unref?.();return}
    try{if(!valid()){halt();return}}catch{halt();fail("capture-failed");return}
    const maxAge=limit
    work=Promise.resolve().then(async()=>{
      if(closed||signal.aborted||clock()>=until||!valid())return
      const at=clock(),budget=Math.floor(Math.min(maxAge-3,until-at))
      // Recheck the offer after the timer and microtask. Do not start a
      // request whose own deadline is later than the offer it serves.
      if(budget<1||estimate&&budget<=estimate+deviation){
        stats.budgetBypass++;halt();return
      }
      stats.started++;next=at+period
      const raw=await speculative(port,signal,budget,()=>port.captureAhead(signal,budget))
      if(closed||signal.aborted)return
      const end=clock(),ms=end-at;cost.push(ms)
      if(raw===null){stats.timedOut++;pace(maxAge,maxAge);return}
      if(ms>=budget){
        stats.stale++;stats.lateByBudget++;pace(ms,maxAge);halt();return
      }
      const bytes=Buffer.from(raw),size=pngInfo(bytes)
      if(size.width!==port.clip.width||size.height!==port.clip.height)throw Error("geometry")
      stats.bytes+=bytes.length;pace(ms,maxAge)
      if(slot)stats.overwritten++
      slot={bytes,at,end,latest:true}
    }).catch(()=>{halt();if(!closed&&!signal.aborted)fail("capture-failed")})
      .finally(()=>{work=undefined;schedule()})
  }
  function offer(earliest,interval,maxAge){
    if(closed||signal.aborted)return
    if(blocked){stats.deferrals++;return}
    period=Math.max(8,Math.min(32,interval));limit=maxAge
    next=Math.max(earliest,next);until=clock()+Math.min(120,2*maxAge)
    schedule()
  }
  async function settle(){
    halt()
    if(work){
      const start=clock();await work
      const elapsed=clock()-start;drain.push(elapsed)
      if(elapsed>limit){
        stats.longDrains++
        // A drain already consumed an entire frame lifetime. Do not leave
        // a stale slot or go back to speculative reads after one fast sample.
        stats.backoffLevel=Math.max(2,stats.backoffLevel)
        if(!blocked)stats.pauses++
        blocked=true;good=steady=0;discard()
      }
    }
  }
  async function fence(){await settle();discard()}
  async function take(earliest,maxAge,review=false,receipt=false){
    halt()
    const eligible=()=>slot&&slot.at>=earliest&&clock()-slot.at<=maxAge
    // On review the next message may dispatch input. No screenshot may
    // still be waiting on this page when the independent review is used.
    if(review||!eligible())await settle()
    signal.throwIfAborted()
    if(!eligible()){if(slot)stats.stale++;discard();return null}
    const image=slot;slot=undefined;age.push(clock()-image.at);stats.delivered++
    if(review)stats.review++
    if(receipt)stats.afterInput++
    return image
  }
  return {offer,take,fence,
    required(ms,maxAge){stats.demand++;pace(ms,maxAge)},
    async close(){
      closed=true;halt();discard()
    },
    stats:()=>({...stats,ageMs:stat(age),captureMs:stat(cost),drainMs:stat(drain)})}
}
