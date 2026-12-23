import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {gzipSync,gunzipSync} from "node:zlib"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const binary=await compile("--flash-trial")
const wait=async(p,ms=4000)=>{const a=Promise.withResolvers(),id=setTimeout(()=>a.reject(Error("fixture timeout")),ms);try{return await Promise.race([a.promise,p])}finally{clearTimeout(id)}}
async function one(kind){
  const dir=await mkdtemp(join(tmpdir(),"pulse29-edge-"));let app,host,started=0,events=0,hidden=0,viewer=0,awake=false,id,why
  const preview=Promise.withResolvers(),busy=Promise.withResolvers(),drain=Promise.withResolvers(),labels=Promise.withResolvers(),story=Promise.withResolvers(),arrived=Promise.withResolvers(),release=Promise.withResolvers()
  const openPanel=async(mode,emit,signal)=>{
    app=await launchPanel({exe:binary.exe,clear:async()=>{}},`29600:${kind===0?6:2}:4:1`,m=>{
      if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
      if(m.kind==="fixture-preparing")busy.resolve()
      if(m.kind==="fixture-opened"){started++;awake=true}
      if(m.kind==="fixture-drained"){awake=false;drain.resolve(m)}
      if(m.kind==="observe"){if(awake)hidden++;else if(started)release.resolve()}
      if(m.kind==="follow-started"){id=m.id;arrived.resolve()}
      if(m.kind==="follow-flash")events++
      if(m.kind==="sample-labels"){labels.resolve(m);return}
      if(m.kind==="story-error"){story.resolve(m);return}
      if(m.kind.startsWith("fixture-"))return
      return emit(m)
    },signal)
    return {...app,send:m=>{if(m.kind==="follow-stop")why=m.reason;if(m.kind==="follow-flash-info")viewer++;app.send(m)}}
  }
  try{
    host=await open(dir,"fixture:drain",randomUUID(),{openPanel});const {agent,ctx}=host,signal=AbortSignal.timeout(13000)
    const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({agent,rawInput,signal})
    const view=()=>ctx.tools.get("pulse_follow",agent).execute({},{signal,agent})
    assert.equal((await cmd("uniform precise")).kind,"success");await wait(preview.promise)
    const task=cmd("flash 红色圆形 source=direct area=0,0,700,1000 seconds=4");let result
    if(kind===0){
      await wait(busy.promise);await cmd("stop");result=await task;assert.equal(result.kind,"error");assert.equal((await view()).status,"inactive")
    }else{
      await wait(arrived.promise);result=await task;assert.equal(result.kind,"success",result.text)
      const nonce=randomUUID();app.send({kind:"sample-labels",id,nonce});app.send({kind:"story-start",id,source:randomUUID()})
      const a=await wait(labels.promise);assert.equal(a.nonce,nonce);assert.ok(a.unavailable&&!a.labels)
      const b=await wait(story.promise);assert.match(b.message,/短闪/)
    }
    const closed=await wait(drain.promise,6200);assert.ok(!closed.holding&&!closed.reading);assert.equal(closed.users,0);assert.equal(closed.opened,kind)
    assert.equal(hidden,0);assert.equal(started,kind)
    if(!kind)assert.equal(events+viewer,0)
    else{await wait(release.promise);const q=await view();assert.equal(q.status,"ended");assert.equal(q.endedBy,"time");assert.equal(q.appearances,0);assert.ok(q.elapsedMs<=4100)}
    return {kind,started,events,viewer,hidden,why,drained:!closed.holding,labels:closed.users,command:result.kind}
  }finally{
    if(app){app.send({kind:"stop"});await wait(app.finished,1300).catch(()=>app.close())}
    if(host)await wait(host.close(),4000);if(app)await wait(app.finished);await rm(dir,{recursive:true,force:true,maxRetries:4})
  }
}
try{const out=[await one(0),await one(1)];console.log(out);if(process.argv[2]==="record")await writeFile("race.json",JSON.stringify(out,null,1),{flag:"wx"})}finally{await binary.clear()}
