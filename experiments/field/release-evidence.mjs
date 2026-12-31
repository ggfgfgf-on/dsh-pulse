// Read already-recorded evidence only. No sampling, launching, input or profile mutation.
import {readFile,lstat} from "node:fs/promises"
import {createHash} from "node:crypto"
import {fileURLToPath} from "node:url"
import {resolve,join} from "node:path"
import assert from "node:assert/strict"

const root=fileURLToPath(new URL("../../",import.meta.url))
const hash=b=>createHash("sha256").update(b).digest("hex")
const manifest=await readFile(join(root,"package.json"))
const {version}=JSON.parse(manifest)
const flags=process.argv.slice(2)
const result={version,scope:"recorded-only",authorized:false,releaseApproved:false,missing:[],notAssessed:[],runs:{}}
const optional=["worker","host"]
const hours=[8,24,72]
const id=/^[a-zA-Z0-9_-]{1,48}$/
async function input(path,optional=false){
  let st
  try{st=await lstat(path)}catch(e){if(optional&&e.code==="ENOENT")return null;throw e}
  assert(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<16*1024*1024,"invalid evidence file")
  return readFile(path,"utf8")
}
const json=async(dir,name)=>{const s=await input(join(dir,name+".json"),true);return s?JSON.parse(s):null}
function finite(n){return typeof n==="number"&&Number.isFinite(n)&&n>=0}
function compatible(row){
  return row&&[row.frames,row.periods,row.adopted,row.timeouts,row.suspend,row.restarts,row.errors].every(n=>Number.isSafeInteger(n)&&n>=0)&&
    [row.peakWorkerMiB,row.peakNodeMiB,row.p95Ms,row.worstGapMs,row.elapsedMs,row.wallMs].every(finite)&&row.frames===row.periods&&
    row.adopted>0&&row.adopted<=row.frames&&row.errors===0&&row.restarts===0&&row.timeouts===0&&row.suspend===0&&
    row.worstGapMs<=5000&&row.peakWorkerMiB>0&&row.peakWorkerMiB<=1536
}
async function soak(dir,kind){
  const start=await json(dir,"start"),end=await json(dir,"end"),host=kind==="host"
  assert(start&&start.version===version&&start.pins?.["package.json"]===hash(manifest)&&start.mode==="72"&&start.device==="cpu"&&
    start.tickMs===80&&!start.injected&&Number.isFinite(Date.parse(start.startUtc)),"wrong version, mode or input")
  assert(host?start.input==="generated 4x4 grid; isolated Cordis; no native window or user profile":start.input==="synthetic grid","wrong run kind")
  const required=["package.json","authoring/runtime/clock.js","authoring/runtime/process.js","authoring/runtime/worker.py","authoring/runtime/automatic.py",
    ...(host?["index.js","experiments/live-models/dsh-host.mjs","experiments/field/host-soak.mjs"]:[".pulse-models/Pulse-models-v1.zip"])]
  for(const name of required)assert.equal(hash(await readFile(join(root,name))),start.pins[name],"different source or model")
  if(host)assert.equal(hash(await readFile(join(root,".pulse-models/Pulse-models-v1.zip"))),start.model,"different model")
  const raw=await input(join(dir,"samples.ndjson"))
  const samples=raw.trim().split(/\r?\n/).map(s=>JSON.parse(s))
  if(!host){
    const last=samples.pop()
    assert(last?.closed===true&&last.frames===end?.frames&&last.stopMs===end?.stopMs,"inconsistent worker shutdown")
  }
  assert(samples.length>1,"missing samples")
  let previous={elapsedMs:0,frames:0,wallMs:0,adopted:0,peakWorkerMiB:0,peakNodeMiB:0,worstGapMs:0},bad=0
  for(const row of samples){
    if(![row.elapsedMs,row.wallMs,row.peakNodeMiB,row.peakWorkerMiB,row.worstGapMs,row.p95Ms].every(finite)||
       !Number.isSafeInteger(row.frames)||!Number.isSafeInteger(row.adopted)||row.adopted<previous.adopted||row.adopted>row.frames||
       row.elapsedMs<previous.elapsedMs||row.wallMs<previous.wallMs||Math.abs(row.elapsedMs-row.wallMs)>5000||
       row.elapsedMs-previous.elapsedMs>65000||row.frames<=previous.frames||row.periods!==row.frames||
       row.suspend!==0||row.errors!==0||row.timeouts!==0||row.restarts!==0||row.worstGapMs>5000||
       row.worstGapMs<previous.worstGapMs||row.peakNodeMiB<previous.peakNodeMiB||row.peakWorkerMiB<previous.peakWorkerMiB)bad++
    previous=row
  }
  const checks=[]
  for(const h of hours){
    const row=await json(dir,"hours-"+h),target=h*3600000
    // Each checkpoint is the first logged sample crossing its own threshold.
    const match=samples.find(s=>s.elapsedMs>=target)
    const ok=!!(compatible(row)&&row.target===target&&row.continuous===true&&row.elapsedMs>=target&&row.elapsedMs<=target+5000&&row.wallMs>=target-500&&
      Math.abs(row.elapsedMs-row.wallMs)<=5000&&row.frames>=.95*target/80&&match&&match.frames===row.frames&&match.elapsedMs===row.elapsedMs&&Object.keys(match).every(k=>JSON.stringify(match[k])===JSON.stringify(row[k]))&&
      (host?row.passed===true&&row.stops>0&&finite(row.maxStopMs)&&row.maxStopMs<=1500&&row.peakNodeMiB<768:row.peakNodeMiB<=512))
    checks.push({hours:h,ok,p95Ms:row?.p95Ms??null,peakNodeMiB:row?.peakNodeMiB??null,peakWorkerMiB:row?.peakWorkerMiB??null})
  }
  const closed=end?.closed===true&&end.completed===3&&end.exitCode===0&&end.frames===previous.frames&&
    previous.elapsedMs===samples.find(s=>s.elapsedMs>=72*3600000)?.elapsedMs&&
    (host?finite(end.maxStopMs)&&end.maxStopMs<=1500&&end.stops===previous.stops+1:finite(end.stopMs)&&end.stopMs<=1500)
  return {ok:!!closed&&!bad&&checks.every(c=>c.ok),closed:!!closed,brokenSamples:bad,checks,syntheticInput:true}
}
const percentile=(arr,q)=>arr.length?arr.slice().sort((a,b)=>a-b)[Math.ceil(arr.length*q)-1]:null
const timings=["elapsedMs","firstFeedbackMs","reactionMs","inputMs","feedbackMs","voiceStopMs","stopMs","modelMs","userWaitMs","appMs","cpuPct","gpuPct","peakMiB","modelCalls","cost"]
const failures=["wrongTarget","wrongWindow","duplicateWrite","falseCompletion","dispatchAfterStop"]
const targets={firstFeedbackMs:100,reactionMs:50,stopMs:50}
const minimumCases=30
function coverage(rows){
  const values=Object.entries(targets).map(([metric,limit])=>{
    const measured=rows.filter(r=>finite(r[metric])&&(metric!=="reactionMs"||r.reactionTrials>0))
    const p95=percentile(measured.map(r=>r[metric]),.95)
    const cases=new Set(measured.map(r=>r.caseId)).size
    return [metric,{limit,p95,n:measured.length,missingRows:rows.length-measured.length,cases,
      shortBy:Math.max(0,minimumCases-cases),exceeded:p95!==null&&p95>limit}]
  })
  return Object.fromEntries(values)
}

