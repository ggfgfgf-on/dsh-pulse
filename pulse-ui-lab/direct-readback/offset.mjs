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
const dir=await mkdtemp(join(tmpdir(),"pulse29-offset-"));let host,app,started=0,labels=0
const preview=Promise.withResolvers(),firstDrain=Promise.withResolvers(),lastDrain=Promise.withResolvers(),done=Promise.withResolvers()
const pairs=[],dims=new Set(),calls=[]
const openPanel=async(mode,emit,signal)=>{
  app=await launchPanel({exe:binary.exe,clear:async()=>{}},"29750:7:9:1",m=>{
    if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
    if(m.kind==="fixture-opened")started++
    if(m.kind==="fixture-sample")dims.add(m.width+"x"+m.height)
    if(m.kind==="fixture-pair")pairs.push(m)
    if(m.kind==="fixture-drained"){labels+=m.users;(started?lastDrain:firstDrain).resolve(m)}
    if(m.kind==="fixture-truth")done.resolve(m)
    if(!m.kind.startsWith("fixture-"))return emit(m)
  },signal)
  return {...app,send:m=>{if(m.kind==="follow-flash-start")calls.push([m.route,m.area]);app.send(m)}}
}
try{
  host=await open(dir,"fixture:offset",randomUUID(),{openPanel});const {agent,ctx}=host,signal=AbortSignal.timeout(19000)
  const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({agent,rawInput,signal})
  assert.equal((await cmd("uniform precise")).kind,"success");await wait(preview.promise)
  const rejected=await cmd("flash 红色圆形 source=direct area=0,0,20,20 seconds=9")
  await wait(firstDrain.promise);assert.equal(rejected.kind,"error");assert.match(rejected.text,/选区过窄/);assert.equal(started,0)
  const ok=await cmd("flash 红色圆形 source=direct area=101,123,799,872 seconds=9");assert.equal(ok.kind,"success",ok.text)
  const actual=await ctx.tools.get("pulse_follow",agent).execute({},{agent,signal});assert.equal(actual.scope,"area");assert.ok(actual.frames>=1)
  const truth=await wait(done.promise,12000);await wait(lastDrain.promise);assert.equal(truth.inputs,0);assert.equal(labels,0);assert.equal(started,1)
  assert.deepEqual(calls,[["direct",[0,0,20,20]],["direct",[101,123,799,872]]]);assert.deepEqual([...dims],["334x215"])
  assert.ok(pairs.length>0&&pairs.every(p=>p.count===334*215*4&&!p.bad&&!p.mismatches))
  const data={calls,started,labels,ready:actual.frames>0,invalid:rejected.text,origin:[49,36],size:[334,215],pairs:pairs.length,bytes:pairs.length*334*215*4,diff:0}
  console.log(data);if(process.argv[2]==="record")await writeFile("offset.json",JSON.stringify(data,null,1),{flag:"wx"})
}finally{
  if(app){app.send({kind:"stop"});await wait(app.finished,1300).catch(()=>app.close())}
  if(host)await wait(host.close(),4000);if(app)await wait(app.finished)
  await rm(dir,{recursive:true,force:true,maxRetries:4});await binary.clear()
}
