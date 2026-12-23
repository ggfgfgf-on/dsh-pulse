import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {gzipSync,gunzipSync} from "node:zlib"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const settings=JSON.parse(await readFile("plan.json")),{cases,seconds}=settings
const hash=b=>createHash("sha256").update(b).digest("hex")
const inputs=["plan.json","PROTOCOL.zh.md","capture.mjs","../authoring/host.mjs",
 ...["index.js","bridge.js","native/Follow.cs","native/Window.cs","native/Studio.cs","visual/find_targets.py","visual/live_follow.py",
 "visual/Phrase.cs","visual/SightFrame.cs","visual/compile.js","authoring/find.js","authoring/live-follow.js","test/SearchTrial.cs"].map(x=>"../../dsh-pulse/"+x)]
const seal=async()=>Object.fromEntries(await Promise.all(inputs.map(async f=>[f,hash(await readFile(f))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
async function trial(exe,seed,index,shift){
  const root=await mkdtemp(join(tmpdir(),"pulse25-")),preview=Promise.withResolvers(),record=[],hints=[]
  let host,native,stream,source
  const openPanel=async(mode,onEvent,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[seed,index,+shift,seconds].join(":"),m=>{
      if(m.kind==="fixture-hint"){hints.push([m.text,m.marks]);return}
      if(m.kind==="fixture-audit"){stream.uia=m.uia;return}
      if(m.kind==="fixture-truth"){stream.truth.resolve(m);return}
      if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
      if(m.kind==="follow-started"){stream.origin=m.origin;source=m.source}
      if(m.kind==="follow-frame"){assert.equal(m.source,source);const {source:_,id,...f}=m;stream.frames.push({...f,arrival:now()})}
      if(m.kind==="follow-error")stream.error=m.reason
      return onEvent(m)
    },signal)
    return {...native,send:m=>{
      if(m.kind==="follow-feedback"){
        assert.equal(m.source,source);const {text,source:_,id,...d}=m
        stream.out.push({...d,resultAt:now()});if(stream.out.length===4)stream.four.resolve()
        if(stream.out.length%5===1)stream.readouts.push(view())
      }
      if(m.kind==="follow-stop")stream.last=[m.reason,now(),m.text]
      native.send(m)
    }}
  }
  host=await open(root,"fixture:find",randomUUID(),{openPanel})
  const {ctx,agent}=host,signal=AbortSignal.timeout(21000)
  const command=async rawInput=>ctx.commands.find(agent,"pulse").handler({agent,rawInput,signal})
  const view=async()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
  try{
    assert.equal((await command("uniform precise")).kind,"success");await wait(preview.promise,3800)
    const phrase=index<12?cases[index][1]:"红色圆形"
    for(let pass=0;pass<(index>=12&&index<=14?2:1);pass++){
      stream={truth:Promise.withResolvers(),four:Promise.withResolvers(),frames:[],out:[],readouts:[]}
      const raw=(pass?"follow again":"follow find "+phrase)+" seconds="+seconds
      if(pass&&!record[0].final.canRecheck)throw Error("cannot recheck: "+JSON.stringify(record[0].final))
      stream.requestAt=now();const opened=await command(raw);assert.equal(opened.kind,"success",opened.text);stream.opened=opened.text
      if(index===15){await wait(stream.four.promise,2500);await command("stop");assert.equal((await view()).status,"inactive")}
      stream.reference=await wait(stream.truth.promise,seconds*1000+2300);stream.final=await view()
      assert.equal(stream.reference.inputs,0);assert.equal(stream.reference.controls,0);assert.equal(stream.uia,0)
      assert.ok(stream.frames.every(z=>z.state==="visual"&&z.box===null)&&stream.frames.length<=seconds*12)
      stream.readouts=await Promise.all(stream.readouts)
      for(const m of [...stream.readouts,stream.final]){
        assert.ok(!m.region&&!m.identityVerified&&!m.actionable&&!m.uia);assert.doesNotMatch(JSON.stringify(m),/保存|memory|jpeg|pid|birth|fixture/)
        if(m.targets?.length)assert.ok(m.ageMs<=120)
      }
      assert.ok(!stream.final.targets?.length);delete stream.truth;delete stream.four
      record.push(stream)
    }
    await command("stop");assert.equal((await command("follow again")).kind,"error")
    return {seed,index,shift,phrase,record,hints,revoked:true}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,1550).catch(()=>native.close())}
    await wait(host.close(),4500);if(native)await wait(native.finished,3000)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
const binary=await compile("--search-trial")
try{
  for(const name of process.argv.slice(2)){
    if(name==="seal"){await writeFile("live-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
    const pilot=name.startsWith("pilot"),echo=name==="echo",locked=pilot?null:await readFile("live-lock.json")
    if(locked)assert.deepEqual(JSON.parse(locked),await seal())
    const runs=[],indices=pilot?[0,1,8,9,11,12]:echo?[12,13,14,15]:cases.map((_,i)=>i)
    for(const i of indices){
      const seed=(echo?256410:pilot?settings.groups.pilot:settings.groups[name])+i;assert.ok(seed)
      const file=name+"-"+i+".run.gz";let raw,row
      try{raw=await readFile(file);row=JSON.parse(gunzipSync(raw))}catch(e){
        if(e.code!=="ENOENT")throw e
        row=await trial(binary.exe,seed,i,name==="second");row.lock=locked?hash(locked):null
        raw=gzipSync(JSON.stringify(row));await writeFile(file,raw,{flag:"wx"})
      }
      assert.equal(row.lock,locked?hash(locked):null);assert.equal(row.seed,seed)
      const result=row.record.map(r=>[r.frames.length,r.out.length,r.final.reason??r.final.status,r.final.paused??0])
      runs.push({file,hash:hash(raw),seed,index:i,result});console.log(name,i,result)
    }
    if(locked)assert.deepEqual(JSON.parse(locked),await seal())
    await writeFile(name+"-capture.json",JSON.stringify(runs,null,2),{flag:"wx"})
  }
}finally{await binary.clear()}
