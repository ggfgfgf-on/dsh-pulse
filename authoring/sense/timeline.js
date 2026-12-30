import {z} from "zod"
import {fusionRequests} from "./fusion.js"
import {environmentRequests} from "./environment.js"
import {proposeRequest,livePlanRequest,forecastRequest,selector} from "../field.js"
import {restrictClip} from "./front-evidence.js"
import {Moments} from "./moments.js"
import {AudioTrack} from "./acoustics.js"
import {EchoReducer} from "./echo.js"
import {optionalClock} from "./advisors.js"

const channels=["text","vision","structure","audio"]
const ms=z.number().finite().min(0).max(3000)
const grid=z.array(z.number().min(0).max(1)).length(16)
const tick=z.strictObject({atMs:ms,receivedMs:ms.optional(),text:z.string().max(500).optional(),
  workMs:z.number().min(0).max(250).optional(),
  vision:grid.optional(),structure:z.strictObject({stage:z.string().max(80),pending:z.boolean().optional(),count:z.number().int().nonnegative().optional()}).optional(),
  reference16:z.string().min(4).max(128000).optional(),
  pcm16:z.string().min(4).max(128000).optional(),stereo:z.boolean().optional(),origin:z.enum(["app","mix","mic"]).optional()})
const select=z.array(z.enum(channels)).min(1).max(4).optional()
const modes=z.enum(["once","event","window"])
const cueTone=z.strictObject({hz:z.number().int().min(125).max(7500),minMs:z.number().int().min(45).max(3000),
  maxMs:z.number().int().min(45).max(3000)}).refine(v=>v.minMs<=v.maxMs)
const cues=z.array(z.strictObject({label:z.string().trim().min(1).max(40).regex(/^[^\p{Cc}\p{Cf}]+$/u),
  tones:z.array(cueTone).min(1).max(6),gapMs:z.number().int().min(35).max(1200).default(450)})).min(1).max(8)
const event=z.strictObject({source:z.string().min(1).max(64),stampMs:z.number().finite().nonnegative().max(1e13),
  uncertaintyMs:z.number().finite().min(0).max(1000).default(0)})
export const request=z.discriminatedUnion("action",[
  ...fusionRequests,
  ...environmentRequests,
  proposeRequest,livePlanRequest,forecastRequest,
  z.strictObject({action:z.literal("align"),input:z.strictObject({events:z.array(event).min(2).max(16)})}),
  z.strictObject({action:z.literal("list")}),
  z.strictObject({action:z.literal("sample"),cues:cues.optional(),target:selector.optional(),source:z.string().uuid(),mode:modes.default("window"),
    channels:select,durationMs:z.number().int().min(100).max(3000).default(1200),tags:z.boolean().optional(),native:z.boolean().optional()}),
  z.strictObject({action:z.literal("replay"),input:z.strictObject({cell:z.number().int().min(1).max(16).optional(),frames:z.array(tick).min(1).max(128),
    frontDegrees:z.number().int().min(10).max(45).optional(),spacingMm:z.number().min(35).max(300).optional()}),channels:select,policy:z.enum(["fixed","auto","discover","predict"]).default("fixed"),tags:z.boolean().optional()}),
  z.strictObject({action:z.literal("speak"),text:z.string().trim().min(1).max(300)})
])

const round=n=>Math.round(n*100)/100
const mean=x=>x.reduce((a,b)=>a+b,0)/x.length
// A change centroid and short extrapolation, not an object identity or an action target.
function motion(now,old,dt){
  if(!old || !(dt>0 && dt<=500))return null
  const d=now.map((n,i)=>Math.abs(n-old.grid[i])),delta=mean(d)
  if(delta<.004)return {delta:round(delta),center:null}
  const center=[i=>i%4,i=>i>>2].map(f=>round(mean(d.map((x,i)=>x*(f(i)+.5)))/(delta*4)))
  const predicted=old.center?center.map((c,i)=>round(c+80*(c-old.center[i])/dt)):null
  return {delta:round(delta),center,forecast80ms:predicted?.every(x=>x>=0&&x<=1)?predicted:null}
}

