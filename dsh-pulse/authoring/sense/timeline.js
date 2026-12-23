import {z} from "zod"
import {AudioTrack} from "./acoustics.js"
import {EchoReducer} from "./echo.js"
import {DuplexClock} from "./duplex.js"
import {candidate} from "./candidate.js"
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
export const request=z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("list")}),
  z.strictObject({action:z.literal("sample"),source:z.string().uuid(),mode:modes.default("window"),
    channels:select,durationMs:z.number().int().min(100).max(3000).default(1200),tags:z.boolean().optional(),native:z.boolean().optional()}),
  z.strictObject({action:z.literal("replay"),input:z.strictObject({cell:z.number().int().min(1).max(16).optional(),voiceHint:z.boolean().optional(),steady:z.boolean().optional(),vad:z.boolean().optional(),enhance:z.boolean().optional(),frames:z.array(tick).min(1).max(128),
    spacingMm:z.number().min(35).max(300).optional()}),channels:select,policy:z.enum(["fixed","duplex","dual2","ct01","loop02","periodic","event","auto","discover"]).default("fixed"),tags:z.boolean().optional()}),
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
  constructor({origin,channels:enabled,spacingMm,policy="fixed",epoch,started,cell}){
    this.enabled=new Set(enabled);this.origin=origin;this.epoch=epoch;this.started=started
    this.track=new AudioTrack({spacingMm:origin==="mic"?spacingMm:null})
    this.cadence=null;this.unavailable=false;this.policy=policy
    if(policy==="event"||policy==="periodic"||policy==="auto"||policy==="discover"){
      try{this.cadence=optionalClock(policy,cell)}catch{this.unavailable=true}
    }
    if(policy==="ct01"||policy==="loop02"){
      try{this.trial=candidate(policy)}catch{this.unavailable=true}
    }
    if(policy==="duplex"||policy==="dual2"){
      try{this.cadence=new DuplexClock(policy==="dual2"?2:1)}catch{this.unavailable=true}
    }
    this.rows=[];this.latest={};this.sequence=0;this.rejected=0;this.closed=false
  }
  put(channel,value,at,received,epoch=this.epoch,workMs=0){
    if(this.closed || epoch!==this.epoch || !this.enabled.has(channel))return false
    const age=received-at,previous=this.latest[channel]
    if(!Number.isFinite(age) || at<this.started-1 || age< -2 || age>250 || (previous && at<=previous.at)){
      this.rejected++;return false
    }
    let change=null
    if(channel==="vision"){
      grid.parse(value)
      change=motion(value,previous,at-previous?.at)
      this.advice=this.cadence?.observe(value,workMs,at,received)??{interval:80,...(this.unavailable?{fallback:true,reason:"weights-unavailable"}:{})}
      if(this.trial){
        const status=this.latest.structure,elapsed=at-status?.at
        const pending=elapsed>=0&&elapsed<=250&&status.value.pending===true
        const interval=this.trial.observe({ms:at,delta:change?.delta??0,pending,workMs})
        this.advice={policy:this.policy,interval,fallback:false}
      }
      this.advice.actualGapMs=previous?round(at-previous.at):null
      value={grid:value,change}
    }
    if(channel==="text")this.cadence?.fragment?.(value,at)
    if(channel==="audio"){
      this.cadence?.hear?.(this.track.smoothed,at,this.origin)
      const {at:unused,...audio}=value
      value={...audio,origin:this.origin,role:"evidence"}
    }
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
    return {reason,...report}
  }
  report(at){
    const result=this.snapshot(at)
    return {...result,sequence:this.sequence,elapsedMs:round(at-this.started),timing:this.rows.slice(-12),
      ...(this.enabled.has("audio")?{audioHistory:{...this.track.summary(this.started),
        current:!result.missing.includes("audio")}}:{})}
  }
  close(){this.closed=true;this.track.close();this.latest={};this.rows=[];this.cadence?.reset();this.trial?.reset()}
}

export async function replay(args,signal,interpret){
  const {frames,spacingMm}=args.input
  if(args.input.cell!==undefined&&args.policy!=="auto")throw Error("cell requires policy:auto")
  const enabled=args.channels??channels.filter(k=>frames.some(f=>f[k==="audio"?"pcm16":k]!==undefined))
  if(args.policy==="discover"&&(!enabled.includes("vision")||!frames.some(f=>f.vision)))
    throw Error("discover needs 16-cell vision frames, with no cell specified")
  if(args.input.steady&&!args.input.vad)throw Error("steady requires input.vad:true in explicit audio replay")
  if(args.input.vad&&!args.input.voiceHint)throw Error("vad requires input.voiceHint:true and tags:true in replay")
  if(args.input.enhance&&!args.input.voiceHint)throw Error("enhance requires input.voiceHint:true and tags:true in replay")
  if(args.input.cell!==undefined&&(!enabled.includes("vision")||!frames.some(f=>f.vision)))
    throw Error("Auto cell timing needs a vision frame: provide 16 normalized luminances and enable vision, or omit cell")
  if(!enabled.length)throw Error("No observations in replay")
  if(args.input.voiceHint&&(!args.tags||!enabled.includes("audio")))throw Error("voiceHint requires tags:true and audio in explicit replay")
  const origin=frames.find(f=>f.pcm16)?.origin??"mix"
  const reference=frames.some(f=>f.reference16!==undefined)
  if(reference && (origin!=="mic"||!enabled.includes("audio")||frames.some(f=>!!f.pcm16!==!!f.reference16||f.stereo)))
    throw Error("A reference requires aligned mono microphone replay on every audio frame")
  const echo=reference?new EchoReducer():null
  const timeline=new Timeline({origin,channels:enabled,spacingMm,policy:args.policy,cell:args.input.cell,epoch:1,started:0})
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
    if(args.tags){
      if(result.missing.includes("audio"))throw Error("Expired replay audio cannot be classified as current")
      if(!timeline.track.count)throw Error("Audio required for local classification")
      result.tags=await interpret(timeline.track,signal,args.input.voiceHint===true,args.input.enhance===true,args.input.vad===true,args.input.steady===true)
    }
    signal.throwIfAborted()
    return {source:"replay",...result}
  } finally {echo?.close();timeline.close()}
}
