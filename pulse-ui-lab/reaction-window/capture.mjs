import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {join} from "node:path"
import {pathToFileURL} from "node:url"
import {tmpdir} from "node:os"
import {gzipSync,gunzipSync} from "node:zlib"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const cfg=JSON.parse(await readFile("plan.json"))
const sha=b=>createHash("sha256").update(b).digest("hex")
const sources=["plan.json","PROTOCOL.zh.md","capture.mjs","../authoring/host.mjs",
  ...["index.js","bridge.js","authoring/reaction.js","authoring/rules.js","authoring/flash.js","authoring/live-follow.js","authoring/find.js",
    "native/Studio.cs","native/Follow.cs","native/Window.cs","native/FlashRun.cs","native/FlashCamera.cs","native/PatchDelta.cs","native/StagingRead.cs","native/FastColors.cs",
    "test/ReactTrial.cs","test/WindowCheck.cs"].map(p=>"../../dsh-pulse/"+p)]
const seal=async()=>Object.fromEntries(await Promise.all(sources.map(async n=>[n,sha(await readFile(n))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
async function adopt(call,rule){
  const draft=await call({action:"draft",id:"watch",base:"new",rule})
  const frames=["absent","present","present","absent","absent"].map((state,i)=>({state,ms:i*20}))
  const yes=rule.when==="clear"?4:rule.confirmFrames===2?3:2
  const tested=await call({action:"test",id:draft.id,base:draft.tag,rev:1,tests:[{frames,expected:[yes]},{frames:frames.slice(1,3),expected:[]}]})
  assert.ok(tested.passed);return call({action:"activate",id:draft.id,base:tested.tag,rev:1})
}
async function trial(exe,seed,size,method,variant){
  const root=await mkdtemp(join(tmpdir(),"pulse30-window-")),preview=Promise.withResolvers(),done=Promise.withResolvers(),first=Promise.withResolvers()
  const [w,h]=cfg.sizes[size],crop=method==="crop"||method==="quickCrop",source=method==="rapid"||method==="quickCrop"?"rapid":"direct"
  const rule={target:variant===4?"画面变化":"红色方块",source,...(crop?{area:cfg.area}:{}),...(variant===4?{changePct:3}:{}),
    ...(variant===5?{confirmFrames:2}:{}),...(variant===6?{cooldownMs:700}:{}),...(variant===7?{when:"clear"}:{})}
  const log={seed,method,w,h,size,variant,rule,events:[],samples:[],notices:[],other:0,errors:[],late:0}
  let native,host,identity,active=false
  const openPanel=async(mode,emit,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[w,h,seed,variant].join(":"),m=>{
      if(m.kind==="test-pixel"){log.samples.push(m);return}
      if(m.kind==="test-drain"){log.drain=m;return}
      if(m.kind==="test-cpu"){log.cpu=m;return}
      if(m.kind==="test-truth"){done.resolve(m);return}
      if(m.kind==="test-failure"){log.errors.push(m);return}
      if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
      if(m.kind==="follow-started"){log.origin=m.origin;log.minimum=m.minimum??null;identity=m.source}
      if(m.kind==="follow-flash"){
        if(m.source!==identity){log.other++;return}
        const {id,source,...rest}=m;log.events.push({...rest,received:now()})
      }
      return emit(m)
    },signal)
    return {...native,send:m=>{
      if(m.kind==="follow-stop"){active=false;log.stop={reason:m.reason,at:now()}}
      if(m.kind==="follow-flash-info"&&m.reaction){
        if(!active||m.source!==identity)log.late++
        log.notices.push({seq:m.reaction,ordinal:m.ordinal,at:now()});first.resolve()
        // This test-only adapter can notify only the anonymous pipe of our own child.
        if(variant!==7)m={...m,testAcquired:log.events[m.ordinal-1].acquired}
      }
      native.send(m)
    }}
  }
  try{
    host=await open(root,"fixture:react",randomUUID(),{openPanel})
    const {agent,ctx}=host,signal=AbortSignal.timeout(17500)
    const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
    const call=args=>ctx.tools.get("pulse_rule",agent).execute(args,{agent,signal})
    const report=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
    const entry=await adopt(call,rule);assert.ok(entry.command)
    assert.equal((await cmd("uniform precise")).kind,"success");await wait(preview.promise,4600)
    active=true;log.request=now();const result=await cmd(entry.command.slice(7)+" seconds="+cfg.seconds)
    if(result.kind!=="success"){log.unavailable=result.text;console.log("unavailable",w,method,result.text,log.errors);return log}
    log.initial=await report();assert.ok(log.initial.frames>=1);assert.equal(log.initial.status,"watching")
    if(variant===1||variant===2){
      await wait(first.promise,3200);log.revoke=now()
      if(variant===1)await cmd("stop");else await call({action:"disable",id:entry.id,base:entry.tag})
      log.after=(await report()).status;assert.equal(log.after,"inactive")
    }
    log.truth=await wait(done.promise,9500);log.final=await report();log.stats=(await cmd("stats")).text
    assert.equal(log.truth.inputs+log.truth.controls+log.cpu.users+log.other+log.late,0)
    assert.ok(!log.final.region&&!log.final.identityVerified&&!log.final.actionable&&!log.final.uia)
    if(variant!==1&&variant!==2){assert.equal(log.final.rule.triggers,log.notices.length)}
    console.log(seed,method,w,variant,log.events.length,log.notices.length,log.truth.receipts.filter(q=>q.result==="marked").length,log.samples.filter(p=>!p.valid).length,log.minimum,log.final.status,log.final.reason)
    return log
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,800).catch(()=>native.close())}
    if(host)await wait(host.close(),4000);if(native)await wait(native.finished,3400);await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
export {trial,seal,sha}
async function main(){
  const binary=await compile("--react-trial")
try{
  for(const group of process.argv.slice(2)){
    if(group==="seal"){await writeFile("live-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
    const pilot=group.startsWith("pilot"),locked=pilot?null:await readFile("live-lock.json")
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    const list=group==="pilotLarge"?[[3,"rapid",0],[3,"crop",0],[2,"quickCrop",0],[1,"direct",0]]:pilot?[[0,"direct",0],[0,"rapid",0],[3,"crop",0],[3,"rapid",0]]:
      group==="guard"?[[0,"direct",1],[0,"crop",2],[0,"crop",3],[0,"crop",4],[0,"direct",5],[0,"direct",6],[0,"direct",7]]:
      [0,1,2,3].flatMap(i=>cfg.order[(i+(group==="second"?2:0))%4].map(k=>[i,cfg.methods[k],0]))
    const index=[]
    for(const [size,method,variant] of list){
      const seed=cfg.seeds[pilot?"pilot":group]+size;assert.ok(seed);const file=`${group}-${size}-${method}-${variant}.run.gz`;let data,bytes
      try{bytes=await readFile(file);data=JSON.parse(gunzipSync(bytes))}catch(e){
        if(e.code!=="ENOENT")throw e
        data={seed,method,size,variant,lock:locked?sha(locked):null,run:await trial(binary.exe,seed,size,method,variant)}
        bytes=gzipSync(JSON.stringify(data));await writeFile(file,bytes,{flag:"wx"})
      }
      assert.equal(data.seed,seed);assert.equal(data.lock,locked?sha(locked):null);assert.equal(data.method,method);assert.equal(data.variant,variant)
      index.push({file,seed,method,size,variant,hash:sha(bytes)})
    }
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    await writeFile(group+"-capture.json",JSON.stringify(index,null,1),{flag:"wx"})
  }
}finally{await binary.clear()}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main()
