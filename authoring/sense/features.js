import {setTimeout as delay} from "node:timers/promises"
import {z} from "zod"
import {bounded} from "./structured.js"
import {modalities,stability} from "./fusion.js"

const kinds=z.array(z.enum(modalities)).min(1).max(3).refine(v=>v.length===new Set(v).size)
const age=z.number().finite().nonnegative()
const mark=z.string().regex(/^[A-Za-z0-9_.:-]{1,64}$/)
const spec=z.strictObject({label:z.string().trim().min(1).max(80),binding:mark,channels:kinds,
  maxReads:z.number().int().min(1).max(5).default(1),leaseMs:z.number().int().min(100).max(60000).default(10000)})
const field=value=>z.strictObject({value,at:age}).optional()
const observation=z.strictObject({binding:mark,sequence:z.number().int().positive().safe(),
  text:field(z.string().trim().min(1).max(500)),
  vision:field(z.strictObject({grid:z.array(z.number().min(0).max(1)).length(16)})),
  audio:field(z.strictObject({db:z.number().min(-120).max(0),active:z.boolean()}))})

// The host owns the grant and timestamps; the tool never accepts a report,
// clock origin, binding, provider callback or prerecorded frame as live input.
export function featureFeed(contract,read,valid){
  const options=spec.parse(contract),opened=performance.now()
  if(typeof read!=="function"||typeof valid!=="function")throw Error("feature-adapter")
  const descriptor={label:options.label,leaseMs:options.leaseMs,fields:"Read-only feature snapshot: text, grid and/or acoustic descriptors",
    maxAgeMs:250,maxGapMs:1750,fusion:{channels:options.channels,representation:"features",maxReads:options.maxReads}}
  function validate(args){
    const selected=args.channels??options.channels
    if(args.action!=="sample"||args.native||args.target||args.tags||args.cues||args.mode==="event"||
       !kinds.safeParse(selected).success||selected.some(k=>!options.channels.includes(k)))throw Error("feature-scope")
  }
  async function collect(args,signal){
    validate(args);signal.throwIfAborted()
    const selected=args.channels??options.channels
    if((args.fusion?.confirmations??1)>options.maxReads)throw Error("feature-budget")
    if(valid()!==true)throw Error("feature-changed")
    const stop=AbortSignal.any([signal,AbortSignal.timeout(args.durationMs)])
    const history=args.fusion?stability(args.fusion):null
    const deadline=performance.now()+args.durationMs
    let previous=0,last,start=0
    for(let i=0;i<(args.fusion?.confirmations??1);i++){
      if(i&&args.fusion?.minSpanMs){
        const due=start+i*args.fusion.minSpanMs/(args.fusion.confirmations-1)
        const remaining=due-performance.now()
        if(remaining>0)await delay(Math.ceil(remaining),undefined,{signal:stop})
      }
      const at=performance.now()
      stop.throwIfAborted();if(at>=deadline)throw Error("feature-timeout")
      const row=observation.safeParse(await bounded(stop,()=>{
        if(valid()!==true)throw Error("feature-changed")
        return read({signal:stop,channels:[...selected]})
      }))
      stop.throwIfAborted()
      if(!row.success||row.data.sequence<=previous||row.data.binding!==options.binding||valid()!==true)throw Error("feature-changed")
      const frame=row.data,now=performance.now(),values={},ages={},missing=[]
      if(now>deadline)throw Error("feature-timeout")
      for(const k of modalities){
        const point=frame[k]
        if(!selected.includes(k)){if(point)throw Error("feature-scope");continue}
        if(!point||point.at<opened||point.at<at||point.at>now||now-point.at>250){missing.push(k);continue}
        values[k]=point.value;ages[k]=now-point.at
      }
      last={source:args.source,clock:"monotonic-ms",sequence:frame.sequence,values,ages,missing,
        status:missing.length?"incomplete":"observed",untrusted:true,authorized:false,dispatched:false}
      previous=frame.sequence
      if(!i)start=now
      if(history)history.observe(last,Object.fromEntries(selected.map(k=>[k,frame[k]?.at])))
    }
    if(history)last.stability=history.summary()
    return last
  }
  collect.valid=()=>valid()===true
  return {descriptor,validate,collect,subscribe(){throw Error("此来源仅限一次采样。")}}
}