export class Timeline {
  constructor({origin,channels:enabled,spacingMm,frontDegrees,policy="fixed",epoch,started,cell}){
    this.enabled=new Set(enabled);this.origin=origin;this.epoch=epoch;this.started=started
    this.moments=new Moments(started)
    this.track=new AudioTrack({spacingMm:origin==="mic"?spacingMm:null,frontDegrees})
    this.cadence=null;this.unavailable=false;this.policy=policy
    if(policy==="auto"||policy==="discover"||policy==="predict"){
      try{this.cadence=optionalClock(policy,cell)}catch{this.unavailable=true}
    }
    this.rows=[];this.latest={};this.sequence=0;this.rejected=0;this.closed=false
  }
  put(channel,value,at,received,epoch=this.epoch,workMs=0){
    if(this.closed || epoch!==this.epoch || !this.enabled.has(channel))return false
    const age=received-at,previous=this.latest[channel]
    if(!Number.isFinite(age) || at<this.started-1 || age< -2 || age>250 || (previous && at<=previous.at)){
      if(channel==="vision"&&this.policy==="predict"){
        this.cadence?.reset();this.advice={interval:80,route:"fixed",fallback:true,reason:"timing"}
      }
      this.rejected++;return false
    }
    let change=null
    if(channel==="vision"){
      grid.parse(value)
      change=motion(value,previous,at-previous?.at)
      this.advice=this.cadence?.observe(value,workMs,at,received)??{interval:80,...(this.unavailable?{fallback:true,reason:"weights-unavailable"}:{})}
      this.advice.actualGapMs=previous?round(at-previous.at):null
      value={grid:value,change}
    }
    if(channel==="text")this.cadence?.fragment?.(value,at)
    if(channel==="audio"){
      this.cadence?.hear?.(this.track.smoothed,at,this.origin)
      const {at:unused,...audio}=value
      value={...audio,origin:this.origin,role:"evidence"}
    }
    this.moments.put(channel,value,at,received,previous)
    this.latest[channel]={at,grid:value?.grid,center:change?.center,value}
    const seq=++this.sequence
    this.rows.push({channel,seq,atMs:round(at-this.started),receivedMs:round(received-this.started),delayMs:round(age),
      processedMs:round((this.clock?.()??received)-this.started)})
    if(this.rows.length>256)this.rows.shift()
    return true
  }
  snapshot(at){
    const values={},missing=[],ages={}
    for(const kind of this.enabled){
      const row=this.latest[kind],age=at-row?.at
      if(!row || age< -2 || age>250){missing.push(kind);continue}
      values[kind]=row.value;ages[kind]=round(age)
    }
    const pairs=[],ambiguous=[]
    if(values.audio){
      for(const channel of ["vision","structure","text"]){
        if(values[channel]===undefined)continue
        const current=this.latest[channel].at
        const candidates=this.track.events.filter(e=>e.start<=at && Math.abs(current-e.start)<=200)
        if(candidates.length>1){ambiguous.push({channel,candidates:candidates.length});continue}
        if(!candidates.length)continue
        const delta=current-candidates[0].start
        pairs.push({channel,afterSoundMs:round(delta),verified:false,
          scope:this.origin==="app"?"same-process-tree":"time-only",order:Math.abs(delta)<16?"uncertain":delta>0?"after":"before"})
      }
    }
    return {values,ages,missing,pairs,ambiguous,...(values.vision?{sampling:this.advice}:{}),
      status:missing.length?"incomplete":"observed",rejected:this.rejected}
  }
  // Clip interpretation can finish after the observation has expired. Recompute
  // all time-sensitive fields at publication without discarding clip evidence.
  publish(report,at){
    const snap=this.snapshot(at)
    if(report.interpretationScope==="clip"){
      report.clip={values:report.values,ages:report.ages,pairs:report.pairs,ambiguous:report.ambiguous,missing:report.missing,status:report.status}
    }
    if(!snap.values.vision)delete report.sampling
    const original=report.status
    Object.assign(report,snap)
    if(report.audioHistory)report.audioHistory.current=!snap.missing.includes("audio")
    if(!snap.missing.length && ["no-event","unpaired-event","incomplete"].includes(original))report.status=original
    report.publishedMs=round(at-this.started)
    return report
  }
  endWindow(mode,reason,from,to,at){
    let tailEvent=false
    if(reason==="limit" && this.enabled.has("audio")){
      this.track.flush(block=>{
        const accepted=this.put("audio",block,block.at,at)
        tailEvent=accepted && block.active && block.peakHz!==null
      })
    }
    const report=this.report(at)
    if(report.audioHistory)report.audioHistory.coverage=this.track.coverage(from,to)
    if(reason!=="limit" && report.missing.length)throw Error("Trigger evidence expired")
    if(reason==="limit" && report.audioHistory && !report.audioHistory.coverage.complete)report.status="incomplete"
    if(mode==="event" && reason==="limit" && report.status==="observed"){
      if(tailEvent)reason="event"
      else report.status=report.audioHistory?.eventCount?"unpaired-event":"no-event"
    }
    if(report.audioHistory)report.events=this.moments.report(this.origin,this.rejected===0&&report.status!=="incomplete"&&
      report.audioHistory.coverage.complete&&report.audioHistory.quality.signal==="usable")
    return {reason,...report}
  }
  report(at){
    const result=this.snapshot(at)
    const audio=this.enabled.has("audio")?this.track.summary(this.started):null
    return {...result,sequence:this.sequence,elapsedMs:round(at-this.started),timing:this.rows.slice(-12),
      ...(audio?{audioHistory:{...audio,current:!result.missing.includes("audio")},
        events:this.moments.report(this.origin,this.rejected===0&&!result.missing.length&&audio.quality.signal==="usable")}:{})}
  }
  close(){this.closed=true;this.moments.clear();this.track.close();this.latest={};this.rows=[];this.cadence?.reset()}
}

