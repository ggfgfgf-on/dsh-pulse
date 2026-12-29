// End-to-end: original Pulse registration, real Excel objects, no pre-existing document.
import {open} from "../live-models/dsh-host.mjs"
import {sheetReader} from "./reader.mjs"
import {SemanticPair} from "../../authoring/field.js"
import {execFile,spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {promisify} from "node:util"
import {fileURLToPath} from "node:url"
import {once} from "node:events"
import {setTimeout as wait} from "node:timers/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {mkdtemp,mkdir,readFile,writeFile,rm} from "node:fs/promises"
import {createHash,randomUUID} from "node:crypto"
import assert from "node:assert/strict"

const args=process.argv.slice(2)
const lookup=args[0]==="--locate"
const timing=args.length===1&&args[0]==="--timings"
const windowsMode=args.length===1&&args[0]==="--windows"
let firstObservation
let startTrace,trace
const layout=lookup?args[1]:"plain",query=lookup?args[2]:""
const layouts=new Set(["plain","move","duplicate","hidden","disabled","narrow","behind","hidden-cover","touch","outside","center","swarm"])
if(lookup)assert.ok(args.length===3&&layouts.has(layout)&&query.trim()&&query.length<=80)
else assert.ok(timing||windowsMode||!args.length||(args.length===1&&args[0]==="--record"))
const record=args.includes("--record"),folder=await mkdtemp(join(tmpdir(),"pulse-excel-"))
const exe=join(folder,"SheetDesk.exe")
const pin=async path=>createHash("sha256").update(await readFile(path)).digest("hex")
const area=[0,0,900,600],label="核对 a1",name="sheetdesk"
const example=(run,layout)=>({run,layout,action:"review",prior:{role:"button",key:"example",instance:"instance",revision:1,state:"visible"},
  after:{role:"button",key:"example",instance:"instance",revision:2,state:"checked"},ticket:run,observer:"example",outcome:"applied"})
const input={goal:"checked",training:[example("r1","table"),example("r2","list")],holdout:[example("r3","grid")]}
const trials=[
  ["full-width","candidate"],["moved","candidate","move"],["behind","candidate","behind"],
  ["hidden-cover","candidate","hidden-cover"],["edge-contact","candidate","touch"],
  ["center-cover","missing","center"],["narrow-cover","missing","narrow"],
  ["hidden","missing","hidden"],["disabled","state","disabled"],["outside","missing","outside"],
  ["duplicate","ambiguous","duplicate"],["duplicate-pinned","ambiguous","duplicate"],
  ["too-many","incomplete","swarm"],["covered-on-reread","missing",null,"narrow"],
  ["renamed-on-reread","missing",null,"rename"],["new-object","replaced",null,"replace"],
  ["moving-layout","changing-snapshot",null,"move"],["other-change","changing-snapshot",null,"next"],
  ["reopened","binding-refused",null,"reload"],["changed-during-caption","binding-refused",null,"caption-change"]
]

let host,drop,child,ownedPid,done,lines,received,closed=false,scenario
async function readAnswer(){
  let timer
  try{
    const reply=await Promise.race([received.next(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Excel did not reply")),15000)})])
    assert.ok(!reply.done,"Excel closed the read channel")
    const data=JSON.parse(reply.value)
    if(data.error)throw Error(`Excel ${data.stage}: ${data.error} (${data.code})`)
    return data
  }finally{clearTimeout(timer)}
}
async function ask(command){child.stdin.write(command+"\n");return readAnswer()}
const rowId="Pulse_review"
function newRun(key,change){scenario={key,change,reads:[],captions:[],layouts:[],actual:null,returned:0}}
async function bindProduction(){
  const observed=host.ctx.get("pulseObservations")
  assert.ok(observed&&typeof observed.registerReader==="function")
  const reader=sheetReader({name,document:"generated",area,open:async()=>({
    binding:()=>ask("binding"),
    async inspect(){
      const data=await ask("inspect")
      const index=scenario.layouts.findIndex(x=>JSON.stringify(x)===JSON.stringify(data))
      const saved=index===-1?scenario.layouts.push(data)-1:index
      scenario.reads.push(saved);return data
    },
    async captions(ids){
      const response=await ask("captions "+ids.join(","))
      const labels=response.rows.map(r=>({id:r.id,label:r.label}))
      scenario.captions.push(labels)
      if(scenario.change==="caption-change")await ask("edit move")
      return response
    }
  })})
  // The harness alone can arrange a change just before the second source read.
  drop=observed.registerReader({name,async open(args){
    const feed=await reader.open(args);let calls=0
    return {binding:feed.binding,async read(params){
      const sample=trace?{start:Math.round(performance.now()-startTrace)}:null
      if(sample)trace.push(sample)
      if(++calls===2&&scenario.change&&scenario.change!=="caption-change")await ask("edit "+scenario.change)
      let snap
      try{snap=await feed.read(params)}catch(e){
        if(sample){sample.failed=true;sample.aborted=params.signal.aborted}
        if(e.message==="Worksheet observation is not usable")scenario.refusedByReader=true
        throw e
      }
      scenario.returned++;(scenario.projections??=[]).push({truncated:snap.truncated,items:snap.items})
      if(sample)sample.end=Math.round(performance.now()-startTrace)
      if(firstObservation&&scenario.key==="stop")firstObservation.resolve()
      return snap
    }}
  }})
}
async function command(rawInput){
  const cmd=host.ctx.get("commands")?.find(host.agent,"pulse");assert.ok(cmd)
  const answer=await cmd.handler({agent:host.agent,rawInput,signal:AbortSignal.timeout(4500)})
  assert.equal(answer.kind,"success");return answer.text
}
const list=()=>host.sense({action:"list"})
async function grant(text=true){
  const notice=await command("listen api "+name+(text?" text":""))
  assert.match(notice,/已开放一次/)
  const info=await list();assert.equal(info.sources.length,1);return info.sources[0].source
}
async function closeBook(){
  const summary=await ask("close");closed=true;child.stdin.end()
  const [code]=await done;assert.equal(code,0);assert.ok(summary.closed&&summary.unchanged)
  const until=performance.now()+8000
  while(true){
    try{process.kill(ownedPid,0)}catch(e){if(e.code==="ESRCH")break;throw e}
    assert.ok(performance.now()<until,"Excel did not finish closing")
    await wait(100)
  }
  summary.processExited=true
  return summary
}

try{
  const compiler=join(process.env.SystemRoot,"Microsoft.NET","Framework64","v4.0.30319","csc.exe")
  const source=fileURLToPath(new URL("SheetDesk.cs",import.meta.url))
  await promisify(execFile)(compiler,["/nologo","/codepage:65001","/platform:x64","/r:Microsoft.CSharp.dll",
    "/r:System.Web.Extensions.dll","/out:"+exe,source],{cwd:folder,windowsHide:true,timeout:20000})
  host=await open(join(folder,"host"),"fixture:sheet-labels")
  const version=JSON.parse(await readFile("package.json","utf8")).version
  assert.ok((await command("version")).includes(version))
  child=spawn(exe,[],{cwd:folder,stdio:["pipe","pipe","inherit"],windowsHide:true})
  done=once(child,"exit");lines=createInterface({input:child.stdout,crlfDelay:Infinity});received=lines[Symbol.asyncIterator]()
  const excel=await readAnswer();assert.ok(excel.ready&&excel.readOnly&&excel.controls===2)
  ownedPid=excel.processId;delete excel.processId;assert.ok(Number.isInteger(ownedPid)&&ownedPid>0)
  await bindProduction();assert.ok((await command("listen sources")).includes(name))
  const api=(await list()).structured;assert.ok(api.adapters.includes(name)&&!api.verification.includes(name)&&!api.scene.includes(name))
  if(timing)await diagnose()
  else if(windowsMode)await windows(version,excel)
  else if(lookup){
    newRun("query");if(layout!=="plain")await ask("edit "+layout)
    const match=await locate(query)
    const office=await closeBook()
    console.log(JSON.stringify({layout,excel:excel.version,coordinateSpace:"worksheet [0,0,900,600] pt in thousandths",
      unchanged:office.unchanged,...match}))
  }else await acceptance(excel,version)
}finally{
  drop?.()
  if(child&&!closed){child.stdin.end();await done}
  lines?.close();await host?.close()
  await rm(folder,{recursive:true,force:true,maxRetries:4,retryDelay:150})
}

// A named lookup is complete after one conclusive refusal or two matching reads.
// Never expose a local projection if the original host rejected the proposal.
async function locate(title){
  const target={role:"button",label:title}
  const result=await host.sense({action:"planLive",source:await grant(),target,input})
  assert.ok(!result.authorized&&!result.verified&&result.requiresFreshReview)
  const reads=scenario.returned
  if(result.status!=="candidate"){
    assert.equal(result.steps.length,0)
    return {reads,status:"abstain",reason:result.reason,authorized:false}
  }
  assert.equal(reads,2);assert.equal(result.observations,2);assert.equal(scenario.layouts.length,1)
  assert.deepEqual(scenario.projections[0],scenario.projections[1])
  const pair=new SemanticPair(target)
  let match
  for(const {items,truncated} of scenario.projections){
    const text=items.map(({key,label})=>({key,label}))
    const structure={items,truncated,sourceId:name,revision:result.observedRevision}
    match=pair.read({values:{structure,text}})
  }
  assert.equal(match.status,"candidate");assert.equal(match.authorized,false)
  return {reads,...match}
}

async function windows(version,excel){
  const series=[]
  const run=async (name,mode,initial,change,expected)=>{
    await ask("reset");if(initial)await ask("edit "+initial)
    newRun(name,change)
    const params={action:"sample",source:await grant(),target:{role:"button",label},mode,durationMs:390}
    startTrace=performance.now();trace=[]
    const probe=host.sense(params)
    if(name==="stop"){
      const stopped=assert.rejects(probe)
      await Promise.race([firstObservation.promise,stopped.then(()=>{throw Error("Read failed before stop")})])
      await command("stop")
      await stopped
    }
    const response=name==="stop"?null:await probe
    const elapsed=Math.round(performance.now()-startTrace),reads=trace;trace=null
    assert.equal((await list()).sources.length,0)
    const consumed=scenario.returned;await assert.rejects(host.sense(params));assert.equal(scenario.returned,consumed)
    const verdict=response?(response.semantic.reason??response.semantic.status):"stopped"
    assert.equal(verdict,expected,name)
    if(response){
      assert.equal(response.sequence,reads.length);assert.equal(response.semantic.authorized,false)
      assert.ok(response.elapsedMs<=390);assert.equal(response.verified,false)
      if(mode==="event")assert.equal(response.reason,change?"event":"limit")
      if(verdict==="candidate")assert.ok(response.sequence>=2&&response.semantic.key===rowId)
    }else assert.equal(consumed,1)
    series.push({name,mode,verdict,elapsed,reads,sequence:response?.sequence??null,
      windowMs:response?.elapsedMs??null,reason:response?.reason??null,status:response?.status??null,
      authorized:response?.semantic.authorized??null,reuseDenied:true,returned:consumed})
  }
  for(let n=0;n<8;n++){
    await run("stable-"+n,"window",null,null,"candidate")
    await run("duplicate-"+n,"window","duplicate",null,"ambiguous")
  }
  await run("edge","window","touch",null,"candidate")
  await run("covered","window","narrow",null,"missing")
  await run("event-still","event",null,null,"candidate")
  await run("event-change","event",null,"disabled","state")
  await run("event-replaced","event",null,"replace","replaced")
  firstObservation=Promise.withResolvers()
  await run("stop","window",null,null,"stopped")
  const office=await closeBook()
  console.log(JSON.stringify({version,excel,office,durationMs:390,series}))
}

async function diagnose(){
  await ask("edit duplicate")
  const report=[]
  for(let i=0;i<16;i++){
    newRun("timing");const source=await grant(),target={role:"button",label}
    const params=i%2?{action:"planLive",source,target,input}:{action:"sample",source,target,mode:"window",durationMs:390}
    startTrace=performance.now();trace=[]
    const calls=[{type:"tool-call",id:randomUUID(),name:"pulse_sense",arguments:JSON.stringify(params)}]
    const batch=await host.ctx.get("tools").execute({agent:host.agent,calls,signal:AbortSignal.timeout(6000)})
    const result=batch.results[0].result
    const elapsed=Math.round(performance.now()-startTrace)
    const reason=result.isError?"tool-refused":(result.value.semantic??result.value).reason
    report.push({action:params.action,elapsed,reason,reads:trace});trace=null
  }
  const office=await closeBook();console.log(JSON.stringify({office,report}))
}

async function acceptance(excel,version){
  const protections={}
  newRun("structure-only")
  const one=await grant(false),request={action:"sample",source:one,mode:"once",durationMs:500}
  await assert.rejects(host.sense({...request,channels:["text","structure"]}))
  const plain=await host.sense(request)
  assert.equal(plain.values.text,undefined);assert.equal(scenario.captions.length,0)
  assert.equal(plain.values.structure.items.length,2);assert.equal(scenario.returned,1)
  assert.ok(plain.values.structure.items.every(v=>!("label" in v)))
  await assert.rejects(host.sense(request));assert.equal(scenario.returned,1)
  protections.structureOnly={items:2,captionReads:scenario.captions.length,reuseDenied:true,extraTextDenied:true}
  const cancelled=await grant();await command("stop")
  await assert.rejects(host.sense({...request,source:cancelled}));assert.equal(scenario.returned,1)
  protections.stopDenied=true
  newRun("location")
  const sample=await locate(label)
  assert.equal(sample.status,"candidate");assert.equal(sample.key,rowId);assert.equal(sample.authorized,false)
  const window={reads:sample.reads,box:sample.box,role:sample.role,authorized:sample.authorized}
  const windowReads=scenario.captions.flat().length
  const rows=[]
  for(const [key,wanted,initial,change] of trials){
    newRun(key,change);await ask("reset");if(initial)await ask("edit "+initial)
    const target={role:"button",label}
    if(key==="duplicate-pinned")target.key=rowId
    const params={action:"planLive",source:await grant(),target,input}
    let answer
    try{answer=await host.sense(params)}catch(e){
      if(wanted!=="binding-refused"||!e.message.includes("pulse_sense rejected"))throw Error(`${key}: ${e.message}`)
      assert.equal(scenario.refusedByReader,true)
      assert.equal(scenario.layouts.length,2);scenario.actual="binding-refused"
    }
    if(answer){
      assert.ok(!answer.authorized&&!answer.verified&&answer.requiresFreshReview)
      scenario.proposal={steps:answer.steps.length,authorized:answer.authorized,verified:answer.verified,review:answer.requiresFreshReview}
      assert.doesNotMatch(JSON.stringify(answer),/Pulse_review|核对 Ａ１|sheet:|"box"/)
      scenario.actual=answer.status==="candidate"?"candidate":answer.reason
      assert.equal(answer.steps.length,wanted==="candidate"?1:0,key)
      if(wanted==="candidate")assert.equal(answer.steps[0].action,"review")
    }
    assert.equal(scenario.actual,wanted,key)
    assert.equal((await list()).sources.length,0);const before=scenario.reads.length
    await assert.rejects(host.sense(params));assert.equal(scenario.reads.length,before)
    rows.push({...scenario,reuseDenied:true,authorized:answer?.authorized??null})
  }
  newRun("drop");const stale=await grant();drop();drop=null
  await assert.rejects(host.sense({...request,source:stale}));assert.equal(scenario.reads.length,0)
  assert.ok(!(await list()).structured.adapters.includes(name));protections.disposalDenied=true
  const office=await closeBook()
  assert.equal(office.captionReads,windowReads+rows.reduce((n,row)=>n+row.captions.flat().length,0))
  const summary={trials:rows.length,candidates:rows.filter(r=>r.actual==="candidate").length,
    abstentions:rows.filter(r=>!["candidate","binding-refused"].includes(r.actual)).length,
    sourceRefusals:rows.filter(r=>r.actual==="binding-refused").length,reads:rows.reduce((n,r)=>n+r.returned,0),
    authorizations:rows.filter(r=>r.proposal?.authorized).length,generated:true,screenVerified:false}
  const pins={}
  for(const n of ["index.js","authoring/field.js","authoring/sense/structured.js","authoring/sense/plan-live.js",
    "experiments/live-models/dsh-host.mjs","experiments/sheet-labels/SheetDesk.cs","experiments/sheet-labels/reader.mjs","experiments/sheet-labels/exercise.mjs"])pins[n]=await pin(n)
  const report={version,excel,area,window,windowReads,protections,office,summary,pins,rows}
  if(record){
    const dest=new URL("../../results/field-64/",import.meta.url);await mkdir(dest,{recursive:true})
    await writeFile(new URL("excel.json",dest),JSON.stringify(report,null,2)+"\n",{flag:"wx"})
  }
  console.log(JSON.stringify({excel,protections,office,window,summary}))
}
