import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {gzipSync,gunzipSync} from "node:zlib"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const cfg=JSON.parse(await readFile("plan.json"))
const sha=b=>createHash("sha256").update(b).digest("hex")
const sources=["capture.mjs","plan.json","PROTOCOL.zh.md","../../dsh-pulse/native/StagingRead.cs","../authoring/host.mjs",
 ...["index.js","bridge.js","native/Window.cs","native/Studio.cs","native/Follow.cs","native/FlashCamera.cs","native/FlashRun.cs","native/PreviewPace.cs","native/FastColors.cs","authoring/find.js","authoring/live-follow.js","authoring/flash.js","test/FlashTrial.cs"].map(k=>"../../dsh-pulse/"+k)]
const seal=async()=>Object.fromEntries(await Promise.all(sources.map(async n=>[n,sha(await readFile(n))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
async function trial(exe,seed,variant,method,seconds,rounds){
  const root=await mkdtemp(join(tmpdir(),"pulse29-host-")),preview=Promise.withResolvers(),rows=[]
  let host,native,run,truth,active,touched
  const openPanel=async(mode,onEvent,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[seed,variant,seconds,rounds].join(":"),m=>{
      if(m.kind==="fixture-error"){console.error(m);return}
      if(m.kind==="fixture-pair"){run.pairs.push(m);return}
      if(m.kind==="fixture-sample"){run.samples.push(m);return}
      if(m.kind==="fixture-hint"){run.hints.push(m.text);return}
      if(m.kind==="fixture-audit"){run.audit=m;return}
      if(m.kind==="fixture-truth"){truth.resolve(m);return}
      if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
      if(m.kind==="follow-started"){run.origin=m.origin;run.source=m.source}
      if(m.kind==="follow-flash"){
        if(m.source!==run.source){run.foreign++;return}
        const {id,source,...s}=m;run.events.push({...s,received:now()})
      }
      return onEvent(m)
    },signal)
    return {...native,send:m=>{
      if(m.kind==="follow-flash-info"){if(!active)run.late++;run.feedback.push({at:now(),ordinal:m.ordinal,text:m.text});if(run.feedback.length===2)touched.resolve()}
      if(m.kind==="follow-stop"){run.stop={reason:m.reason,text:m.text,at:now()};active=false}
      native.send(m)
    }}
  }
  host=await open(root,"fixture:flash",randomUUID(),{openPanel})
  const {ctx,agent}=host,signal=AbortSignal.timeout((seconds+5)*1000*rounds+12000)
  const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({agent,rawInput,signal})
  const query=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
  try{
    assert.equal((await cmd("uniform precise")).kind,"success");await wait(preview.promise,4200)
    for(let pass=0;pass<rounds;pass++){
      run={seed,method,variant,seconds,pass,events:[],pairs:[],samples:[],feedback:[],hints:[],foreign:0,late:0};truth=Promise.withResolvers();active=true;touched=Promise.withResolvers()
      const source=method==="roi"?"direct":method,area=method==="roi"?" area="+cfg.roi.join(","):""
      run.request=now();const opened=await cmd(`flash 红色圆形 source=${source}${area} seconds=${seconds}`);assert.equal(opened.kind,"success",opened.text);run.opened=opened.text
      run.initial=await query();if(variant===1){await wait(touched.promise,3200);await cmd("stop");assert.equal((await query()).status,"inactive")}
      run.reference=await wait(truth.promise,seconds*1000+3000);run.final=await query();run.stats=(await cmd("stats")).text
      assert.equal(run.reference.pass,pass);assert.equal(run.reference.inputs,0);assert.equal(run.reference.controls,0);assert.equal(run.audit.uia,0)
      assert.equal(run.foreign+run.late,0);assert.ok(!run.final.region&&!run.final.actionable&&!run.final.identityVerified&&!run.final.uia)
      assert.doesNotMatch(JSON.stringify(run.final),/fixture|jpeg|pid|birth|serial|width|image/i)
      if(variant===7){assert.ok(run.pairs.length);for(const p of run.pairs)assert.equal(p.mismatches+p.bad,0)}
      if(variant===0){assert.equal(run.final.status,"ended",JSON.stringify([run.final,run.stop,run.events.slice(-2)]));assert.ok(["time","budget"].includes(run.final.endedBy));assert.ok(run.final.elapsedMs<=seconds*1000+100)}
      if(source==="direct"&&variant!==1&&run.final.status==="ended"){assert.equal(run.final.route,"direct");assert.equal(run.final.scope,area?"area":"client");assert.ok(run.final.screenedFrames>=0)}
      delete run.source;rows.push(run);console.log(seed,method,variant,pass,run.final.status,run.final.reason,run.events.length,run.final.appearances,run.audit.handles,Math.round(run.audit.allocated/1048576))
    }
    await cmd("stop");assert.equal((await query()).status,"inactive");return rows
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,1200).catch(()=>native.close())}
    await wait(host.close(),4500);if(native)await wait(native.finished,3400);await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
const binary=await compile("--flash-trial")
try{
  for(const group of process.argv.slice(2)){
    if(group==="seal"){await writeFile("live-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
    const pilot=group.startsWith("pilot"),locked=pilot?null:await readFile("live-lock.json")
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    const list=group==="pair"?[[0,"direct",7],[0,"roi",7]]:pilot?[[0,"direct",0],[0,"roi",0],[1,"roi",7]]:
       group==="guard"?[[1,"direct",1],[2,"direct",2],[3,"direct",3],[4,"roi",8],[5,"roi",9],[6,"roi",10],[7,"roi",11],[8,"direct",5]]:
       group==="check"?[[0,"direct",0],[0,"roi",0],[1,"roi",9],[2,"direct",1]]:
       [0,1,2].flatMap(i=>cfg.order[(i+(group==="second"?2:0))%4].map(k=>[i,cfg.methods[k],0]))
    const index=[]
    for(const [i,method,variant] of list){
      const seed=cfg.seeds[pilot?"pilot":group]+i;assert.ok(seed);const file=`${group}-${i}-${method}.run.gz`;let bytes,data
      try{bytes=await readFile(file);data=JSON.parse(gunzipSync(bytes))}catch(e){
        if(e.code!=="ENOENT")throw e
        const rows=await trial(binary.exe,seed,variant,method,cfg.seconds,1)
        data={seed,method,rows,lock:locked?sha(locked):null};bytes=gzipSync(JSON.stringify(data));await writeFile(file,bytes,{flag:"wx"})
      }
      assert.equal(data.seed,seed);assert.equal(data.rows[0].variant,variant);assert.equal(data.lock,locked?sha(locked):null);index.push({file,seed,method,variant,hash:sha(bytes)})
    }
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    await writeFile(group+"-capture.json",JSON.stringify(index,null,1),{flag:"wx"})
  }
}finally{await binary.clear()}
