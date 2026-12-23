import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {basename,join} from "node:path"
import {roster} from "./reader.mjs"
import {pathToFileURL} from "node:url"
import {tmpdir} from "node:os"
import {gzipSync,gunzipSync} from "node:zlib"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const cfg=JSON.parse(await readFile("plan.json"))
const sha=b=>createHash("sha256").update(b).digest("hex")
const methods=cfg.methods
const sources=["plan.json","PROTOCOL.zh.md","capture.mjs","previous-cases.json","reader.mjs","CHECK.zh.md","../authoring/host.mjs",
  ...["index.js","bridge.js","authoring/context-policy.js","authoring/context-policy.json","authoring/policy-choice.js","authoring/policy-fit.json","authoring/reaction.js","authoring/identity-memory.js","authoring/sense/hub.js","authoring/tool.js","authoring/sense/structured.js","authoring/motion-journal.js","native/Storyboard.cs","authoring/stage-memory.js","authoring/review-budget.js","authoring/rules.js","authoring/flash.js","authoring/live-follow.js","authoring/find.js","authoring/patterns.js","native/Exemplar.cs",
    "native/Studio.cs","native/TextureGuard.cs","native/Follow.cs","native/Window.cs","native/FlashRun.cs","native/FlashCamera.cs","native/PatchDelta.cs","native/StagingRead.cs","native/FastColors.cs",
    "test/AssociationTrial.cs","test/WindowCheck.cs"].map(p=>"../../dsh-pulse/"+p)]
