import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {gzipSync,gunzipSync} from "node:zlib"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const cfg=JSON.parse(await readFile("evaluation.json"))
const hash=b=>createHash("sha256").update(b).digest("hex")
const sources=["validate.mjs","PENDING.zh.md","evaluation.json","VERSION.zh.md","PROTOCOL.zh.md","CHECK.zh.md","../authoring/host.mjs",
  ...["index.js","bridge.js","authoring/time-events.js","authoring/visual-scene.js","authoring/patterns.js","authoring/live-follow.js","authoring/rules.js","native/Follow.cs","native/Studio.cs","native/Window.cs","native/Exemplar.cs","visual/live_follow.py","visual/pixel_follow.py","visual/fluid_patch.py","visual/view_bank.py","visual/scene_bank.py","test/EventTrial.cs","test/WindowCheck.cs"].map(k=>"../../dsh-pulse/"+k)]
const seal=async()=>Object.fromEntries(await Promise.all(sources.map(async k=>[k,hash(await readFile(k))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
const workspace="fixture:temporal-events"
async function learn(exe,root,index,name){
  const picked=Promise.withResolvers();let host,native,saved
  const openPanel=async(mode,emit,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[42010+index-20,index,0,5].join(":"),m=>{
      if(m.kind==="follow-selection"&&m.region)picked.resolve(m.pickId)
      if(m.kind==="follow-learned")saved=m.patch
      return emit(m)
    },signal);return native
  }
  try{
    host=await open(root,workspace,randomUUID(),{openPanel});const {agent,ctx}=host,signal=AbortSignal.timeout(13000)
    const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
    const call=args=>ctx.tools.get("pulse_rule",agent).execute(args,{agent,signal})
    const start=await cmd("uniform precise");assert.equal(start.kind,"success",start.text);await wait(picked.promise,5200)
    const reply=await cmd("learn "+name+" view");assert.equal(reply.kind,index===26?"error":"success",reply.text)
    const list=await call({action:"list"});assert.ok(!/shade|chroma|jpeg|bits/.test(JSON.stringify(list.views)))
    const key=list.views.find(v=>v.startsWith(name+"@"))
    if(index===26){assert.equal(key,undefined);assert.match(reply.text,/纹理|深浅/);return null}
    assert.ok(saved?.shade?.length===1024&&key&&reply.text.includes(key));assert.ok((await cmd("patterns")).text.includes("follow views "+key))
    return {key,patch:saved}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,2200).catch(()=>native.close())}
    if(host)await wait(host.close(),4000);if(native)await wait(native.finished,3400)
  }
}
async function trial(exe,root,keys,seed,index,shift,seconds){
  const alert=Promise.withResolvers(),preview=Promise.withResolvers(),truth=Promise.withResolvers(),four=Promise.withResolvers()
  const frames=[],out=[],receipts=[],rendered=[],updates=[],checks=[],hints=[],memory=[],observed=[],paints=[]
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
      if(m.kind==="follow-colors"||m.kind==="follow-flash")throw Error("unexpected recognition route")
      if(m.kind==="follow-frame"){
        const arrival=now();assert.equal(source,m.source);assert.ok(m.jpeg&&m.box===null&&m.state==="visual")
        const {source:_,id,...d}=m;frames.push({...d,arrival})
      }
      return onEvent(m)
    },signal)
    return {...native,send:m=>{
      if(m.kind==="follow-feedback"){
        const sent=now();assert.equal(m.source,source);if(last)afterStop++
        const {targets,relations,changes,temporal,status,reason}=m;assert.ok(!m.region&&targets.length===2&&temporal)
        out.push({n:m.ordinal,at:m.acquired,sent,targets,relations,changes,temporal,status,reason});if(out.length===6)four.resolve();if(temporal.snapshot.matched)alert.resolve()
        if(out.length===1||out.length%6===0)checks.push(query())
      }
      if(m.kind==="follow-stop")last={reason:m.reason,at:now(),text:m.text}
      native.send(m)
    }}
  }
  host=await open(root,workspace,randomUUID(),{openPanel})
  const {ctx,agent}=host,signal=AbortSignal.timeout(1000*seconds+15000)
  const command=async rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
  const query=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
  try{
    const previewed=await command("uniform precise");assert.equal(previewed.kind,"success",previewed.text);await wait(preview.promise,4200)
    const condition=index===12?"星离开区域(460,250,630,750)并保持300毫秒":index===13?"星与叶持续靠近":"星与叶持续靠近后，星进入区域(460,250,630,750)并停留300毫秒"
    const raw=`follow scene 星=${keys[0]} 叶=${keys[1]} seconds=${seconds} when=${condition}`
    const tested=await ctx.tools.get("pulse_rule",agent).execute({action:"eventProbe",names:["星","叶"],condition},{agent,signal})
    assert.ok(tested.simulation&&!tested.actionable&&tested.history.alerts===0)
    const list=await ctx.tools.get("pulse_rule",agent).execute({action:"list"},{agent,signal})
    assert.deepEqual(list.views,[...keys].sort());assert.ok(!JSON.stringify(list).includes("shade"))
    const request=now(),opened=await command(raw);assert.equal(opened.kind,"success",opened.text)
    let cancelled=null
    if(index===10||index===11||index===17){await wait(index===17?alert.promise:four.promise,3600);const requested=now();const stopped=await command(index===11?"forget "+keys[1]:"stop");assert.equal(stopped.kind,"success");assert.equal((await query()).status,"inactive");cancelled={requested,finished:now(),receipt:stopped.text}}
    assert.ok(opened.text.includes(tested.description));const reference=await wait(truth.promise,seconds*1000+4500),final=await query(),reads=await Promise.all(checks)
    assert.equal(reference.seed,seed);assert.equal(reference.controls,0);assert.equal(reference.inputs,0);assert.equal(audit.uia,0)
    assert.ok(last&&origin&&frames.length<=12*seconds);assert.equal(afterStop,0);assert.ok(frames.every(f=>!Object.hasOwn(f,"style")&&!Object.hasOwn(f,"serial")))
    for(const q of [...reads,final]){
      assert.ok(!q.uia&&!q.actionable&&!q.identityVerified&&!q.canRecheck&&!q.region);if(q.targets?.length)assert.ok(q.ageMs<=120)
      assert.doesNotMatch(JSON.stringify(q),/jpeg|pid|birth|fixture|memory|shade|blobs|descriptor/i)
    }
    assert.ok(!final.region&&!final.targets?.length&&!final.scene?.relations?.length);if(index===10||index===11)assert.equal(out.length,6)
    const stats=(await command("stats")).text;await command("stop");assert.equal((await query()).status,"inactive")
    return {seed,index,shift,seconds,condition,compiled:tested.condition,cancelled,request,origin,paints,frames,out,receipts,rendered,updates,observed,reference,final,readouts:reads,audit,last,afterStop,hints,memory,stats,opened:opened.text}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,1500).catch(()=>native.close())}
    await wait(host.close(),4500);if(native)await wait(native.finished,3500)
  }
}
const binary=await compile("--event-trial"),root=await mkdtemp(join(tmpdir(),"pulse42-validation-"))
try{
  const samples=[await learn(binary.exe,root,20,"front"),await learn(binary.exe,root,22,"leaf")]
  const keys=samples.map(t=>t.key);console.log("trained",keys.length)
  for(const group of process.argv.slice(2)){
    if(group==="seal"){await writeFile("evaluation-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
    const pilot=group.startsWith("pilot"),locked=pilot?null:await readFile("evaluation-lock.json")
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    const list=[],cases=group==="extra"?cfg.extra.map(k=>[k,0]):
      [0,1,2].flatMap(i=>{const cases=cfg[group];return cases.map((_,j)=>[cases[(j+i)%cases.length],i])})
    await writeFile(group+"-training.json",JSON.stringify({views:samples.map(t=>t.patch)},null,1),{flag:"wx"})
    for(const [index,size] of cases){
      const seed=cfg.seeds[pilot?"pilot":group]+size,r=await trial(binary.exe,root,keys,seed,index,group==="challenge",cfg.seconds)
      r.lock=locked?hash(locked):null;const bytes=gzipSync(JSON.stringify(r)),file=`${group}-${index}-${size}.json.gz`
      await writeFile(file,bytes,{flag:"wx"});list.push({file,index,size,seed,hash:hash(bytes)})
      console.log(group,seed,index,r.last.reason,r.frames.length,r.out.length,r.out.filter(f=>f.temporal.snapshot.matched).length,r.final.scene?.time?.history.events.map(e=>e.type).join("/"))
    }
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    await writeFile(group+"-capture.json",JSON.stringify(list,null,1),{flag:"wx"})
  }
}finally{try{await binary.clear()}finally{await rm(root,{recursive:true,force:true,maxRetries:4})}}
