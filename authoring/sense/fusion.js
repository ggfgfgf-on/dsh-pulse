import {z} from "zod"
import {panelRequest,matchPanel} from "./ensemble.js"

export const modalities=Object.freeze(["text","vision","audio"])
const text=z.strictObject({contains:z.string().trim().min(1).max(80),caseSensitive:z.boolean().default(true)})
const threshold=z.number().min(0).max(1)
const vision=z.strictObject({cell:z.number().int().min(1).max(16),atLeast:threshold})
const audio=z.strictObject({minDb:z.number().min(-100).max(0),active:z.boolean().default(true)})
const conditions=z.strictObject({text:text.optional(),vision:vision.optional(),audio:audio.optional()})
export const fusionSpec=conditions.extend({
  minSpanMs:z.number().int().min(0).max(2000).default(0),
  reject:conditions.optional(),panel:panelRequest.optional(),confirmations:z.number().int().min(1).max(5).default(1),
  maxAgeMs:z.number().int().min(10).max(250).default(250),maxSkewMs:z.number().int().min(0).max(250).default(120)
}).refine(p=>modalities.some(k=>p[k]),"at least one observation required")
  .refine(p=>!p.reject||modalities.some(k=>p.reject[k]),"empty rejection rule")
  .refine(p=>!p.minSpanMs||p.confirmations>1,"a span requires at least two independent observations")
export const requested=spec=>modalities.filter(k=>spec[k]||spec.reject?.[k])
export const noEffect=Object.freeze({authorized:false,dispatched:false,actionable:false,businessConfirmed:false})
const kind={text:"visible-text",vision:"luminance-grid",audio:"acoustic-features"}
export function planFusion(spec,available=[],advisors=[],maxReads=5,representation){
  const channels=requested(spec),missing=channels.filter(k=>!available.includes(k))
  const panel=matchPanel(spec,spec.panel,advisors)
  const requiredReads=Math.max(spec.confirmations,1+Math.ceil(spec.minSpanMs/spec.maxAgeMs))
  const shortSpan=representation==="features"&&requiredReads>spec.confirmations
  return {...noEffect,mode:"plan",panel,channels,representations:channels.map(k=>kind[k]),missing,
    required:modalities.filter(k=>spec[k]),rejectOn:modalities.filter(k=>spec.reject?.[k]),
    minimumIndependentReads:requiredReads,
    coverage:available.length?missing.length||maxReads<spec.confirmations||shortSpan?"unavailable":"supported":"unbound",
    confirmations:spec.confirmations,minSpanMs:spec.minSpanMs,maxAgeMs:spec.maxAgeMs,maxSkewMs:spec.maxSkewMs,observed:false,
    next:missing.length?"choose-source":shortSpan?"check-span-budget":maxReads<spec.confirmations?"check-read-budget":panel?.status==="unavailable"?"check-advisors":"fuse"}
}
export const fusionRequests=[
  z.strictObject({action:z.literal("fusionStatus"),clear:z.literal(true).optional()}),
  z.strictObject({action:z.literal("planFusion"),input:fusionSpec,source:z.string().uuid().optional()}),
  z.strictObject({action:z.literal("fuse"),input:fusionSpec,source:z.string().uuid(),
    durationMs:z.number().int().min(100).max(3000).default(600)})
]

// Unknown never becomes a negative match. The age of the oldest participating
// observation, not the arrival time of the answer, bounds the decision.
function condition(channel,spec,value){
  if(channel==="text"){
    if(typeof value!=="string"||!value.trim())return null
    const norm=s=>spec.caseSensitive?s.normalize("NFC"):s.normalize("NFC").toLowerCase()
    return norm(value).includes(norm(spec.contains))
  }
  if(channel==="vision"){
    const grid=value?.grid
    if(!Array.isArray(grid)||grid.length!==16||!grid.every(n=>Number.isFinite(n)&&n>=0&&n<=1))return null
    return grid[spec.cell-1]>=spec.atLeast
  }
  if(!Number.isFinite(value?.db)||typeof value.active!=="boolean")return null
  return value.db>=spec.minDb&&(!spec.active||value.active)
}

