import {readFile,writeFile,rm} from "node:fs/promises"
import {createHash} from "node:crypto"
import {createInterface} from "node:readline"
import {join} from "node:path"
import {spawn} from "node:child_process"
import {fileURLToPath} from "node:url"
import assert from "node:assert/strict"
import {open} from "../authoring/host.mjs"
import {buildDir,compile} from "../../dsh-pulse/authoring/sense/native.js"
import {historyOf,describeAt} from "../../dsh-pulse/authoring/story-state.js"
import {decide} from "./policy.mjs"

const mode=process.argv[2];assert.ok(["pre","live"].includes(mode))
const plan=JSON.parse(await readFile("plan.json")),lock=JSON.parse(await readFile("seal.json"))
const sha=async name=>createHash("sha256").update(await readFile(name)).digest("hex")
for(const [p,hash] of Object.entries(lock.files))assert.equal(await sha(p),hash,p)
const sources=["PullCheck.cs","ReviewBoard.cs","../../dsh-pulse/native/Window.cs"]
const checked=["pull.mjs",...sources,"seal.json"]
const hashes=async()=>Object.fromEntries(await Promise.all(checked.map(async p=>[p,await sha(p)])))
const frozen=await hashes()
const signal=AbortSignal.timeout(140000),root=await buildDir()
const fx=join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/WPF")
const refs=["System.Drawing.dll","System.Windows.Forms.dll","System.Web.Extensions.dll",
  ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(fx,n+".dll"))]
let child,lines,closed,host
const events=[]
async function next(command){
  signal.throwIfAborted()
  if(command)child.stdin.write(command+"\n")
  const entry=await lines.next();if(entry.done)throw Error("fixture stopped")
  return JSON.parse(entry.value)
}
async function adopt(){
  const input={observation:{key:"lane",state:{x:128,v:120},action:"brake",atMs:200,frame:null,
      ack:{key:"lane",value:"refused",receivedMs:40}},meta:{seq:1},memory:null}
  const examples=[{name:"refusal",input,expected:{status:"done",value:{outcome:"refused",visual:"unavailable",
    estimateX:176,targetMs:400,observedMs:null,receiptMs:40,needsReview:false,verified:false}}},
    {name:"conflicting object",input:{...input,observation:{...input.observation,key:"other"}},expected:{status:"handoff",reason:"identity"}}]
  const draft=await host.call({action:"draft",id:"evidence-review",kind:"skill",base:"new",description:"Controlled review",source:decide.toString(),examples})
  const test=await host.call({action:"test",id:draft.id,base:draft.tag,rev:1})
  assert.equal(test.lastCheck.failed,null,JSON.stringify(test.feedback))
  return host.call({action:"activate",id:draft.id,base:test.tag,rev:1})
}
async function test(row,seed,condition,action,policy){
  const {prefix}=await next(`prepare ${seed} ${condition} ${action}`)
  const first=prefix[0].view.token,key=seed+":"+first;assert.ok(prefix.every(f=>f.view.token===first))
  const times=prefix.map(f=>f.t)
  const boxes=prefix.map(({view:v})=>[Math.round((v.x-13)/.352),345,Math.round((v.x+13)/.352),655])
  const h=historyOf({width:352,height:84},1,times,times,{boxes,reason:"end"})
  const origin=describeAt(h,200);assert.ok(origin.motion)
  const state={x:origin.observed.center[0]*.352,v:origin.motion.velocityPerSecond[0]*.352}
  const samples=[]
  const readOnce=async stop=>{
    stop.throwIfAborted();const p=await next("read");stop.throwIfAborted()
    const sample={action,state,key:"lane",atMs:p.ready,
      frame:{atMs:p.at,readyMs:p.ready,x:p.view.x,key:p.view.token===first?"lane":"changed"},
      ack:p.report?{key:p.replyKey===key?"lane":"other",receivedMs:p.arrival,value:p.report}:null}
    samples.push(sample);return sample
  }
  const ticket=await host.ctx.get("pulseObservations").offer(host.agent,{label:"Own test window",
    fields:"one measured position and a bound reply",maxAgeMs:420,maxGapMs:500,leaseMs:4000},
    ()=>{throw Error("no push stream")},readOnce)
  assert.equal((await host.call({action:"list"})).sources[0].reviewMode,"pull")
  assert.ok((await next("start")).start)
  const start=performance.now()
  const result=await host.call({action:"review",id:row.id,rev:row.active,base:row.tag,
    stream:{source:ticket.source,limit:2,durationMs:650,initial:{policy}}},signal)
  const elapsed=performance.now()-start
  const outcome=await next("end")
  assert.equal(result.mode,"pull");assert.equal(outcome.calls,1);assert.equal(outcome.reads,samples.length)
  assert.equal(result.checks,outcome.reads);assert.equal(result.verified,false)
  assert.equal(outcome.view.token,first);assert.ok(Math.abs(outcome.view.x-outcome.actual)<=.501)
  assert.ok(samples.every(s=>s.atMs<outcome.at))
  const label=result.value?.outcome
  if(label==="applied" || label==="refused")assert.equal(label,samples.at(-1).ack?.value)
  if(!outcome.report)assert.ok(label!=="applied" && label!=="refused")
  const {source,...summary}=result
  events.push({seed,condition,action,policy,state,samples,summary,elapsed,outcome})
}

try{
  const exe=await compile(root,"PullCheck",sources.map(p=>fileURLToPath(new URL(p,import.meta.url))),refs)
  host=await open(root,"fixture:review-loop-live");const row=await adopt()
  child=spawn(exe,[],{windowsHide:true,timeout:145000,stdio:["pipe","pipe","inherit"]})
  child.stdin.on("error",()=>{});lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  closed=new Promise((ok,bad)=>{child.once("close",ok);child.once("error",bad)})
  assert.ok((await next()).ready)
  const pairs=mode==="pre"?6:36
  for(let i=0;i<pairs;i++){
    const seed=(mode==="pre"?17290041:21370091)+i*71
    const tasks=i%2?["wait100","adaptive"]:["adaptive","wait100"]
    for(const policy of tasks)await test(row,seed,plan.modes[i%6],plan.actions[1+Math.floor(i/6)%3],policy)
  }
  assert.deepEqual(frozen,await hashes());assert.equal((await host.call({action:"list"})).sources.length,0)
  await writeFile(mode+"-reads.json",JSON.stringify({frozen,events},null,2),{flag:"wx"})
  for(const choice of ["adaptive","wait100"]){
    const rows=events.filter(e=>e.policy===choice)
    console.log(choice,rows.length,rows.reduce((n,e)=>n+e.outcome.reads,0),rows.map(e=>e.summary.reason))
  }
}finally{
  if(child){child.stdin.end();const kill=setTimeout(()=>child.kill(),2500);await closed;clearTimeout(kill)}
  if(host)await host.close();await rm(root,{recursive:true,force:true,maxRetries:4})
}
