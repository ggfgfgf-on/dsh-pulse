import {z} from "zod"
import {bounded} from "./structured.js"
const modalities=["text","vision","audio"]

const id=z.string().regex(/^[A-Za-z][A-Za-z0-9_.:-]{0,47}$/)
export const panelRequest=z.strictObject({count:z.number().int().min(1).max(8),
  minPerChannel:z.number().int().min(1).max(8).default(1),
  minGroups:z.number().int().min(1).max(8).optional(),
  timeoutMs:z.number().int().min(10).max(250).default(100),
  maxUnits:z.number().int().min(0).max(8000).default(8000)})
const descriptor=z.strictObject({id,group:id.optional(),channels:z.array(z.enum(modalities)).min(1).max(3).refine(v=>v.length===new Set(v).size),
  latencyMs:z.number().int().min(1).max(250),units:z.number().int().min(0).max(1000)})
export function bindAdvisors(entries=[]){
  if(!Array.isArray(entries)||entries.length>8)throw Error("advisor-count")
  const seen=new Set()
  return entries.map(({inspect,...fields})=>{
    const meta=descriptor.parse(fields)
    if(typeof inspect!=="function"||seen.has(meta.id))throw Error("advisor-binding")
    seen.add(meta.id);return {meta,inspect}
  })
}

// Bounded exact subset search (at most 255 subsets). Require a distinct
// identity and coverage of every selected channel, including vetoes.
export function matchPanel(spec,options,entries=[]){
  if(!options)return null
  const channels=modalities.filter(k=>spec[k]||spec.reject?.[k]),budget=Math.min(options.timeoutMs,spec.maxAgeMs)
  if(entries.length>8)throw Error("advisor-count")
  const minimum=options.minPerChannel??1
  const supply=Object.fromEntries(channels.map(k=>[k,entries.filter(r=>r.channels.includes(k)).length]))
  const short=channels.filter(k=>supply[k]<minimum||options.count<minimum)
  // Unlabelled providers cannot meet an explicit diversity requirement.
  const byGroup=rows=>Object.fromEntries(channels.map(k=>[k,
    new Set(rows.filter(r=>r.group&&r.channels.includes(k)).map(r=>r.group)).size]))
  const groups=byGroup(entries)
  const shortGroups=options.minGroups?channels.filter(k=>groups[k]<options.minGroups||options.count<options.minGroups):[]
  let best=null
  for(let bits=1;bits<(1<<entries.length);bits++){
    const rows=entries.filter((e,i)=>bits&(1<<i))
    if(rows.length!==options.count)continue
    const members=rows.map(r=>({id:r.id,channels:channels.filter(k=>r.channels.includes(k))}))
    const coverage=Object.fromEntries(channels.map(k=>[k,members.filter(m=>m.channels.includes(k)).length]))
    if(members.some(m=>!m.channels.length)||channels.some(k=>coverage[k]<minimum))continue
    const diversity=byGroup(rows)
    if(options.minGroups&&channels.some(k=>diversity[k]<options.minGroups))continue
    const units=rows.reduce((t,r)=>t+r.units,0),latencyMs=Math.max(...rows.map(r=>r.latencyMs))
    if(units>options.maxUnits||latencyMs>budget)continue
    if(!best||units<best.units||units===best.units&&latencyMs<best.latencyMs)best={members,units,latencyMs,coverage,groups:diversity}
  }
  return best?{...best,status:"planned",minimum,budgetMs:budget}:
    {status:"unavailable",members:[],minimum,short,shortGroups,budgetMs:budget,
      reason:short.length?"channel-coverage":shortGroups.length?"group-coverage":entries.length<options.count?"member-count":"combined-constraints"}
}

export async function consultPanel(plan,entries,report,spec,signal,valid){
  if(plan?.status!=="planned"||!valid())throw Error("advisor-unavailable")
  const started=performance.now(),age=Math.max(...Object.values(report.ages))
  const left=Math.floor(Math.min(plan.budgetMs,spec.maxAgeMs-age))
  if(left<plan.latencyMs)return {state:"budget",votes:[],units:0,elapsedMs:0}
  const timer=AbortSignal.timeout(left),scope=AbortSignal.any([signal,timer])
  const votes=await Promise.all(plan.members.map(async member=>{
    const began=performance.now()
    const row=entries.find(r=>r.meta.id===member.id)
    const project=o=>Object.fromEntries(member.channels.filter(k=>o?.[k]!==undefined).map(k=>[k,structuredClone(o[k])]))
    const input={values:project(report.values),ages:project(report.ages),conditions:project(spec),reject:project(spec.reject),
      untrusted:true,actionable:false,signal:scope}
    let vote="abstain",issue=null
    try{
      const result=await bounded(scope,()=>{
        if(!valid()||!row||member.channels.some(k=>!row.meta.channels.includes(k)))throw Error("expired")
        if(performance.now()-started+row.meta.latencyMs>left)throw Error("budget")
        return row.inspect(input)
      })
      if(["support","oppose","abstain"].includes(result))vote=result
      else issue="invalid"
    }catch(e){issue=timer.aborted?"timeout":e?.message==="budget"?"budget":"unavailable"}
    return {id:member.id,channels:member.channels,vote,issue,elapsedMs:Math.ceil(performance.now()-began)}
  }))
  signal.throwIfAborted();if(!valid())throw Error("advisor-changed")
  const elapsedMs=Math.ceil(performance.now()-started)
  const state=timer.aborted||elapsedMs>left?"timeout":votes.some(v=>v.vote==="oppose")?"opposed":
    votes.some(v=>v.vote!=="support")?"abstained":"supported"
  const channels=Object.keys(plan.coverage).map(channel=>{
    const rows=votes.filter(v=>v.channels.includes(channel))
    const support=rows.filter(v=>v.vote==="support").length
    const opposed=rows.filter(v=>v.vote==="oppose").length
    return {channel,total:rows.length,support,opposed,unconfirmed:rows.length-support-opposed}
  })
  return {state,votes,channels,elapsedMs,units:plan.units,remainingMs:Math.max(0,left-elapsedMs)}
}