export async function replay(args,signal){
  const {frames,spacingMm,frontDegrees}=args.input
  if(args.tags||args.input.voiceHint||args.input.enhance||args.input.vad||args.input.steady)throw Error("voiceHint and local classifier models are not included in this build")
  if(args.input.cell!==undefined&&args.policy!=="auto")throw Error("cell requires policy:auto")
  const enabled=args.channels??channels.filter(k=>frames.some(f=>f[k==="audio"?"pcm16":k]!==undefined))
  if(args.policy==="predict"&&(!enabled.includes("vision")||!frames.some(f=>f.vision)))
    throw Error("predict requires 16-cell vision observations")
  if(args.policy==="discover"&&(!enabled.includes("vision")||!frames.some(f=>f.vision)))
    throw Error("discover needs 16-cell vision frames, with no cell specified")
  if(args.input.cell!==undefined&&(!enabled.includes("vision")||!frames.some(f=>f.vision)))
    throw Error("Auto cell timing needs a vision frame: provide 16 normalized luminances and enable vision, or omit cell")
  if(!enabled.length)throw Error("No observations in replay")
  const origin=frames.find(f=>f.pcm16)?.origin??"mix"
  if(frontDegrees!==undefined&&(!enabled.includes("audio")||origin!=="mic"||!spacingMm||!frames.some(f=>f.pcm16)||frames.some(f=>f.pcm16&&!f.stereo)))
    throw Error("frontDegrees requires calibrated stereo mic replay")
  const reference=frames.some(f=>f.reference16!==undefined)
  if(reference && (origin!=="mic"||!enabled.includes("audio")||frames.some(f=>!!f.pcm16!==!!f.reference16||f.stereo)))
    throw Error("A reference requires aligned mono microphone replay on every audio frame")
  const echo=reference?new EchoReducer():null
  const timeline=new Timeline({origin,channels:enabled,spacingMm,frontDegrees,policy:args.policy,cell:args.input.cell,epoch:1,started:0})
  let last=-1,end=0,audioEnd=0,latency=0
  const sequence=[]
  let stereo
  const audio=block=>{sequence.push({kind:"audio",value:block,at:block.at,
    receive:block.at+latency,smooth:timeline.track.smoothed})}
  try {
    for(const f of frames){
      signal.throwIfAborted()
      if(f.atMs<last)throw Error("Replay clock moved backwards")
      last=f.atMs;const receive=f.receivedMs??last
      if(receive<last)throw Error("Invalid replay timing")
      for(const kind of ["text","structure","vision"]){
        if(f[kind]!==undefined && enabled.includes(kind))sequence.push({kind,value:f[kind],at:last,receive,workMs:f.workMs??0})
      }
      end=Math.max(end,receive)
      if(f.pcm16 && enabled.includes("audio")){
        const b=Buffer.from(f.pcm16,"base64"),stride=f.stereo?4:2
        if(b.toString("base64")!==f.pcm16 || b.length%stride || b.length<stride)throw Error("Expected 16 kHz PCM16 LE base64")
        if((f.origin??origin)!==origin || last<audioEnd || (timeline.track.count && last-audioEnd>1))throw Error("Replay audio source or continuity changed")
        if(stereo!==undefined && stereo!==!!f.stereo)throw Error("Channel layout changed")
        stereo=!!f.stereo
        audioEnd=last+b.length/stride/16
        if(audioEnd>3000)throw Error("Replay exceeds 3 seconds")
        latency=receive-last
        if(latency>250)throw Error("Stale replay audio")
        const ref=echo?Buffer.from(f.reference16,"base64"):null
        try{
          if(ref && (ref.length!==b.length || ref.toString("base64")!==f.reference16))throw Error("Mismatched PCM reference")
          for(let i=0;i<b.length;i+=stride){
            const raw=b.readInt16LE(i)/32768
            const left=echo?echo.step(raw,ref.readInt16LE(i)/32768):raw
            const right=f.stereo?b.readInt16LE(i+2)/32768:left
            timeline.track.input(left,right,last+(i/stride+1)/16,audio)
          }
        }finally{ref?.fill(0);b.fill(0)}
        end=Math.max(end,audioEnd+latency)
      }
    }
    timeline.track.flush(audio)
    // A long PCM clip and visual samples may overlap. Process by arrival, never
    // giving the schedule a future audio bin or an undelivered text fragment.
    for(const row of sequence.sort((a,b)=>a.receive-b.receive)){
      if(row.smooth)timeline.track.smoothed=row.smooth
      timeline.put(row.kind,row.value,row.at,row.receive,1,row.workMs??0)
    }
    const result=timeline.report(end)
    if(echo)result.echo=echo.summary()
    restrictClip(result)
    signal.throwIfAborted()
    return {source:"replay",...result}
  } finally {echo?.close();timeline.close()}
}
