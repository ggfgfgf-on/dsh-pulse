import {pngInfo} from "./program-frames.js"
import {accessPixels} from "./program-shared.js"
import {Worker} from "node:worker_threads"

// Demand-driven mode for a single shared screenshot backend. The converter
// cannot trigger another acquisition, even when the last frame is late.
export function demandPixels(port,signal,counts){
  const {width,height}=port.clip
  let closed=false,seq=0,pending,misses=0,pause=0,stopping,accepted
  const worker=new Worker(new URL("./observation-worker.js",import.meta.url),{workerData:{width,height}})
  const receive=()=>new Promise((resolve,reject)=>{pending={resolve,reject}})
  const boot=receive()
  boot.catch(()=>{})
  const close=()=>{
    if(!closed){
      closed=true;signal.removeEventListener("abort",close)
      pending?.reject(Error("pixel-reader-stopped"));pending=accepted=null
      stopping=worker.terminate().catch(()=>{})
    }
    return stopping
  }
  worker.on("message",m=>{const p=pending;pending=null;p?.resolve(m)})
  worker.once("error",close);worker.once("exit",close)
  signal.addEventListener("abort",close,{once:true})
  if(signal.aborted)close()
  function miss(kind){
    accepted=null
    counts[kind]++;counts.dropped++;counts.fallback++
    if(++misses>=2){pause=4;misses=0}
    return null
  }
  async function observe(after,cap){
    if(closed||pending&&seq>0)throw Error("pixel-reader-stopped")
    if(!(await boot).ready)throw Error("pixel-reader-start")
    signal.throwIfAborted()
    let at=performance.now();const maxAge=Math.min(80,cap+15)
    if(at<after){
      // Do not ask the provider for a replacement before its evidence fence.
      const delay=after-at
      if(delay>cap)throw Error("pixel-window")
      await new Promise(resolve=>setTimeout(resolve,Math.ceil(delay)))
      signal.throwIfAborted();at=performance.now()
      if(at<after)throw Error("pixel-window")
    }
    if(pause){pause--;counts.stallBypass++;counts.fallback++;return null}
    const raw=await port.capture(signal);signal.throwIfAborted()
    if(closed)throw Error("pixel-reader-stopped")
    const shotMs=performance.now()-at
    counts.pullReads++;counts.capturePeakMs=Math.max(counts.capturePeakMs,Math.round(shotMs*100)/100)
    if(shotMs>maxAge)return miss("lateCapture")
    if(!(raw instanceof Uint8Array)||raw.buffer instanceof SharedArrayBuffer||raw.length>4194304)throw Error("pixel-format")
    const data=new Uint8Array(raw),sequence=++seq,ready=receive()
    try{worker.postMessage({data,sequence,at,base:accepted?.sequence},[data.buffer])}catch(e){pending=null;throw e}
    const result=await ready;signal.throwIfAborted()
    if(result.sequence!==sequence||result.at!==at)throw Error("pixel-order")
    if(result.same)counts.decodeSkipped++
    counts.decodePeakMs=Math.max(counts.decodePeakMs,Math.round(result.decodeMs*100)/100)
    const frame=result.frame
    if(result.reuse){
      if(!result.same||frame||accepted?.sequence!==sequence-1)throw Error("pixel-order")
    }else{
      if(!frame)return miss("nonOpaque")
      if(frame.sequence!==sequence||frame.at!==at||frame.format!=="shared-bgrx")throw Error("pixel-order")
    }
    if(performance.now()-at>maxAge)return miss("lateDecode")
    const bytes=result.reuse?accepted.bytes:accessPixels(frame,width,height)()
    if(!bytes)return miss("overwritten")
    if(performance.now()-at>maxAge)return miss("copyExpired")
    signal.throwIfAborted();misses=0;counts.consumed++;counts.raw++
    accepted={bytes,sequence}
    if(result.reuse)counts.copySkipped++;else counts.shared++
    return {bytes,at,raw:true,pulled:true}
  }
  return {observe,close,regulate(){}}
}