const seal=async()=>Object.fromEntries(await Promise.all(sources.map(async n=>[n,sha(await readFile(n))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
const workspace="fixture:association"
async function collect(exe,root,variant,labels){
  const picks=labels.map(()=>Promise.withResolvers());let host,native,which=0
  const openPanel=async(mode,emit,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},"960:540:37000:"+variant,m=>{
      if(m.kind==="follow-selection"&&m.region&&which<picks.length)picks[which++].resolve(m.pickId)
      return emit(m)
    },signal);return native
  }
  try{
    host=await open(root,workspace,randomUUID(),{openPanel})
    const {agent,ctx}=host,signal=AbortSignal.timeout(14000)
    const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
    const call=args=>ctx.tools.get("pulse_rule",agent).execute(args,{agent,signal})
    assert.equal((await cmd("uniform precise")).kind,"success")
    const pickIds=[]
    for(const [i,name]of labels.entries()){
      pickIds.push(await wait(picks[i].promise,3400));const saved=await cmd("learn "+name+(["diamond","gate","plain"].includes(name)?"":" detail"))
      assert.equal(saved.kind,name==="plain"?"error":"success",saved.text);if(name==="plain")assert.match(saved.text,/深浅|纹理/)
    }
    const list=await call({action:"list"});assert.ok(!JSON.stringify(list).includes("bits"))
    assert.equal((await cmd("learn duplicate")).kind,"error");return {keys:list.patterns,details:list.detailedPatterns,pickIds}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,500).catch(()=>native.close())}
    if(host)await wait(host.close(),4000);if(native)await wait(native.finished,3400)
  }
}
async function train(exe,root){
  const picks=[];let last
  for(const [i,labels]of [["badge","diamond","gate","plain"],["opening"],["mid"],["other"]].entries()){
    last=await collect(exe,root,20+i,labels);picks.push(last.pickIds)
  }
  assert.deepEqual(last.keys.map(x=>x.split("@")[0]),["badge","diamond","gate","mid","opening","other"])
  assert.deepEqual(last.details,[last.keys[0],...last.keys.slice(3)]);return {pickIds:picks,keys:last.keys,selected:6,explicitDetail:true,flatRejected:true}
}
async function adopt(call,id,rule){
  const draft=await call({action:"draft",id,base:"new",rule})
  const frame=(ms,state,stage)=>({ms,state,quality:"ok",...(rule.pattern.adaptive?{grade:state==="present"?"strong":"other"}:{stage})})
  const frames=[frame(0,"absent",0),frame(12,"ambiguous",1),frame(50,"ambiguous",2),frame(106,"present",3),frame(118,"present",3)]
  if(rule.pattern.stages?.firstFrames===2)frames.splice(2,0,frame(25,"ambiguous",1))
  const quiet=[frame(0,"present",3),frame(20,"present",3)]
  if(rule.association)for(const seq of [frames,quiet])for(const [i,f]of seq.entries()){
    f.travel=!f.stage?"none":i===1?"start":"hold"
    if(rule.association==="record")f.evidence=i===1?"bound":f.stage?"same":"idle"
  }
  const tested=await call({action:"test",id:draft.id,base:draft.tag,rev:1,tests:[{frames,expected:[frames.length]},{frames:quiet,expected:[]}]})
  assert.ok(tested.passed);return call({action:"activate",id:draft.id,base:tested.tag,rev:1})
}
async function trial(exe,root,keys,seed,size,method,variant){
  const preview=Promise.withResolvers(),done=Promise.withResolvers(),first=Promise.withResolvers()
  const [w,h]=variant===5?[960,720]:cfg.sizes[size],radius=cfg.radius
  const refs=keys.slice(1,3)
  const rule={target:"示范图案",source:"rapid",pattern:{sample:keys[0],radius,refs}}
  rule.pattern.evidence="both"
  assert.ok(methods.includes(method))
  rule.pattern.stages={...cfg.stages,samples:[keys[4],keys[3]],alternatives:[keys[5]]}
  if(method!=="fixed")rule.association=method
  const log={seed,method,w,h,size,variant,rule,events:[],samples:[],notices:[],other:0,errors:[],late:0}
  const publicRecords=[];log.records=publicRecords;let owner,unregister
  let native,host,identity,active=false
  const openPanel=async(mode,emit,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[w,h,seed,variant,basename(root)].join(":"),m=>{
      if(m.kind==="test-owner"){owner=m.owner;return}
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
        log.notices.push({seq:m.reaction,ordinal:m.ordinal,at:now(),route:m.decision??null});first.resolve()
        // This test-only adapter can notify only the anonymous pipe of our own child.
        m={...m,testAcquired:log.events[m.ordinal-1].acquired}
      }
      native.send(m)
    }}
  }
  try{
    host=await open(root,workspace,randomUUID(),{openPanel})
    const {agent,ctx}=host,signal=AbortSignal.timeout(17500)
    const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
    const call=args=>ctx.tools.get("pulse_rule",agent).execute(args,{agent,signal})
    const report=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
    assert.deepEqual((await call({action:"list"})).patterns,keys);log.reused=true
    assert.match((await call({action:"list"})).guide,/association:motion/)
    const entry=await adopt(call,`run${seed}_${method}_${variant}`,rule);assert.ok(entry.command)
    assert.equal((await cmd("uniform precise")).kind,"success");await wait(preview.promise,4600)
    assert.ok(owner?.pid&&owner?.window)
    if(method==="record")unregister=ctx.get("pulseObservations").registerReader(roster(root,owner,variant,publicRecords))
    const suffix=method==="record"?" api roster":""
    active=true;log.request=now();const result=await cmd(entry.command.slice(7)+suffix+" seconds="+cfg.seconds)
    if(result.kind!=="success"){log.unavailable=result.text;console.log("unavailable",w,method,result.text,log.errors);return log}
    log.initial=await report();assert.ok(log.initial.frames>=1);assert.equal(log.initial.status,"watching")
    if([1,2,3,6].includes(variant)){
      await wait(first.promise,3200);log.revoke=now()
      if(variant===1)await cmd("stop")
      else if(variant===2)await call({action:"disable",id:entry.id,base:entry.tag})
      else if(variant===6)unregister()
      else{assert.equal((await cmd("forget "+keys[4])).kind,"success");assert.equal((await cmd(entry.command.slice(7))).kind,"error")}
      log.after=(await report()).status;assert.equal(log.after,"inactive")
    }
    log.truth=await wait(done.promise,9500);log.final=await report();log.stats=(await cmd("stats")).text
    assert.equal(log.truth.inputs+log.truth.controls+log.cpu.users+log.other+log.late,0)
    assert.ok(!log.final.region&&!log.final.identityVerified&&!log.final.actionable&&!log.final.uia)
    if(![1,2,3,6].includes(variant)){assert.equal(log.final.rule.triggers,log.notices.length)}
    console.log(seed,method,w,variant,log.events.length,log.notices.length,log.truth.receipts.filter(q=>q.result==="marked").length,log.samples.filter(p=>!p.valid).length,log.minimum,log.final.status,log.final.reason)
    return log
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,800).catch(()=>native.close())}
    if(host)await wait(host.close(),4000);if(native)await wait(native.finished,3400)
  }
}
export {train,trial,seal,sha}
async function main(){
  const binary=await compile("--association-trial"),root=await mkdtemp(join(tmpdir(),"pulse38-stages-"))
  try{
    const training=await train(binary.exe,root);console.log("learned",training.selected,"flat rejected",training.flatRejected)
    for(const group of process.argv.slice(2)){
      if(group==="seal"){await writeFile("verified-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
      const pilot=group.startsWith("pilot"),locked=pilot?null:await readFile("verified-lock.json")
      if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
      const list=pilot?[[0,"record",13],[2,"record",14]]:
        group==="vguard"?[[0,"record",1],[0,"record",2],[0,"record",4],[0,"record",5],[0,"record",6],[0,"record",3]]:
        [0,1,2].flatMap(i=>methods.map((_,j)=>[i,methods[(i+["vfixed","vmove","vhide"].indexOf(group)+(group==="vmove"?methods.length-j:j))%methods.length],({vfixed:0,vmove:13,vhide:14})[group]]))
      await writeFile(group+"-training.json",JSON.stringify(training,null,1),{flag:"wx"})
      const index=[]
      for(const [size,method,variant]of list){
        const seed=(pilot?38050:({vfixed:38600,vmove:38700,vhide:38800,vguard:38900})[group])+size,file=`${group}-${size}-${method}-${variant}.run.gz`
        const run=await trial(binary.exe,root,training.keys,seed,size,method,variant)
        const data={seed,method,size,variant,lock:locked?sha(locked):null,run}
        const bytes=gzipSync(JSON.stringify(data));await writeFile(file,bytes,{flag:"wx"});index.push({file,seed,method,size,variant,hash:sha(bytes)})
      }
      if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
      await writeFile(group+"-capture.json",JSON.stringify(index,null,1),{flag:"wx"})
    }
  }finally{await binary.clear();await rm(root,{recursive:true,force:true,maxRetries:4})}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main()
