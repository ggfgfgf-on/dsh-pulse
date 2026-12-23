import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {join,basename,dirname} from "node:path"
import {tmpdir} from "node:os"
import {gzipSync} from "node:zlib"
import {open} from "./host.mjs"
import {compile} from "./compile.mjs"
import {launchPanel} from "../../dsh-pulse-github/bridge.js"
import {now} from "../../dsh-pulse-github/authoring/sense/native.js"
const cfg=JSON.parse(await readFile("plan.json")),tag="feedback"
const hash=b=>createHash("sha256").update(b).digest("hex")
const files=["feedback.mjs","authoring-note.zh.md","compile.mjs","Canvas.cs","host.mjs","plan.json","PROTOCOL.zh.md",...["index.js","authoring/sense/hub.js","authoring/sense/live.js","authoring/live-follow.js","native/Follow.cs","authoring/scene-records.js","authoring/visual-scene.js","authoring/rules.js","authoring/identity-memory.js","authoring/sense/structured.js","authoring/tool.js","authoring/time-events.js","visual/scene_bank.py"].map(t=>"../../dsh-pulse-github/"+t)]
const seal=async()=>Object.fromEntries(await Promise.all(files.map(async n=>[n,hash(await readFile(n))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
const workspace="fixture:scene52"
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
async function trial(exe,root,keys,seed,index,mode){
  const preview=Promise.withResolvers(),truth=Promise.withResolvers(),ready=Promise.withResolvers(),auditReady=Promise.withResolvers()
  const frames=[],ledgers=[],out=[],receipts=[],rendered=[],checks=[],paints=[],records=[],updates=[]
  let host,native,source,origin,last,afterStop=0,drop,owner,switchAt=null
  const openPanel=async(type,onEvent,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[seed,30+index,seed%2,4].join(":"),m=>{
      if(m.kind==="fixture-owner"){owner=m.owner;ready.resolve();return}
      if(m.kind==="fixture-ledger"){ledgers.push(m);return}
      if(m.kind==="fixture-receipt"){receipts.push(m);return}
      if(m.kind==="fixture-render"){rendered.push(m);return}
      if(m.kind==="fixture-paint"){paints.push([m.acquired,m.serial]);return}
      if(m.kind==="fixture-audit"){auditReady.resolve(m);return}
      if(m.kind==="fixture-truth"){truth.resolve(m);return}
      if(m.kind.startsWith("fixture-"))return
      if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
      if(m.kind==="follow-started"){origin=m.origin;source=m.source;assert.deepEqual(m.owner,owner)}
      if(m.kind==="follow-replace"&&m.source===source)updates.push(m.acquired)
      if(m.kind==="follow-frame"){const {source:_,id,...item}=m;assert.equal(m.source,source);frames.push(item)}
      return onEvent(m)
    },signal)
    return {...native,send:m=>{
      if(m.kind==="follow-feedback"){
        if(last)afterStop++;const {targets,temporal,relations,recordState,ordinal,acquired}=m
        out.push({targets,temporal,relations,recordState,ordinal,acquired,sent:now()});if(out.length%6===0)checks.push(query())
        if(index===8&&out.length===12){switchAt=now();queueMicrotask(()=>{drop();drop=reg()})}
      }
      if(m.kind==="follow-stop")last={reason:m.reason,at:now(),text:m.text}
      native.send(m)
    }}
  }
  host=await open(root,workspace,randomUUID(),{openPanel});const {ctx,agent}=host,signal=AbortSignal.timeout(17000)
  const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
  const query=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})
  const binding={instance:"doc",version:"v1",context:"scene"},names=["star","leaf"]
  const initial=names.map((name,j)=>({name,instance:j?"card2":"card1",key:j?"itemB":"itemA",container:"canvas",generation:1}))
  const reg=()=>ctx.get("pulseObservations").registerReader({name:"roster",scene:true,open:async request=>{
    assert.equal(request.purpose,"scene");assert.deepEqual(request.names,names)
    return {binding,motionOwner:owner,sceneTargets:initial,read(){throw Error("not a general sample")},sceneAt(q){
      assert.equal(q.source,source);assert.equal(q.origin,origin);const stamp=q.stamp-origin,seen=now()
      const prior=ledgers.findLast(a=>a.at<=stamp),latest=ledgers.at(-1),cut=stamp>=940
      const rec={ordinal:q.ordinal,at:stamp,read:seen-origin,serial:prior?.serial??null,newest:latest?.serial??null,reason:"published"};records.push(rec)
      if(!prior||!latest||seen-origin-latest.at>80||index===11&&cut&&stamp<1670){rec.reason="no-record";return null}
      const stable=a=>a.rows.map(({box,...r})=>r)
      if(JSON.stringify(stable(prior))!==JSON.stringify(stable(latest))){rec.reason="transition";return null}
      const data={binding,owner,source:q.source,origin,ordinal:q.ordinal,challenge:q.challenge,stamp:origin+prior.at,through:seen,revision:prior.serial,complete:true,items:prior.rows}
      if(index===7&&cut){data.through=q.stamp-1;rec.reason="aged"}
      if(index===9&&cut){data.revision=0;rec.reason="rollback"}
      if(index===10&&cut){data.owner={...owner,window:"111"};rec.reason="foreign"}
      return data
    }}
  }})
  try{
    const start=await cmd("uniform precise");assert.equal(start.kind,"success",start.text);await wait(Promise.all([preview.promise,ready.promise]),4300)
    drop=reg();assert.match((await cmd("listen sources")).text,/同窗场景：roster/)
    const condition="star与leaf持续靠近后，star进入区域(460,250,630,750)并停留300毫秒"
    const command=`follow scene star=${keys[0]} leaf=${keys[1]} records=roster pace=even seconds=4 when=${condition}`
    const began=await cmd(command);assert.equal(began.kind,"success",began.text);assert.match(began.text,/同窗记录/)
    const [ref,audit]=await wait(Promise.all([truth.promise,auditReady.promise]),7200);const final=await query();const readings=await Promise.all(checks)
    assert.equal(ref.inputs+ref.controls+audit.uia+afterStop,0);assert.ok(last&&origin&&frames.length<=48);assert.ok(!final.targets?.length&&!final.scene?.relations?.length)
    for(const item of [...readings,final]){assert.equal(item.actionable,false);assert.equal(item.identityVerified,false);assert.doesNotMatch(JSON.stringify(item),/card1|itemA|container|challenge|birth|binding|fixture-|motionOwner|generation|jpeg|roster/)}
    const stats=await cmd("stats");await cmd("stop");assert.equal((await query()).status,"inactive")
    return {seed,index,mode,condition,origin,frames,ledgers,out,receipts,rendered,paints,updates,records,readings,final,last,afterStop,switchAt,reference:ref,stats:stats.text,uia:audit.uia}
  }finally{
    drop?.();if(native){native.send({kind:"stop"});await wait(native.finished,1300).catch(()=>native.close())}
    await wait(host.close(),4800);if(native)await wait(native.finished,3300)
  }
}
const initialHash=await seal(),binary=await compile("--event-trial"),root=await mkdtemp(join(tmpdir(),"pulse52-window-"))
try{
  const samples=[await learn(binary.exe,root,20,"front"),await learn(binary.exe,root,22,"leaf")]
  const pairs=[],keys=samples.map(v=>v.key);let n=0
  for(const seed of [52901])for(const [i,k]of Object.keys(cfg.vision.trials).entries()){
    const r=await trial(binary.exe,root,keys,seed,i,k)
    const matches=r.out.filter(e=>e.recordState==="matched").length
    assert.ok(r.last.text.includes(`同窗记录相符 ${matches} 帧。`))
    if(i===8)assert.equal(r.final.status,"inactive")
    if([6,7,9,11].includes(i))assert.doesNotMatch(r.stats,/可补充该外观/)
    const file=`${tag}-${seed}-${k}.json.gz`,b=gzipSync(JSON.stringify(r),{mtime:0});await writeFile(file,b,{flag:"wx"})
    pairs.push({seed,index:i,mode:k,file,sha256:hash(b)});console.log(++n,file,r.last.reason,r.out.length,r.out.filter(x=>x.recordState==="matched").length,r.out.filter(x=>x.temporal.snapshot.matched).length)
  }
  assert.deepEqual(await seal(),initialHash);await writeFile(tag+"-capture.json",JSON.stringify({hashes:initialHash,views:samples.map(s=>s.patch),pairs},null,1)+"\n",{flag:"wx"})
}finally{await binary.clear();assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse52-window-[a-zA-Z0-9]{6}$/);await rm(root,{recursive:true,force:true,maxRetries:3})}