function quality(rows){
  const errors=Object.fromEntries(failures.map(k=>[k,{n:rows.filter(r=>Number.isSafeInteger(r[k])).length,
    count:rows.reduce((s,r)=>s+(r[k]??0),0)}]))
  const opportunities=rows.filter(x=>x.reactionTrials!==undefined)
  const total=opportunities.reduce((s,r)=>s+r.reactionTrials,0),within=opportunities.reduce((s,r)=>s+r.within50,0)
  const metrics=coverage(rows),names=Object.keys(metrics)
  const timingGaps=names.filter(k=>metrics[k].missingRows>0)
  const insufficient=names.filter(k=>metrics[k].shortBy>0),exceeded=names.filter(k=>metrics[k].exceeded)
  const cases=new Set(rows.map(r=>r.caseId)).size
  return {errors,observations:rows.length,cases,metrics,insufficient,exceeded,confirmedRate:rows.length?rows.filter(r=>r.result==="confirmed").length/rows.length:null,
    reaction:{trials:total,within50:within,rate:total?within/total:null},timingGaps,
    incomplete:failures.some(k=>errors[k].n!==rows.length)||!total||timingGaps.length>0||insufficient.length>0,
    blocking:failures.filter(k=>errors[k].count>0)}
}

// Repeats within a case are not independent test cases.
function differences(pulse,peer,key){
  const lookup=new Map(pulse.map(r=>[key(r),r])),deltas={}
  for(const k of ["confirmed",...timings]){
    const cases=new Map();let n=0
    for(const row of peer){
      const ref=lookup.get(key(row));if(!ref)continue
      const metric=x=>k==="confirmed"?Number(x.result==="confirmed"):x[k]
      if(k==="reactionMs"&&!(row.reactionTrials>0&&ref.reactionTrials>0))continue
      if(!finite(metric(row))||!finite(metric(ref)))continue
      const values=cases.get(row.caseId)??[];values.push(metric(row)-metric(ref));cases.set(row.caseId,values);n++
    }
    const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
    const means=[...cases.values()].map(mean),m=means.length,delta=m?mean(means):null
    const se=m>1?Math.sqrt(means.reduce((a,x)=>a+(x-delta)**2,0)/(m*(m-1))):null
    deltas[k]={pairs:n,cases:m,delta,approx95:m>=30?[delta-1.96*se,delta+1.96*se]:null}
  }
  return {sign:"peer-minus-pulse",weighting:"equal-per-case",interval:"normal-approximation-at-least-30-independent-cases",deltas}
}
function summarize(rows){
  const stats={count:rows.length,confirmed:rows.filter(x=>x.result==="confirmed").length,failed:rows.filter(x=>x.result==="failed").length,
    unknown:rows.filter(x=>x.result==="unknown").length,correctionAttempts:rows.filter(r=>r.correction!=="none").length,
    correctionConfirmed:rows.filter(r=>r.correction==="confirmed").length}
  stats.quality=quality(rows)
  for(const key of timings){
    const measured=rows.filter(r=>key!=="reactionMs"||r.reactionTrials>0).map(r=>r[key]).filter(finite)
    stats[key]={n:measured.length,p50:percentile(measured,.5),p95:percentile(measured,.95),p99:percentile(measured,.99)}
  }
  return stats
}
async function field(path){
  const data=JSON.parse(await input(path)),seen=new Set(),groups=new Map()
  assert(data.version===version&&data.protocol&&id.test(data.protocol)&&data.currency&&/^[A-Z]{3}$/.test(data.currency)&&
    Array.isArray(data.runs)&&data.runs.length>0&&data.runs.length<=5000,"invalid field protocol")
  for(const r of data.runs){
    assert([r.system,r.caseId,r.run].every(k=>typeof k==="string"&&id.test(k))&&r.real===true&&finite(r.elapsedMs)&&r.elapsedMs>0&&
      ["confirmed","failed","unknown"].includes(r.result)&&["none","confirmed","failed","unknown"].includes(r.correction),"invalid field row")
    assert(r.result!=="confirmed"&&r.correction!=="confirmed"||r.independentReceipt===true,"confirmation needs independent evidence")
    for(const k of failures)if(r[k]!==undefined)assert(Number.isSafeInteger(r[k])&&r[k]>=0,"invalid safety count")
    if(r.reactionTrials!==undefined||r.within50!==undefined)assert(Number.isSafeInteger(r.reactionTrials)&&r.reactionTrials>=0&&
      Number.isSafeInteger(r.within50)&&r.within50>=0&&r.within50<=r.reactionTrials,"invalid reaction opportunities")
    for(const k of timings)
      if(r[k]!==undefined&&r[k]!==null)assert(finite(r[k])&&(k!=="modelCalls"||Number.isSafeInteger(r[k])),"invalid metric")
    const key=JSON.stringify([r.system,r.caseId,r.run]);assert(!seen.has(key),"duplicate observation");seen.add(key)
    const g=groups.get(r.system)??[];g.push(r);groups.set(r.system,g)
  }
  assert(groups.has("pulse"),"missing pulse field data")
  const key=r=>JSON.stringify([r.caseId,r.run]),reference=new Set(groups.get("pulse").map(key))
  const peers=[...groups.keys()].filter(k=>k!=="pulse")
  const comparable=peers.filter(k=>groups.get(k).some(r=>reference.has(key(r))))
  return {protocol:data.protocol,currency:data.currency,comparable,pulse:quality(groups.get("pulse")),systems:[...groups].map(([system,rows])=>{
    const pairs=rows.filter(r=>reference.has(key(r))),keys=new Set(pairs.map(key))
    return {system,recorded:summarize(rows),paired:system!=="pulse"&&pairs.length?{baseline:summarize(groups.get("pulse").filter(r=>keys.has(key(r)))),candidate:summarize(pairs),comparison:differences(groups.get("pulse"),pairs,key)}:null}
  }),declarationsOnly:true}
}
const sources=new Map()
for(let k=0;k<flags.length;k+=2){
  const flag=flags[k];assert(["--host","--worker","--field","--deployment"].includes(flag)&&flags[k+1]&&!sources.has(flag),
    "use --field JSON --deployment JSON [--worker DIR] [--host DIR]")
  sources.set(flag,resolve(flags[k+1]))
}
for(const kind of [...optional,"field","deployment"]){
  const path=sources.get("--"+kind)
  if(!path){
    if(optional.includes(kind))result.notAssessed.push(kind)
    else result.missing.push(kind)
    continue
  }
  if(kind==="field"){
    result.runs.field=await field(path)
    if(!result.runs.field.comparable.length)result.missing.push("paired-comparison")
    const {pulse,systems}=result.runs.field
    if(pulse.incomplete)result.missing.push("safety-or-latency-evidence")
    if(pulse.insufficient.length)result.missing.push("independent-case-coverage")
    const paired=systems.filter(s=>s.paired).map(({system,paired})=>{
      const cases=paired.comparison.deltas.confirmed.cases
      return {system,cases,shortBy:Math.max(0,minimumCases-cases)}
    })
    result.runs.field.pairedCoverage=paired
    if(paired.length&&!paired.some(p=>!p.shortBy))result.missing.push("paired-case-coverage")
  }
  else if(kind==="deployment"){
    const report=JSON.parse(await input(path));assert.equal(report.version,version)
    const checks=["cleanMachine","upgrade","migration","rollback","restoreAfterRestart","parallelOwnership"]
    result.runs.deployment={declarationsOnly:true,missing:checks.filter(k=>report[k]!==true),
      unreported:checks.filter(k=>typeof report[k]!=="boolean"),failed:checks.filter(k=>report[k]===false)}
  }else result.runs[kind]=await soak(path,kind)
}
console.log(JSON.stringify(result,null,2))
if(result.runs.field?.pulse.blocking.length||result.runs.field?.pulse.exceeded.length||result.missing.length||
   result.runs.deployment?.missing.length||optional.some(k=>result.runs[k]&&!result.runs[k].ok))process.exitCode=2