export function assess(spec,report,elapsed=0){
  const channels=requested(spec),facts={},ages={},missing=[],expired=[],ambiguous=[],rejectedBy=[]
  for(const k of channels){
    const age=report.ages?.[k],value=report.values?.[k]
    const hit=condition(k,spec[k]??spec.reject[k],value)
    if(report.missing?.includes(k)||hit===null||!Number.isFinite(age)||!Number.isFinite(elapsed)||elapsed<0||age< -2){missing.push(k);continue}
    const realAge=Math.ceil(Math.max(0,age)+Math.max(0,elapsed))
    ages[k]=realAge
    if(realAge>spec.maxAgeMs){expired.push(k);continue}
    if(k==="audio"&&(report.interpretationWithheld||report.audioHistory?.quality&&report.audioHistory.quality.signal!=="usable"||
      report.audioHistory?.coverage?.complete===false))ambiguous.push(k)
    if(!ambiguous.includes(k)&&report.ambiguous?.some(p=>p.channel===k))ambiguous.push(k)
    if(spec.reject?.[k]&&condition(k,spec.reject[k],value))rejectedBy.push(k)
    if(spec[k])facts[k]=hit
  }
  const times=channels.map(k=>report.ages?.[k])
  const skewMs=times.every(Number.isFinite)?Math.ceil(Math.max(...times)-Math.min(...times)):null
  const all=Object.values(facts).every(Boolean)&&modalities.every(k=>!spec[k]||Object.hasOwn(facts,k))
  const state=rejectedBy.length?all?"conflict":"rejected":missing.length?"missing":expired.length?"expired":report.status!=="observed"?"incomplete":
    ambiguous.length?"ambiguous":skewMs>spec.maxSkewMs?"misaligned":all?"match":"no-match"
  return {...noEffect,state,channels,facts,ages,missing,expired,ambiguous,rejectedBy,skewMs,
    next:state==="match"?"inspect-result":rejectedBy.length?"inspect-conflict":"fresh-observation",
    matched:state==="match"?true:state==="no-match"?false:null,causal:false,untrusted:true}
}

// Evidence stays inside this grant. A new tick of one fast channel cannot
// confirm a prior observation of a slower channel. Vetoes latch for the grant.
export function stability(spec){
  const channels=requested(spec),vetoes=new Set()
  const blocked=Object.fromEntries(channels.map(k=>[k,0]))
  // A gap or a mismatch resets the streak, not the clocks of the grant.
  const high=Object.fromEntries(channels.map(k=>[k,-Infinity]))
  let lastReset=null,regressions=0,fence=null
  let prior=null,first=null,streak=0,independent=0,resets=0,duplicates=0,lateChannels=[]
  function observe(report,stamps){
    const r=assess(spec,report)
    for(const k of r.rejectedBy)vetoes.add(k)
    let regressed=false
    for(const k of channels){
      const t=stamps[k];if(!Number.isFinite(t))continue
      if(t<high[k]){regressed=true;blocked[k]++}
      else high[k]=t
    }
    if(regressed){
      if(streak)resets++
      regressions++;streak=0;prior=null;fence={...high};lastReset="clock-regressed";return
    }
    if(r.state!=="match"||channels.some(k=>!Number.isFinite(stamps[k]))){
      if(streak){resets++;lastReset=r.state==="match"?"missing-stamp":r.state}
      if(prior||fence||r.state==="no-match")fence={...high}
      streak=0;prior=null;return
    }
    // Compare with the last accepted pair (or invalidation boundary), not
    // with the last callback. Audio and video may arrive on alternating ticks.
    const baseline=prior??fence
    if(baseline){
      const held=channels.filter(k=>stamps[k]<=baseline[k])
      if(held.length){
        duplicates++;for(const k of held)blocked[k]++
        return
      }
    }
    // A fast channel cannot mask a long gap on another required source.
    if(streak){
      const late=channels.filter(k=>stamps[k]-prior[k]>spec.maxAgeMs)
      if(late.length){streak=0;resets++;lateChannels=late;lastReset="source-gap"}
    }
    if(!streak)first={...stamps}
    prior={...stamps};fence=null;streak++;independent++
  }
  function summary(){
    // Use the least advanced channel, never total elapsed wall time.
    const spanMs=streak?Math.floor(Math.min(...channels.map(k=>prior[k]-first[k]))):0
    return {required:spec.confirmations,streak,independent,resets,duplicates,regressions,heldBy:{...blocked},lastReset,lateChannels,spanMs,minSpanMs:spec.minSpanMs??0,vetoes:[...vetoes]}
  }
  return {observe,summary}
}

// Only verdicts, not captured content, labels, model prompts or source handles.
export class EvidenceJournal {
  #entries=new WeakMap()
  forget(agent){this.#entries.delete(agent)}
  read(agent,workspace){
    const row=this.#entries.get(agent),now=performance.now()
    if(row&&(row.workspace!==workspace||now-row.at>30000))this.forget(agent)
    const current=this.#entries.get(agent)
    return {...noEffect,historical:true,history:(current?.events??[]).filter(e=>now-e.at<=30000)
      .map(({at,...facts})=>({...facts,ageMs:Math.ceil(now-at)}))}
  }
  add(agent,workspace,result){
    const at=performance.now(),old=this.#entries.get(agent)
    const events=old?.workspace===workspace?old.events.filter(e=>at-e.at<=30000).slice(-7):[]
    events.push({at,state:result.state,origin:result.origin,channels:[...result.channels],
      misses:result.missing.length,expired:result.expired.length,skewMs:result.skewMs,
      independent:result.stability?.independent??0,lastReset:result.stability?.lastReset??null,
      spanMs:result.stability?.spanMs??null,review:result.review?.state??null,next:result.next})
    this.#entries.set(agent,{workspace,at,events})
  }
}
