import {createHash,randomUUID} from "node:crypto"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {gzipSync,gunzipSync} from "node:zlib"
import {join} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {traceStory} from "../../dsh-pulse/authoring/story-track.js"
const conf=JSON.parse(await readFile("supplement.json"))
const inputs=["supplement.mjs","plan.json","SUPPLEMENT.zh.md","score-supplement.py","supplement.json","../authoring/host.mjs",
  ...["bridge.js","index.js","authoring/tool.js","authoring/story.js","authoring/story-track.js","authoring/story-state.js",
    "authoring/motion-journal.js","authoring/sense/structured.js","native/Storyboard.cs","native/Studio.cs","test/MotionCheck.cs",
    "native/Window.cs","native/Vision.cs","visual/competition.py","visual/motion.py","visual/track.py","visual/fluid_patch.py","visual/story_track.py"].map(p=>"../../dsh-pulse/"+p)]
const hash=v=>createHash("sha256").update(v).digest("hex")
const manifest=async()=>Object.fromEntries(await Promise.all(inputs.map(async n=>[n,hash(await readFile(n))])))
function wait(value,ms=7200){
  const timeout=Promise.withResolvers(),id=setTimeout(()=>timeout.reject(Error("fixture deadline")),ms)
  return Promise.race([value,timeout.promise]).finally(()=>clearTimeout(id))
}
function port(truth,source,origin,binding,owner){
  const rows=truth.samples.map((s,i)=>{
    const item={key:"rowA",instance:"instance"+s.instance,box:s.box}
    const second={key:"rowB",instance:"instance3",box:[830,826,950,904]}
    return {atMs:s.at,revision:i+1,complete:true,items:s.reordered?[second,item]:[item,second]}
  });return {source,origin,binding,owner,rows}
}
async function trial(exe,seed,kind,shift){
  const temp=await mkdtemp(join(tmpdir(),"pulse-motion-")),binding={context:"board",version:"1",instance:"window-A"}
  const ready=Promise.withResolvers(),bound=Promise.withResolvers(),recorded=Promise.withResolvers(),uia=Promise.withResolvers()
  let panel,pending,owner,meta,stage,epoch,appOrigin,permission=0
  const openPanel=async(mode,push,signal)=>{
    panel=await launchPanel({exe,clear:async()=>{}},[seed,kind,+shift].join(":"),msg=>{
      if(msg.kind==="fixture-owner"){const {pid,birth,window}=msg;owner={pid,birth,window};return}
      if(msg.kind==="fixture-truth"){recorded.resolve(msg);return}
      if(msg.kind==="fixture-uia"){stage=msg;uia.resolve(stage);return}
      if(msg.kind==="fixture-failure"){console.warn("fixture:",msg.message);return}
      if(msg.kind==="story-batch"&&pending?.nonce===msg.nonce){pending.resolve(msg);return}
      if(msg.kind==="state"&&msg.binding&&msg.stage==="preview")bound.resolve()
      if(msg.kind==="cut")epoch=msg.id
      if(msg.kind==="story-started")appOrigin=msg.origin
      if(msg.kind==="story-ready"){meta=msg;ready.resolve()}
      return push(msg)
    },signal);return panel
  }
  const host=await open(temp,"fixture:motion",randomUUID(),{images:true,openPanel})
  const {ctx,agent}=host,signal=AbortSignal.timeout(21700)
  const command=async rawInput=>{const r=await ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal});assert.equal(r.kind,"success",r.text);return r.text}
  const tool=ctx.tools.get("pulse_story",agent),call=args=>tool.execute(args,{agent,signal})
  const unregister=ctx.get("pulseObservations").registerReader({name:"motion-lab",async open(){
    return {binding,read:async()=>({revision:1,binding,items:[]}),motionOwner:owner,async motionJournal({source,origin}){
      assert.equal(appOrigin,origin);permission++;const doc=await wait(recorded.promise,1100)
      assert.equal(stage.initial,"rowA.instance1");assert.equal(stage.current,"rowA.instance"+doc.samples.at(-1).instance)
      return port(doc,source,origin,binding,owner)
    }}
  }})
  try{
    await command("uniform precise");await wait(bound.promise);assert.ok(owner)
    const guide=await command("story motion api motion-lab");await wait(ready.promise)
    const {sources}=await call({action:"list"});assert.ok(sources[0].journal&&sources[0].motion)
    const source=sources[0].source,{width,height,count,cells,lastMs,trimmed}=meta
    assert.equal(source,meta.source);assert.equal(width,448);assert.equal(height,280)
    const region=conf.seedBox.map((v,i)=>Math.round(1000*v/conf.size[i%2]))
    const args={action:"motion",source,cell:1,region}
    await assert.rejects(call(args),/sheet/);const sheet=await call({action:"sheet",source});assert.ok(sheet.attachment)
    await assert.rejects(call({...args,action:"track"}),/motion/)
    await wait(recorded.promise,3500);await wait(uia.promise,3500)
    assert.equal(stage.initial,"rowA.instance1");assert.ok(stage.current)
    const start=performance.now(),receipt=await call(args),duration=performance.now()-start
    assert.equal(receipt.track.identityVerified,false);assert.equal(receipt.track.actionable,false)
    assert.equal(receipt.track.application.compared,true);assert.ok(receipt.attachment)
    assert.equal((await call(args)).track.matched,receipt.track.matched);assert.equal(permission,1)
    const truth=await wait(recorded.promise);assert.equal(truth.seed,seed);assert.equal(truth.style,kind)
    const frames=[]
    while(frames.length<count){
      const job=Promise.withResolvers(),nonce=randomUUID();pending={...job,nonce}
      panel.send({kind:"story-batch",source,id:epoch,nonce,sample:frames.length+1})
      const m=await wait(job.promise);assert.equal(m.source,source);frames.push(...m.rows);pending=null
    }
    const info={width,height,count,cells,lastMs,trimmed};const batch=async n=>frames.slice(n-1,n+11)
    const two=await Promise.all([false,true].map(async enhanced=>{
       const mark=performance.now(),v=await traceStory(info,1,region,batch,signal,enhanced)
       return {matched:v.track.matched,reason:v.track.reason,ms:performance.now()-mark,boxes:v.history?.rows.map(r=>r.region)??[]}
    }))
    const fused=receipt.track;assert.ok(fused.matched<=two[1].matched)
    if(fused.objectId){
      const state=await call({action:"state",source,objectId:fused.objectId,atMs:fused.untilReadyMs})
      assert.equal(state.historical,true)
    }
    await command("stop");await assert.rejects(call(args))
    return {seed,kind:conf.cases[kind],shift,guide,region,truth,stage,info,frames,
      standard:two[0],visual:two[1],fused:{held:fused.held??0,matched:fused.matched,reason:fused.reason,ms:duration,
      boxes:two[1].boxes.slice(0,fused.matched),path:fused.path,app:fused.application},permission,revoked:true}
  }finally{unregister();await host.close();if(panel)await panel.finished;await rm(temp,{recursive:true,force:true,maxRetries:3})}
}
const binary=await compile("--motion-check")
try{
  for(const split of process.argv.slice(2)){
    if(split==="seal"){await writeFile("supplement-lock.json",JSON.stringify(await manifest(),null,2),{flag:"wx"});continue}
    const pilot=split==="pretest";assert.ok(Object.hasOwn(conf.seeds,split))
    const seal=pilot?null:await readFile("supplement-lock.json");if(seal)assert.deepEqual(await manifest(),JSON.parse(seal))
    const rows=[]
    for(let i=0;i<(pilot?8:conf.n);i++){
      const seed=conf.seeds[split]+i,file=split+"-"+i+".frames.gz";let r,raw
      try{raw=await readFile(file);r=JSON.parse(gunzipSync(raw))}catch(e){
        if(e.code!=="ENOENT")throw e
        r=await trial(binary.exe,seed,i%8,split==="fourth");r.seal=seal?hash(seal):null
        raw=gzipSync(JSON.stringify(r));await writeFile(file,raw,{flag:"wx"})
      }
      assert.equal(r.seed,seed);assert.equal(r.seal,seal?hash(seal):null)
      rows.push({seed,file,kind:r.kind,hash:hash(raw),count:r.frames.length})
      console.log(split,i,r.kind,r.frames.length,...[r.standard,r.visual,r.fused].map(q=>q.reason+":"+q.matched),Math.round(r.fused.ms))
    }
    if(seal)assert.deepEqual(await manifest(),JSON.parse(seal))
    await writeFile(split+"-capture.json",JSON.stringify(rows,null,2),{flag:"wx"})
  }
}finally{await binary.clear()}
