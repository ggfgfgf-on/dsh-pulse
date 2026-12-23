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
const fitted=JSON.parse(await readFile("choices.json")),methods=Object.keys(fitted.strategies)
for(const [name,digest]of [["plan.json",fitted.plan],["fit.mjs",fitted.fit],["PROTOCOL.zh.md",fitted.protocol],["../../dsh-pulse/authoring/context-policy.json",fitted.model]])assert.equal(sha(await readFile(name)),digest,name)
const sources=["plan.json","fit.mjs","choices.json","history.json","PROTOCOL.zh.md","capture.mjs","../authoring/host.mjs",
  ...["index.js","bridge.js","authoring/context-policy.js","authoring/context-policy.json","authoring/policy-choice.js","authoring/policy-fit.json","authoring/reaction.js","authoring/review-budget.js","authoring/rules.js","authoring/flash.js","authoring/live-follow.js","authoring/find.js","authoring/patterns.js","native/Exemplar.cs",
    "native/Studio.cs","native/TextureGuard.cs","native/Follow.cs","native/Window.cs","native/FlashRun.cs","native/FlashCamera.cs","native/PatchDelta.cs","native/StagingRead.cs","native/FastColors.cs",
    "test/ContextTrial.cs","test/WindowCheck.cs"].map(p=>"../../dsh-pulse/"+p)]
const seal=async()=>Object.fromEntries(await Promise.all(sources.map(async n=>[n,sha(await readFile(n))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
const workspace="fixture:context"
async function train(exe,root){
  const picks=Array.from({length:4},()=>Promise.withResolvers());let host,native,which=0
  const openPanel=async(mode,emit,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},"960:540:36000:20",m=>{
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
    for(const [i,name] of ["badge","diamond","gate","plain"].entries()){
      pickIds.push(await wait(picks[i].promise,3400));const saved=await cmd("learn "+name+(i===0?" detail":""))
      assert.equal(saved.kind,i===3?"error":"success",saved.text)
      if(i===3)assert.match(saved.text,/深浅|纹理/)
    }
    const list=await call({action:"list"});assert.equal(list.patterns.length,3);assert.ok(!JSON.stringify(list).includes("bits"))
    assert.deepEqual(list.detailedPatterns,[list.patterns[0]])
    assert.equal((await cmd("learn duplicate")).kind,"error")
    assert.deepEqual(pickIds,[1,2,3,4]);return {pickIds,flatRejected:true,selected:3,explicitDetail:true,keys:list.patterns}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,500).catch(()=>native.close())}
    if(host)await wait(host.close(),4000);if(native)await wait(native.finished,3400)
  }
}
async function adopt(call,id,rule){
  const draft=await call({action:"draft",id,base:"new",rule})
  const frame=(ms,state)=>({ms,state,quality:"ok",...(rule.pattern.adaptive?{grade:state==="present"?"strong":"other"}:{})})
  const frames=[frame(0,"absent"),frame(20,"present"),frame(40,"present")]
  const quiet=[frame(0,"present"),frame(20,"present")]
  const tested=await call({action:"test",id:draft.id,base:draft.tag,rev:1,tests:[{frames,expected:rule.pattern.review||rule.pattern.adaptive?[3]:[2]},{frames:quiet,expected:[]}]})
  assert.ok(tested.passed);return call({action:"activate",id:draft.id,base:tested.tag,rev:1})
}
async function trial(exe,root,keys,seed,size,method,variant){
  const preview=Promise.withResolvers(),done=Promise.withResolvers(),first=Promise.withResolvers()
  const [w,h]=variant===5?[960,720]:cfg.sizes[size],radius=cfg.radius
  const refs=keys.slice(1,3)
  const rule={target:"示范图案",source:"rapid",pattern:{sample:keys[0],radius,refs}}
  rule.pattern.evidence="both"
  const settings=fitted.strategies[method];assert.ok(Object.hasOwn(fitted.strategies,method))
  if(settings)rule.pattern[settings.budgetMs?"adaptive":"review"]=settings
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
    log.recommended=[]
    for(const [profile,alias]of Object.entries(fitted.aliases)){
      if(method!==alias)continue
      const advice=await call({action:"recommend",profile,context:true});assert.deepEqual(advice.adaptive,settings)
      assert.ok(advice.cells);assert.equal(advice.contextProfile,profile);rule.contextProfile=profile
      rule.pattern.adaptive=advice.adaptive;log.recommended.push(profile)
    }
    const entry=await adopt(call,`run${seed}_${method}_${variant}`,rule);assert.ok(entry.command)
    assert.equal((await cmd("uniform precise")).kind,"success");await wait(preview.promise,4600)
    active=true;log.request=now();const result=await cmd(entry.command.slice(7)+" seconds="+cfg.seconds)
    if(result.kind!=="success"){log.unavailable=result.text;console.log("unavailable",w,method,result.text,log.errors);return log}
    log.initial=await report();assert.ok(log.initial.frames>=1);assert.equal(log.initial.status,"watching")
    if([1,2,3].includes(variant)){
      await wait(first.promise,3200);log.revoke=now()
      if(variant===1)await cmd("stop")
      else if(variant===2)await call({action:"disable",id:entry.id,base:entry.tag})
      else{assert.equal((await cmd("forget "+keys[2])).kind,"success");assert.equal((await cmd(entry.command.slice(7))).kind,"error")}
      log.after=(await report()).status;assert.equal(log.after,"inactive")
    }
    log.truth=await wait(done.promise,9500);log.final=await report();log.stats=(await cmd("stats")).text
    assert.equal(log.truth.inputs+log.truth.controls+log.cpu.users+log.other+log.late,0)
    assert.ok(!log.final.region&&!log.final.identityVerified&&!log.final.actionable&&!log.final.uia)
    if(![1,2,3].includes(variant)){assert.equal(log.final.rule.triggers,log.notices.length)}
    console.log(seed,method,w,variant,log.events.length,log.notices.length,log.truth.receipts.filter(q=>q.result==="marked").length,log.samples.filter(p=>!p.valid).length,log.minimum,log.final.status,log.final.reason)
    return log
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,800).catch(()=>native.close())}
    if(host)await wait(host.close(),4000);if(native)await wait(native.finished,3400)
  }
}
export {train,trial,seal,sha}
async function main(){
  const binary=await compile("--context-trial"),root=await mkdtemp(join(tmpdir(),"pulse36-lesson-"))
  try{
    const training=await train(binary.exe,root);console.log("learned",training.selected,"flat rejected",training.flatRejected)
    for(const group of process.argv.slice(2)){
      if(group==="seal"){await writeFile("live-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
      const pilot=group.startsWith("pilot"),locked=pilot?null:await readFile("live-lock.json")
      if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
      const list=pilot?[[0,"speed",0],[1,"quiet",0],[0,"balanced",12]]:
        group==="guard"?[[0,"speed",1],[0,"speed",2],[0,"speed",4],[0,"speed",5],[0,"speed",6],[0,"speed",3]]:
        [0,1,2].flatMap(i=>methods.map((_,j)=>[i,methods[(i*2+({first:0,second:1,drift:3})[group]+(group==="second"?methods.length-j:j))%methods.length],0]))
      await writeFile(group+"-training.json",JSON.stringify(training,null,1),{flag:"wx"})
      const index=[]
      for(const [size,method,variant]of list){
        const seed=cfg.seeds[pilot?"pilot":group]+size,file=`${group}-${size}-${method}-${variant}.run.gz`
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
