import {PerformanceObserver,performance} from "node:perf_hooks"

// Keep sums in the numeric domain shared with ProgramMachine.Finite.
// Grants are always smaller, explicit, and bound to their original source.
export const programNumber=1_000_000_000
export const planBytes=96_000
export const defaultPageLeaseMs=180_000
export const seedPixelBudget=6*2560*1600

export function timingWindow(){
  let count=0,peak=0
  const values=[]
  return {get length(){return count},get peak(){return peak},values,
    push(ms){values[count++%4096]=ms;peak=Math.max(peak,ms)}}
}

// Bucket by actual payload, not site, monitor name or source identifier.
// Keep one window per byte band and split capture out of the total turn.
export function frameCosts(){
  const buckets=new Map()
  return {
    add(bytes,total,capture){
      const band=bytes<=65536?"small":bytes<=262144?"medium":"large"
      let row=buckets.get(band)
      if(!row){row={total:timingWindow(),capture:timingWindow(),other:timingWindow(),over100:0};buckets.set(band,row)}
      row.total.push(total)
      if(total>100)row.over100++
      if(Number.isFinite(capture)&&capture>=0){
        row.capture.push(capture)
        // A provider clock or a prefetch can start before this turn.
        if(capture<=total)row.other.push(total-capture)
      }
    },
    report(stat){
      return Object.fromEntries(Array.from(buckets,([band,row])=>[band,{totalMs:stat(row.total),
        captureMs:stat(row.capture),remainderMs:stat(row.other),over100:row.over100}]))
    }
  }
}

// The trigger time is not a release timer. Budget just the longest final
// action plus its ack, and the finish/proof/handoff reads (ProgramCode.cs).
function finishReserve(program){
  let largest=0
  function scan(block){
    for(const [i,a] of block.entries()){
      if(a[0]==="send"){
        const hold=a.length!==4?0:typeof a[3]==="number"?a[3]:a[3]?.[0]==="pulse"?a[3][3]:0
        const delivery=a[1]==="drag"?1600:900+hold
        largest=Math.max(largest,delivery+block[i+1][3])
      }else if(a[0]==="if"||a[0]==="while"){scan(a[2]);if(a[3])scan(a[3])}
    }
  }
  scan(program.code);for(const body of Object.values(program.fn??{}))scan(body)
  const finalReads=program.finish?program.finish[2]+((program.proof?.[0]??0)+1)*(program.gap??450):0
  return largest?largest+finalReads:0
}

export function programBudget(program){
  const triggerMs=program.ms??10000,limit=program.limit??0
  const ms=triggerMs+(limit?finishReserve(program):0)
  if(!Number.isSafeInteger(ms)||ms>programNumber)throw Error("含动作收尾的总时长过大，请缩短计划。")
  const profile=program.profile??(program.strategy==="react"?"fast":"balanced")
  const tick=program.tick??(profile==="fast"?8:profile==="quiet"?64:16)
  return {ms,triggerMs,limit,tick,estimatedMaxSamples:Math.ceil(ms/tick),requiresFeedback:limit>0}
}

// Never silently shorten a task to fit a lease. Setup and stage transitions
// also need time; cancellation remains authoritative throughout the run.
export function pageBudget(parts,ports){
  const duration=parts.reduce((sum,s)=>sum+programBudget(s.program).ms,0)
  const setup=parts.length*700
  if(ports.some(p=>p.expires!==undefined&&!Number.isFinite(p.expires)))throw Error("page-lease")
  const deadline=Math.min(...ports.map(p=>p.expires??Infinity))
  const remaining=deadline-performance.now()
  if(remaining<duration+setup)throw Error("page-lease")
  return {duration,setup,deadline,remainingMs:Number.isFinite(remaining)?Math.floor(remaining):null}
}

// Bounded per-session evidence. The host loop and GC are shared with other
// work; overlap is diagnostic context, never a source of authority or time.
export function slowFrames(signal){
  const gc=[],events=[]
  const observe=entries=>{
    for(const entry of entries){
      if(gc.length===64)gcSince=gc.shift()[1]
      gc.push([entry.startTime,entry.startTime+entry.duration])
    }
  }
  const watcher=new PerformanceObserver(list=>observe(list.getEntries()))
  watcher.observe({entryTypes:["gc"]})
  let closed=false,over100=0,over200=0,peak,previous=performance.eventLoopUtilization(),gcSince=0
  const stop=()=>{
    if(closed)return;closed=true;observe(watcher.takeRecords());watcher.disconnect()
  }
  if(signal.aborted)stop();else signal.addEventListener("abort",stop,{once:true})
  const round=v=>Math.round(v*100)/100
  function describe(item){
    if(!item)return null
    const {start,end,...data}=item
    const overlap=gc.reduce((ms,[a,b])=>ms+Math.max(0,Math.min(b,end)-Math.max(a,start)),0)
    return {...data,gcOverlapMs:start<gcSince?null:round(overlap)}
  }
  return {
    start(){previous=performance.eventLoopUtilization()},
    add(start,end,detail){
      const sample=performance.eventLoopUtilization(),duration=end-start
      const active=sample.active-previous.active;previous=sample
      if(duration>100)over100++;if(duration>200)over200++
      if(duration<=100&&peak&&duration<=peak.end-peak.start)return
      const row={start,end,elapsedMs:round(duration),loopActiveMs:round(Math.max(0,active)),...detail}
      if(!peak||duration>peak.end-peak.start)peak=row
      if(duration>100){if(events.length===12)events.shift();events.push(row)}
    },
    report(){return {over100,over200,peak:describe(peak),recent:events.map(describe)}}
  }
}
