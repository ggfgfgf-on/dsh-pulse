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
const sources=["capture.mjs","plan.json","PROTOCOL.zh.md","CHECK.zh.md","../authoring/host.mjs",
  ...["index.js","bridge.js","authoring/find.js","authoring/live-follow.js","authoring/visual-tracks.js","native/PreviewPace.cs","native/FastColors.cs","native/Follow.cs","native/Studio.cs","native/Window.cs","test/TrackTrial.cs"].map(k=>"../../dsh-pulse/"+k)]
const seal=async()=>Object.fromEntries(await Promise.all(sources.map(async k=>[k,hash(await readFile(k))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
async function trial(exe,seed,index,shift,method,seconds){
  const root=await mkdtemp(join(tmpdir(),"pulse39-measure-")),preview=Promise.withResolvers(),truth=Promise.withResolvers(),four=Promise.withResolvers()
  const count=cfg.groups[index]?.count??(index===7?4:2),hz=cfg.hz,frames=[],out=[],receipts=[],rendered=[],updates=[],checks=[],hints=[],memory=[],observed=[],paints=[]
  let host,native,source,origin,last,audit,afterStop=0
  const openPanel=async(mode,onEvent,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[seed,index,+shift,seconds].join(":"),m=>{
      if(m.kind==="fixture-receipt"){receipts.push(m);return}
      if(m.kind==="fixture-render"){rendered.push(m);return}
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
      if(m.kind==="follow-colors"||m.kind==="follow-flash")throw Error("unexpected recognition route")
      if(m.kind==="follow-blobs"){
        const arrival=now();assert.equal(source,m.source);assert.ok(!m.jpeg&&!m.result&&m.blobs.length<=6)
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
  host=await open(root,"fixture:tracks",randomUUID(),{openPanel})
  const {ctx,agent}=host,signal=AbortSignal.timeout(1000*seconds+15000)
  const command=async rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
  const query=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
  try{
    const previewed=await command("uniform precise");assert.equal(previewed.kind,"success",previewed.text);await wait(preview.promise,4200)
    const raw=`follow tracks 红色方块 count=${count} fps=${hz} seconds=${seconds}`
    const request=now(),opened=await command(raw);if(index!==12)assert.equal(opened.kind,"success",opened.text);else{assert.equal(opened.kind,"error");assert.match(opened.text,/count/)}
    if(index===10){await wait(four.promise,2600);await command("stop");assert.equal((await query()).status,"inactive")}
    const reference=await wait(truth.promise,seconds*1000+3300),final=await query(),reads=await Promise.all(checks)
    assert.equal(reference.seed,seed);assert.equal(reference.controls,0);assert.equal(reference.inputs,0);assert.equal(audit.uia,0)
    assert.ok(last&&origin&&frames.length<=hz*seconds);assert.equal(afterStop,0);assert.ok(frames.every(f=>!Object.hasOwn(f,"style")&&!Object.hasOwn(f,"serial")))
    for(const q of [...reads,final]){
      assert.ok(!q.uia&&!q.actionable&&!q.identityVerified&&!q.canRecheck&&!q.region);if(q.targets?.length)assert.ok(q.ageMs<=120)
      assert.doesNotMatch(JSON.stringify(q),/jpeg|pid|birth|fixture|memory|shade|blobs|descriptor/i)
    }
    assert.ok(!final.targets?.length);if(index===10)assert.equal(out.length,4)
    const stats=(await command("stats")).text;await command("stop");assert.equal((await query()).status,"inactive")
    return {method,count,hz,seed,index,shift,seconds,request,origin,paints,frames,out,receipts,rendered,updates,observed,reference,final,readouts:reads,audit,last,afterStop,hints,memory,stats,opened:opened.text}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,1500).catch(()=>native.close())}
    await wait(host.close(),4500);if(native)await wait(native.finished,3500);await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
const binary=await compile("--track-trial")
try{
  for(const group of process.argv.slice(2)){
    if(group==="freeze"){await writeFile("check-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
    const pilot=group.startsWith("pilot"),locked=pilot?null:await readFile("check-lock.json")
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    const ids=pilot?[[1,0],[2,1],[4,2]]:group==="final"?[0,1,2].flatMap(i=>cfg.groups.map((_,j)=>[(j+i)%cfg.groups.length,i])):
      group==="guard"?cfg.controls.map(k=>[k,0]):group==="check"?[0,1,2].flatMap(i=>[[1,i],[2,i],[13,i]]):null
    assert.ok(ids);const list=[]
    for(const [index,size] of ids){
      const seed=(pilot?39000:group==="final"?39400:group==="guard"?39300:39200)+size
      const r=await trial(binary.exe,seed,index,group==="check","guarded",cfg.seconds)
      r.lock=locked?hash(locked):null;const bytes=gzipSync(JSON.stringify(r)),file=`${group}-${index}-${size}.json.gz`
      await writeFile(file,bytes,{flag:"wx"});list.push({file,index,size,seed,hash:hash(bytes)})
      console.log(group,seed,index,r.last.reason,r.frames.length,r.out.length,r.final.tracking,r.final.summary?.map(t=>[t.slot,t.visible,t.recoveries]))
    }
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    await writeFile(group+"-capture.json",JSON.stringify(list,null,1),{flag:"wx"})
  }
}finally{await binary.clear()}
