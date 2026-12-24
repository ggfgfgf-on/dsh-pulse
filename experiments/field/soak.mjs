// Real elapsed time, one CPU inference worker, no desktop/sound inputs or control.
import {mkdir,open,readFile,writeFile} from "node:fs/promises"
import {join,resolve} from "node:path"
import {pathToFileURL} from "node:url"
import {setTimeout as delay} from "node:timers/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"

const [root,directory,mode]=process.argv.slice(2)
assert.ok(root&&directory&&["smoke","8","24","72"].includes(mode),"supply package, new results directory and hours (or smoke)")
const cwd=resolve(root),output=resolve(directory),smoke=mode==="smoke"
const paths=["package.json","authoring/runtime/clock.js","authoring/runtime/process.js","authoring/runtime/worker.py","authoring/runtime/automatic.py",".pulse-models/Pulse-models-v1.zip"]
const pins=Object.fromEntries(await Promise.all(paths.map(async n=>[n,createHash("sha256").update(await readFile(join(cwd,n))).digest("hex")])))
const pkg=JSON.parse(await readFile(join(cwd,"package.json")));assert.equal(pkg.name,"dsh-pulse")
const {ModelClock}=await import(pathToFileURL(join(cwd,paths[1])))
await mkdir(output,{recursive:true})
const journal=await open(join(output,"samples.ndjson"),"wx")
const checkpoints=smoke?[5000]:[8,24,72].filter(h=>h<=Number(mode)).map(h=>h*3600000)
const mono=()=>Number(process.hrtime.bigint())/1e6
let periods=0,seq=0,adopted=0,errors=0,restarts=0,slow=0,timeouts=0,worstGap=0,peakWorker=0,peakNode=0,missed=0
let started,wall,previous,last=0,next=0,nextRestart=0,closed=false,suspend=0
const counters=new Uint32Array(1001)
const stats=()=>{let cum=0;for(let i=0;i<counters.length;i++)if((cum+=counters[i])>=Math.ceil(.95*seq))return i/10}
const clock=new ModelClock(m=>{if(m.kind==="period")periods++},{clock:mono})
const log=async row=>{await journal.writeFile(JSON.stringify(row)+"\n");await journal.sync()}
const write=async (name,row)=>writeFile(join(output,name+".json"),JSON.stringify(row,null,2)+"\n",{flag:"wx"})
const report=()=>({elapsedMs:Math.floor(mono()-started),wallMs:Date.now()-wall,frames:seq,periods,adopted,errors,restarts,slow,timeouts,missed,suspend,worstGapMs:Math.round(worstGap),peakWorkerMiB:peakWorker,peakNodeMiB:peakNode,workerMiB:clock.snapshot().peakRss,nodeMiB:Math.round(process.memoryUsage().rss/1048576),p95Ms:stats()})
try{
  clock.select("auto");clock.bind(1);await clock.settled()
  assert.equal(clock.snapshot().device,"cpu")
  wall=Date.now();previous=started=mono()
  let due=started
  await write("start",{version:pkg.version,pins,startUtc:new Date(wall).toISOString(),mode,device:"cpu",input:"synthetic grid",tickMs:80})
  console.log("ready",pkg.version,mode)
  while(next<checkpoints.length){
    const stamp=mono(),gap=stamp-previous;previous=stamp;worstGap=Math.max(worstGap,gap)
    if(gap>250)missed+=Math.floor(gap/80)-1
    if(gap>5000)suspend++
    const grid=Array.from({length:16},(_,i)=>.3+.09*Math.sin((seq+3*i)*.23)+((seq%12===i)?.17:0))
    const r=await clock.receive({kind:"observe",id:1,seq:++seq,acquired:stamp,sent:stamp,workMs:1,grid})
    const took=mono()-stamp;counters[Math.min(1000,Math.ceil(took*10))]++;if(took>40)slow++
    if(r?.chosen)adopted++;if(r?.reason==="late")timeouts++
    if(!r||!["ok","weak","late","timing"].includes(r.reason))errors++
    const x=clock.snapshot();peakWorker=Math.max(peakWorker,x.peakRss);peakNode=Math.max(peakNode,Math.round(process.memoryUsage().rss/1048576))
    if(!x.loaded&&stamp>=nextRestart){
      assert.ok(++restarts<=24,"worker restart budget exhausted");nextRestart=stamp+30000
      clock.select("auto");await clock.settled()
    }
    const elapsed=mono()-started
    if(seq===1||elapsed-last>=60000||elapsed>=checkpoints[next]){
      const state=report();await log(state);last=elapsed
      if(elapsed>=checkpoints[next]){
        const target=checkpoints[next++],ok=state.suspend===0&&state.wallMs>=target-500&&state.frames>=.95*target/80&&state.adopted>0&&state.periods===state.frames&&state.errors===0&&state.restarts===0&&state.peakWorkerMiB<=1536
        await write(smoke?"smoke":"hours-"+target/3600000,{...state,target,continuous:ok});console.log(JSON.stringify({target,ok,frames:seq,adopted}))
        if(!ok)process.exitCode=1
      }
      if(peakNode>512)throw Error("memory ceiling")
    }
    due+=80
    if(due<mono()+24)due=mono()+80
    if(next<checkpoints.length)await delay(Math.max(1,Math.ceil(due-mono())))
  }
  closed=true
}finally{
  const t=mono();await clock.close();const stopMs=Math.round(mono()-t)
  try{await log({closed,stopMs,frames:seq});await write("end",{closed,stopMs,frames:seq,completed:next,exitCode:process.exitCode??0})}finally{await journal.close()}
}
