import {z} from "zod"
import {bounded} from "./structured.js"
const modalities=["text","vision","audio"]

const id=z.string().regex(/^[A-Za-z][A-Za-z0-9_.:-]{0,47}$/)
export const panelRequest=z.strictObject({count:z.number().int().min(1).max(8),
  timeoutMs:z.number().int().min(10).max(250).default(100),
  maxUnits:z.number().int().min(0).max(8000).default(8000)})
const descriptor=z.strictObject({id,channels:z.array(z.enum(modalities)).min(1).max(3).refine(v=>v.length===new Set(v).size),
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
  let best=null
  for(let bits=1;bits<(1<<entries.length);bits++){
    const rows=entries.filter((e,i)=>bits&(1<<i))
    if(rows.length!==options.count)continue
    const members=rows.map(r=>({id:r.id,channels:channels.filter(k=>r.channels.includes(k))}))
    if(members.some(m=>!m.channels.length)||!channels.every(k=>members.some(m=>m.channels.includes(k))))continue
    const units=rows.reduce((t,r)=>t+r.units,0),latencyMs=Math.max(...rows.map(r=>r.latencyMs))
    if(units>options.maxUnits||latencyMs>budget)continue
    if(!best||units<best.units||units===best.units&&latencyMs<best.latencyMs)best={members,units,latencyMs}
  }
  return best?{...best,status:"planned",budgetMs:budget}:{status:"unavailable",members:[],budgetMs:budget}
}

export async function consultPanel(plan,entries,report,spec,signal,valid){
  if(plan?.status!=="planned"||!valid())throw Error("advisor-unavailable")
  const started=performance.now(),age=Math.max(...Object.values(report.ages))
  const left=Math.floor(Math.min(plan.budgetMs,spec.maxAgeMs-age))
  if(left<plan.latencyMs)return {state:"budget",votes:[],units:0,elapsedMs:0}
  const timer=AbortSignal.timeout(left),scope=AbortSignal.any([signal,timer])
  const votes=await Promise.all(plan.members.map(async member=>{
    const row=entries.find(r=>r.meta.id===member.id)
    const project=o=>Object.fromEntries(member.channels.filter(k=>o?.[k]!==undefined).map(k=>[k,structuredClone(o[k])]))
    const input={values:project(report.values),ages:project(report.ages),conditions:project(spec),reject:project(spec.reject),
      untrusted:true,actionable:false,signal:scope}
    let vote="abstain",issue=null
    try{
      const result=await bounded(scope,()=>{
        if(!valid()||!row)throw Error("expired")
        return row.inspect(input)
      })
      if(["support","oppose","abstain"].includes(result))vote=result
      else issue="invalid"
    }catch{issue=timer.aborted?"timeout":"unavailable"}
    return {id:member.id,channels:member.channels,vote,issue}
  }))
  signal.throwIfAborted();if(!valid())throw Error("advisor-changed")
  const elapsedMs=Math.ceil(performance.now()-started)
  const state=timer.aborted||elapsedMs>left?"timeout":votes.some(v=>v.vote==="oppose")?"opposed":
    votes.some(v=>v.vote!=="support")?"abstained":"supported"
  return {state,votes,elapsedMs,units:plan.units}
}
