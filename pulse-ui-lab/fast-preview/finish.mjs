import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {gzipSync,gunzipSync} from "node:zlib"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const cfg=JSON.parse(await readFile("plan.json")),{methods,cases,seconds}=cfg
const hash=b=>createHash("sha256").update(b).digest("hex")
const inputs=["plan.json","PROTOCOL.zh.md","finish.mjs","score.py","../authoring/host.mjs",
 ...["index.js","bridge.js","native/Follow.cs","native/Studio.cs","native/Window.cs","native/FastColors.cs","native/Storyboard.cs",
    "authoring/find.js","authoring/live-follow.js","visual/find_targets.py","visual/live_follow.py","test/RateTrial.cs"].map(x=>"../../dsh-pulse/"+x)]
const seal=async()=>Object.fromEntries(await Promise.all(inputs.map(async f=>[f,hash(await readFile(f))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
async function trial(exe,seed,index,shift,method){
  const root=await mkdtemp(join(tmpdir(),"pulse26-rate-")),preview=Promise.withResolvers(),truth=Promise.withResolvers(),four=Promise.withResolvers()
  const frames=[],out=[],observed=[],readouts=[],hints=[],updates=[]
  let host,native,source,origin,last,audit,done=false,cut,afterStop=0
  const nativeMode=method.startsWith("fast"),hz=Number(method.slice(4)),kind=[0,1,2,3,6,7,17,18][index]
  const openPanel=async(mode,onEvent,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[seed,kind,+shift,seconds].join(":"),m=>{
      if(m.kind==="fixture-hint"){if(hints.length<7||!m.marks)hints.push([m.text,m.marks]);return}
      if(m.kind==="fixture-audit"){audit=m;return}
      if(m.kind==="fixture-truth"){truth.resolve(m);return}
      if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
      if(m.kind==="follow-started"){origin=m.origin;source=m.source}
      if(m.kind==="observe"&&origin)observed.push(m.acquired)
      if(m.kind==="follow-replace"&&m.source===source)updates.push(m.acquired)
      if(m.kind==="follow-frame"||m.kind==="follow-colors"){
        const arrival=now();assert.equal(source,m.source);assert.equal(nativeMode,m.kind==="follow-colors")
        if(nativeMode){assert.ok(!m.jpeg&&!m.box);assert.ok(m.result.targets.length)}
        else{assert.equal(m.state,"visual");assert.equal(m.box,null)}
        const {source:_,id,...body}=m;frames.push({...body,arrival})
      }
      return onEvent(m)
    },signal)
    return {...native,send:m=>{
      if(m.kind==="follow-feedback"){
        const resultAt=now();assert.equal(m.source,source);const {text,source:_,id,...v}=m
        if(done)afterStop++;out.push({...v,resultAt});if(out.length===4)four.resolve()
        if(out.length===1||out.length%11===0)readouts.push(view())
      }
      if(m.kind==="follow-stop"){done=true;last={reason:m.reason,at:now(),text:m.text}}
      native.send(m)
    }}
  }
  host=await open(root,"fixture:rates",randomUUID(),{openPanel})
  const {ctx,agent}=host,signal=AbortSignal.timeout(18000)
  const command=async rawInput=>ctx.commands.find(agent,"pulse").handler({agent,rawInput,signal})
  const view=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
  try{
    const prompt=await command("uniform precise");assert.equal(prompt.kind,"success");await wait(preview.promise,3800)
    const description=cases[index][1]
    const raw="follow "+(nativeMode?"fast ":"find ")+description+(nativeMode?" fps="+hz:"")+" seconds="+seconds
    const requestAt=now();const opened=await command(raw);assert.equal(opened.kind,"success",opened.text)
    if(index===6){await wait(four.promise,2500);cut=out.length;await command("stop");assert.equal((await view()).status,"inactive")}
    const reference=await wait(truth.promise,seconds*1000+2400);const final=await view(),checks=await Promise.all(readouts)
    assert.equal(reference.seed,seed);assert.equal(reference.inputs,0);assert.equal(reference.controls,0);assert.equal(audit.uia,0)
    assert.equal(afterStop,0);assert.ok(last&&origin&&frames.length<=seconds*hz);if(cut)assert.equal(cut,out.length)
    for(const q of [...checks,final]){
      assert.ok(!q.uia&&!q.region&&!q.actionable&&!q.identityVerified&&!q.canRecheck||!nativeMode&&!q.uia&&!q.actionable&&!q.identityVerified)
      assert.doesNotMatch(JSON.stringify(q),/jpeg|fixture|birth|pid|memory|dsh[.]record/i);if(q.targets?.length)assert.ok(q.ageMs<=120)
    }
    assert.ok(!final.targets?.length);const stats=(await command("stats")).text
    if(nativeMode&&index<3){
      assert.ok(updates.length<=hz*seconds);assert.match(stats,/反馈 [0-9]+\/[0-9]+ 帧/);assert.match(stats,/号可见/);assert.match(last.text,/恢复常规预览/)
      assert.equal(final.feedbackHz,Math.round(out.length*10/seconds)/10)
    }
    if(index===7)assert.match(last.text,/调低帧率/)
    await command("stop");assert.equal((await view()).status,"inactive")
    return {seed,index,shift,method,hz,requestAt,origin,frames,out,observed,updates,reference,audit,last,final,hints,checks,afterStop,stats,opened:opened.text}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,1500).catch(()=>native.close())}
    await wait(host.close(),4500);if(native)await wait(native.finished,3000)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
const binary=await compile("--rate-trial")
try{
  for(const group of process.argv.slice(2)){
    if(group==="seal"){await writeFile("finish-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
    assert.equal(group,"finish");const start=265000,lock=await readFile("finish-lock.json");assert.deepEqual(JSON.parse(lock),await seal())
    const line=[[0,0],[0,1],[0,2],[0,3],[1,3],[2,2],[3,3],[4,2],[5,2],[6,3],[7,3]]
    const index=[]
    for(const [scene,id]of line){
      const method=methods[id],seed=start+scene,file=`${group}-${scene}-${method}.run.gz`;let raw,row
      try{raw=await readFile(file);row=JSON.parse(gunzipSync(raw))}catch(e){
        if(e.code!=="ENOENT")throw e
        row=await trial(binary.exe,seed,scene,true,method);row.lock=lock?hash(lock):null
        raw=gzipSync(JSON.stringify(row));await writeFile(file,raw,{flag:"wx"})
      }
      assert.equal(row.seed,seed);assert.equal(row.method,method);assert.equal(row.lock,lock?hash(lock):null)
      const info={file,seed,scene,method,hash:hash(raw),inputs:row.frames.length,output:row.out.length,reason:row.last.reason}
      index.push(info);console.log(group,scene,method,info.inputs,info.output,info.reason,Math.round(row.out[0]?.resultAt-row.requestAt),row.final.paused)
    }
    if(lock)assert.deepEqual(await seal(),JSON.parse(lock))
    await writeFile(group+"-capture.json",JSON.stringify(index,null,2),{flag:"wx"})
  }
}finally{await binary.clear()}
