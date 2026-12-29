// Real CPU inference and isolated DSH commands. The generated frames replace only the native sensor.
import assert from "node:assert/strict"
import {mkdtemp,mkdir,readFile,writeFile,open as file,rm} from "node:fs/promises"
import {resolve,join} from "node:path"
import {tmpdir} from "node:os"
import {fileURLToPath} from "node:url"
import {createHash,randomUUID} from "node:crypto"
import {setTimeout as sleep} from "node:timers/promises"
import {open} from "../live-models/dsh-host.mjs"
import {launchInference} from "../../authoring/runtime/process.js"
import {packPath,inspectPack,catalog} from "../../authoring/runtime/pack.mjs"

const [output,mode,archive]=process.argv.slice(2),fault=mode==="timeout-check",smoke=mode==="smoke"
assert.ok(output&&["smoke","timeout-check","8","24","72"].includes(mode),"new results folder and smoke, timeout-check, 8, 24 or 72; optional model archive")
const root=fileURLToPath(new URL("../../",import.meta.url)),folder=resolve(output),pack=archive?resolve(archive):packPath
assert.equal(resolve(root),process.cwd(),"Run from the package root")
assert.equal(await inspectPack(pack),"ready","Use the matching local model pack")
const files=["package.json","index.js","authoring/runtime/clock.js","authoring/runtime/process.js","authoring/runtime/worker.py",
  "authoring/runtime/automatic.py","experiments/live-models/dsh-host.mjs","experiments/field/host-soak.mjs"]
const pins=Object.fromEntries(await Promise.all(files.map(async n=>[n,createHash("sha256").update(await readFile(join(root,n))).digest("hex")])))
const {version}=JSON.parse(await readFile(join(root,"package.json"),"utf8"))
const now=()=>Number(process.hrtime.bigint())/1e6
const done=Promise.withResolvers(),events=[]
let frame,ack,ready,model,epoch=1,seq=0,periods=0,frames=0,adopted=0,errors=0,timeouts=0,slow=0,restarts=0,suspend=0,missed=0,stops=0
let peakWorkerMiB=0,peakNodeMiB=0,worstGapMs=0,maxStopMs=0,waitStop,readyTime=0,lastModelRss=0
let lastCount=0,notices=0,delayed=false,lateReply,postRecovery=0
const bins=new Uint32Array(1001),milestones=fault||smoke?[8000]:[8,24,72].filter(h=>h<=Number(mode)).map(h=>h*3600000)
const evidence={processId:process.pid,version,pins,mode,device:"cpu",model:catalog.sha256,tickMs:80,timeoutSource:"period.timeouts",
  input:"generated 4x4 grid; isolated Cordis; no native window or user profile",injected:fault}