// A trusted producer supplies a monotonic sequence and performance.now() from
// this process at acquisition. The consumer never queues frames or replays them.
export function latestFrames(port,signal,counts,fail){
  const life=new AbortController(),live=AbortSignal.any([life.signal,signal,port.signal])
  let slot,seq=-1,stamp=-1,wake,dispose,fault,closed=false,period=0,missedReviews=0,skipReviews=0
  let minimum=0,latency=0,deviation=0,consecutive=0,resumeAfter=0,lateStreak=0
  function regulate(interval,urgent){
    minimum=urgent?0:Math.max(0,Math.min(80,interval*.45))
  }
  const close=()=>{
    if(closed)return;closed=true;slot=null;life.abort();wake?.()
    live.removeEventListener("abort",close);try{dispose?.()}catch{}
  }
  function accept(item,review,maxAge){
    if(item.read){
      const bytes=item.read()
      if(!bytes){counts.overwritten++;counts.dropped++;return null}
      // A stable epoch proves ownership, not freshness after a large copy.
      live.throwIfAborted()
      if(performance.now()-item.at>maxAge){counts.copyExpired++;counts.dropped++;return null}
      item={bytes,at:item.at,raw:true};counts.shared++
    }
    counts.consumed++;if(item.raw)counts.raw++;if(review)counts.reviews++
    return item
  }
  function push(frame){
    if(live.aborted||closed)return false
    try{
      const {sequence,at,format="png",data}=frame,now=performance.now()
      if(!Number.isSafeInteger(sequence)||sequence<0||!Number.isFinite(at)||at<0||at>now||
         format!=="shared-bgrx"&&(!(data instanceof Uint8Array)||data.byteLength>4194304))throw Error("stream-format")
      if(sequence<=seq||at<=stamp){counts.dropped++;return false}
      if(now-at>80){lateStreak++;counts.latePublish++;counts.dropped++;return false}
      lateStreak=0
      if(slot&&!slot.read&&format!=="shared-bgrx"&&minimum&&at-stamp<minimum&&now-slot.at<minimum){counts.coalesced++;return false}
      if(stamp>=0){
        const delta=Math.min(120,at-stamp)
        deviation=period?deviation*.75+Math.abs(delta-period)*.25:0
        period=period?period*.75+delta*.25:delta
      }
      latency=latency?latency*.75+(now-at)*.25:now-at
      const {width,height}=port.clip
      if(format==="shared-bgrx"){
        const read=accessPixels(frame,width,height)
        if(slot)counts.dropped++
        seq=sequence;stamp=at;slot={read,at};wake?.();return true
      }
      if(data.buffer instanceof SharedArrayBuffer)throw Error("shared-descriptor-required")
      const bytes=Buffer.from(data)
      if(format==="bgrx"){
        if(width>1280||height>900||bytes.length!==4*width*height)throw Error("stream-geometry")
      }else if(format==="png"){
        const size=pngInfo(bytes);if(width!==size.width||height!==size.height)throw Error("stream-geometry")
      }else throw Error("stream-format")
      if(slot)counts.dropped++
      seq=sequence;stamp=at;slot={bytes,at,raw:format==="bgrx"};wake?.();return true
    }catch{fault=Error("stream-invalid");close();fail("stream-invalid");return false}
  }
  live.throwIfAborted();live.addEventListener("abort",close,{once:true})
  try{
    dispose=port.subscribe(push,live)
    if(typeof dispose!=="function")throw Error("stream-dispose")
    if(closed)dispose()
  }catch(e){close();throw e}
  // Await only the remaining fraction of an independent acquisition.
  // Count the start time, not the time when a producer posts the image.
  async function review(after,maxAge,spare){
    let budget=0
    if(skipReviews>0)skipReviews--
    else if(period>0&&period<=32&&latency<maxAge){
      // Skip the wait when even the predicted next independent capture
      // would pass the review budget. Still inspect a ready slot first.
      const now=performance.now(),first=stamp+Math.max(1,Math.ceil((after-stamp)/period))*period
      const eta=first+latency-now,cap=Math.min(36,period*1.6,spare)
      if(eta<=cap&&eta>=-period)budget=Math.max(0,Math.min(cap,Math.max(2,eta+period*.35)))
      else counts.reviewFastFallback=(counts.reviewFastFallback??0)+1
    }
    const v=await read(after,budget,true,maxAge)
    if(v){missedReviews=0;return v}
    if(budget>0&&++missedReviews===2){skipReviews=8;missedReviews=0}
    return null
  }
  async function observe(after,cap,urgent){
    let wait=cap
    // Missing publications must not add a full wait to every direct read.
    // Keep probing a ready slot; new arrivals immediately reopen the lane.
    if(performance.now()<resumeAfter&&!slot){wait=0;counts.stallBypass++}
    else if(urgent&&period>0&&latency>0){
      const now=performance.now(),turns=Math.max(1,Math.ceil((after-stamp)/period))
      const eta=stamp+turns*period+latency-now
      const reserve=Math.max(6,period*.65+deviation*2)
      // Do not queue behind a stalled subscription for another full period.
      // Still consume an eligible ready slot, and keep the original age cap.
      wait=Math.min(cap,Math.max(22,Math.ceil(eta+reserve)))
      if(consecutive)wait=Math.min(wait,Math.max(12,Math.ceil(period+deviation)))
      if(wait<cap)counts.shortWaits++
    }
    const start=performance.now(),v=await read(after,wait,false,Math.min(80,cap+15))
    const elapsed=performance.now()-start
    if(v){consecutive=0;resumeAfter=0}
    else {
      consecutive++;counts.longestMisses=Math.max(counts.longestMisses,consecutive)
      if(wait>0&&consecutive>=2)resumeAfter=performance.now()+Math.min(250,Math.max(65,cap*3))
    }
    counts.waitPeakMs=Math.max(counts.waitPeakMs,Math.round(elapsed*100)/100)
    return v
  }
  async function read(after,budget,reviewing=false,maxAge=Math.min(80,budget+15)){
    const deadline=performance.now()+budget
    for(;;){
      if(fault)throw fault
      live.throwIfAborted();const now=performance.now()
      if(slot){
        const next=slot;slot=null
        if(next.at>=after&&now-next.at<=maxAge){
          const ready=accept(next,reviewing,maxAge);if(ready)return ready
        }else counts.dropped++
      }
      if(performance.now()>=deadline){if(reviewing)counts.reviewMisses++;else counts.fallback++;return null}
      await new Promise(resolve=>{
        const timer=setTimeout(()=>wake?.(),Math.max(1,deadline-performance.now()))
        wake=()=>{clearTimeout(timer);wake=null;resolve()}
      })
    }
  }
  return {close,review,read,observe,regulate,stalled:()=>lateStreak>=2&&consecutive>=2&&!slot}
}
// The private source snapshots have fixed dimensions. Compare every strip,
// coalesce adjacent edits and transmit disjoint changes as one payload.
export function changedSpan(oldFrame,frame,width){
  if(!oldFrame||oldFrame.length!==frame.length||frame.length<16384)return null
  const stride=width*4,step=stride*Math.max(1,Math.ceil(8192/stride))
  const ranges=[];let size=0
  for(let start=0;start<frame.length;start+=step){
    const end=Math.min(start+step,frame.length)
    if(frame.compare(oldFrame,start,end,start,end)===0)continue
    size+=end-start
    if(size>frame.length*.75)return null
    const i=ranges.length-2
    if(i>=0&&ranges[i]+ranges[i+1]===start)ranges[i+1]+=end-start
    else ranges.push(start,end-start)
  }
  if(!size)return null
  if(ranges.length===2)return {start:ranges[0],bytes:frame.subarray(ranges[0],ranges[0]+size)}
  const bytes=Buffer.allocUnsafe(size);let offset=0
  for(let i=0;i<ranges.length;i+=2){
    const from=ranges[i],n=ranges[i+1];frame.copy(bytes,offset,from,from+n);offset+=n
  }
  return {ranges,bytes}
}
