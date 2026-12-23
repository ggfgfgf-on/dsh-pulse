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
const hash=b=>createHash("sha256").update(b).digest("hex")
const sources=["capture.mjs","plan.json","PROTOCOL.zh.md","score.py","../authoring/host.mjs",
  ...["index.js","bridge.js","authoring/find.js","authoring/live-follow.js","native/PreviewPace.cs","native/FastColors.cs","native/Follow.cs","native/Studio.cs","native/Window.cs","test/PaceTrial.cs"].map(k=>"../../dsh-pulse/"+k)]
const seal=async()=>Object.fromEntries(await Promise.all(sources.map(async k=>[k,hash(await readFile(k))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
async function trial(exe,seed,index,shift,method,seconds){
  const root=await mkdtemp(join(tmpdir(),"pulse27-measure-")),preview=Promise.withResolvers(),truth=Promise.withResolvers(),four=Promise.withResolvers()
  const hz=method==="auto"?60:Number(method.slice(5)),frames=[],out=[],updates=[],checks=[],hints=[],memory=[],observed=[],paints=[]
  let host,native,source,origin,last,audit,afterStop=0
  const openPanel=async(mode,onEvent,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[seed,index,+shift,seconds].join(":"),m=>{
      if(m.kind==="fixture-paint"){paints.push([m.acquired,m.serial]);return}
      if(m.kind==="fixture-memory"){memory.push(m);return}
      if(m.kind==="fixture-hint"){if(hints.length<8||m.text.includes("结束")||m.text.includes("断流"))hints.push(m.text);return}
      if(m.kind==="fixture-audit"){audit=m;return}
      if(m.kind==="fixture-truth"){truth.resolve(m);return}
      if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
      if(m.kind==="follow-started"){origin=m.origin;source=m.source}
      if(m.kind==="observe"&&origin)observed.push(m.acquired)
      if(m.kind==="follow-replace"&&m.source===source)updates.push(m.acquired)
      if(m.kind==="follow-frame")throw Error("unexpected bitmap")
      if(m.kind==="follow-colors"){
        const arrival=now();assert.equal(source,m.source);assert.ok(!m.jpeg&&!m.box&&m.result.targets.length===2)
        assert.equal(!!m.policy,method==="auto");const {source:_,id,...d}=m;frames.push({...d,arrival})
      }
      return onEvent(m)
    },signal)
    return {...native,send:m=>{
      if(m.kind==="follow-feedback"){
        const sent=now();assert.equal(m.source,source);if(last)afterStop++
        out.push({n:m.ordinal,at:m.acquired,sent,targets:m.targets});if(out.length===4)four.resolve()
        if(out.length===1||out.length%15===0)checks.push(query())
      }
      if(m.kind==="follow-stop")last={reason:m.reason,at:now(),text:m.text}
      native.send(m)
    }}
  }
  host=await open(root,"fixture:adaptive",randomUUID(),{openPanel})
  const {ctx,agent}=host,signal=AbortSignal.timeout(1000*seconds+15000)
  const command=async rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
  const query=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
  try{
    assert.equal((await command("uniform precise")).kind,"success");await wait(preview.promise,4200)
    const raw=`follow fast 红色圆形、蓝色方块 fps=${method==="auto"?"auto":hz} seconds=${seconds}`
    const request=now(),opened=await command(raw);assert.equal(opened.kind,"success",opened.text)
    if(index===7){await wait(four.promise,2600);await command("stop");assert.equal((await query()).status,"inactive")}
    const reference=await wait(truth.promise,seconds*1000+3300),final=await query(),reads=await Promise.all(checks)
    assert.equal(reference.seed,seed);assert.equal(reference.controls,0);assert.equal(reference.inputs,0);assert.equal(audit.uia,0)
    assert.ok(last&&origin&&frames.length<=hz*seconds);assert.equal(afterStop,0)
    for(const q of [...reads,final]){
      assert.ok(!q.uia&&!q.actionable&&!q.identityVerified&&!q.canRecheck&&!q.region);if(q.targets?.length)assert.ok(q.ageMs<=120)
      assert.doesNotMatch(JSON.stringify(q),/jpeg|pid|birth|fixture|memory/i)
    }
    assert.ok(!final.targets?.length);if(index===7)assert.equal(out.length,4)
    const stats=(await command("stats")).text;await command("stop");assert.equal((await query()).status,"inactive")
    return {method,hz,seed,index,shift,seconds,request,origin,paints,frames,out,updates,observed,reference,final,readouts:reads,audit,last,afterStop,hints,memory,stats,opened:opened.text}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,1500).catch(()=>native.close())}
    await wait(host.close(),4500);if(native)await wait(native.finished,3500);await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
const binary=await compile("--pace-trial")
try{
  for(const group of process.argv.slice(2)){
    if(group==="seal"){await writeFile("live-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
    const pilot=group.startsWith("pilot"),locked=pilot?null:await readFile("live-lock.json");if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    const runs=[],ids=group==="pilotC"?[[1,2],[4,2]]:group==="pilotB"?[[4,1],[4,2],[8,2]]:pilot?[[0,2],[1,2],[4,2],[2,2]]:group==="guard"?[[4,1],[4,2],[5,2],[6,2],[7,2],[8,2]]:group==="long"?[[0,2]]:
      [0,1,2,3].flatMap(i=>cfg.order[(i+(group==="second"?1:0))%4].map(m=>[i,m]))
    for(const [index,mode] of ids){
      const method=cfg.methods[mode],seed=cfg.groups[pilot?"pilot":group]+index,seconds=group==="long"?cfg.longSeconds:cfg.seconds
      assert.ok(seed);const file=`${group}-${index}-${method}.run.gz`;let buf,row
      try{buf=await readFile(file);row=JSON.parse(gunzipSync(buf))}catch(e){
        if(e.code!=="ENOENT")throw e
        row=await trial(binary.exe,seed,index,group==="second",method,seconds);row.lock=locked?hash(locked):null
        buf=gzipSync(JSON.stringify(row));await writeFile(file,buf,{flag:"wx"})
      }
      assert.equal(row.seed,seed);assert.equal(row.method,method);assert.equal(row.lock,locked?hash(locked):null)
      const item={file,index,method,seed,frames:row.frames.length,feedback:row.out.length,reason:row.last.reason,hash:hash(buf)}
      runs.push(item);console.log(group,index,method,item.frames,item.feedback,item.reason,Math.round(row.out[0]?.sent-row.request),row.final.paceCounts,row.final.loadLimited)
    }
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    await writeFile(group+"-capture.json",JSON.stringify(runs,null,2),{flag:"wx"})
  }
}finally{await binary.clear()}