const tickUsage=v=>{lastModelRss=v.rss;peakWorkerMiB=Math.max(peakWorkerMiB,v.rss)}
const panel=async (flag,on,signal)=>{
  assert.equal(flag,"--dsh-model");frame=on;signal.addEventListener("abort",()=>done.resolve(0),{once:true})
  return {finished:done.promise,close:()=>done.resolve(0),send:v=>{
    if(v.kind==="period"){
      if(!ack||v.id!==epoch||v.seq!==seq){errors++;return}
      assert.ok(Number.isSafeInteger(v.timeouts)&&v.timeouts>=lastCount)
      if(v.timeouts>lastCount){
        events.push({kind:"timeout",epoch,seq,frame:frames,delta:v.timeouts-lastCount,fixed:!v.model})
        timeouts+=v.timeouts-lastCount;lastCount=v.timeouts
      }
      periods++;adopted+=Number(v.model);if(restarts&&v.model)postRecovery++;ack.resolve()
    }
    if(v.kind==="model-pacing"&&v.text.includes("已就绪"))ready?.resolve()
    if(v.kind==="model-pacing"&&v.text.includes("推理超时"))notices++
    if(v.kind==="stop")waitStop?.resolve()
  }}
}
const start=async (policy,opts)=>{
  model=await launchInference(policy,opts);tickUsage(model.usage);readyTime=Math.max(readyTime,model.startupMs)
  const infer=model.infer.bind(model)
  model.infer=async args=>{
    const reply=await infer(args);tickUsage(reply)
    // In this separate negative control only, hold one real reply past its deadline.
    if(fault&&!delayed&&frames>=12){delayed=true;lateReply=sleep(140);await lateReply}
    return reply
  }
  return model
}
function cap(p,ms){
  let t;const timeout=new Promise((_,reject)=>{t=setTimeout(()=>reject(Error("No fixture acknowledgment")),ms)})
  return Promise.race([p,timeout]).finally(()=>clearTimeout(t))
}
await mkdir(folder);const log=await file(join(folder,"samples.ndjson"),"wx"),temp=await mkdtemp(join(tmpdir(),"pulse-host-runtime-"))
const record=async (name,v)=>writeFile(join(folder,name+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",flush:true})
const append=async v=>{await log.writeFile(JSON.stringify(v)+"\n");await log.sync()}
let host,startTick,wall,previous,lastLog=0,next=0,ok=false
const bind=async()=>{
  ready=Promise.withResolvers();seq=lastCount=0;frame({kind:"cut",id:epoch});frame({kind:"state",mode:"window",stage:"preview",mic:false,binding:{pid:111,birth:123}})
  await cap(ready.promise,30000);ready=null
}
const issue=async rawInput=>{const r=await host.ctx.commands.find(host.agent,"pulse").handler({agent:host.agent,rawInput,signal:AbortSignal.timeout(6500)});assert.equal(r.kind,"success");return r.text}
async function stop(){
  const old=model,at=now();waitStop=Promise.withResolvers();await issue("stop");await cap(waitStop.promise,2500);waitStop=null;epoch++
  frame({kind:"cut",id:epoch});frame({kind:"state",mode:"window",stage:"stopped"})
  await cap(old.finished,6000);maxStopMs=Math.max(maxStopMs,Math.ceil(now()-at));stops++
  assert.match(await issue("stats"),/本窗口模型建议 0/)
}
try{
  host=await open(temp,"fixture:host-runtime",randomUUID(),{openPanel:panel,modelOptions:{start,pack}})
  assert.ok((await issue("version")).includes(version));await issue("model auto");await bind()
  startTick=previous=now();wall=Date.now();evidence.startUtc=new Date(wall).toISOString();await record("start",evidence);console.log("ready",version,mode)
  let due=startTick,exerciseAt=smoke||fault?3200:1800000
  while(next<milestones.length){
    const stamp=now(),gap=stamp-previous;previous=stamp;worstGapMs=Math.max(worstGapMs,gap)
    if(gap>250)missed+=Math.floor(gap/80)-1;if(gap>5000)suspend++
    frames++;ack=Promise.withResolvers();const grid=Array.from({length:16},(_,i)=>.3+.09*Math.sin((frames+3*i)*.23)+(frames%12===i?.17:0))
    frame({kind:"observe",id:epoch,seq:++seq,acquired:stamp,sent:stamp,workMs:1,grid,precise:true});await cap(ack.promise,1500);ack=null
    const d=now()-stamp;bins[Math.min(1000,Math.ceil(10*d))]++;if(d>40)slow++
    if(model.closed){errors++;assert.ok(++restarts<=12);events.push({kind:"worker-closed",epoch,seq,frame:frames});epoch++;await bind()}
    const nRSS=Math.round(process.memoryUsage().rss/1048576);peakNodeMiB=Math.max(nRSS,peakNodeMiB);assert.ok(peakNodeMiB<768)
    const elapsedMs=Math.floor(now()-startTick)
    if(frames===1||events.length||elapsedMs-lastLog>=60000||elapsedMs>=milestones[next]){
      let count=0;const p95Ms=bins.findIndex(n=>(count+=n)>=Math.ceil(frames*.95))/10
      const row={elapsedMs,wallMs:Date.now()-wall,frames,periods,adopted,errors,timeouts,notices,slow,restarts,postRecovery,missed,suspend,
        worstGapMs:Math.ceil(worstGapMs),peakWorkerMiB,peakNodeMiB,nodeMiB:nRSS,workerMiB:lastModelRss,p95Ms,stops,maxStopMs,readyTime,events:events.splice(0)}
      await append(row);lastLog=elapsedMs
      if(elapsedMs>=milestones[next]){
        const target=milestones[next++],continuous=!smoke&&!fault&&!suspend&&row.wallMs>=target-500&&frames>=.95*target/80&&adopted>0&&periods===frames&&!errors&&!restarts&&peakWorkerMiB<=1536
        const probes=periods===frames&&adopted>0&&stops>0&&maxStopMs<=1500
        const passed=probes&&(fault?delayed&&timeouts===1&&notices===1&&restarts===1&&errors===1&&postRecovery>0:!timeouts&&!errors&&(smoke||continuous))
        await record(smoke||fault?mode:"hours-"+target/3600000,{...row,target,continuous,passed});console.log(JSON.stringify({mode,target,frames,periods,adopted,timeouts,notices,restarts,postRecovery,stops,maxStopMs,passed}));if(!passed)process.exitCode=1
      }
    }
    if(elapsedMs>=exerciseAt&&next<milestones.length){await stop();await bind();exerciseAt+=1800000}
    due+=80;if(due<now()+24)due=now()+80;if(next<milestones.length)await sleep(Math.max(1,Math.ceil(due-now())))
  }
  await stop();await issue("close");ok=true
}finally{
  done.resolve(0);if(host)await host.close();await lateReply;await rm(temp,{recursive:true,force:true,maxRetries:4})
  await record("end",{closed:ok,stops,maxStopMs,frames,completed:next,exitCode:ok?(process.exitCode??0):1});await log.close()
}
