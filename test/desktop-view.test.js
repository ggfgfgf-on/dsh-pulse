import test from "node:test"
import assert from "node:assert/strict"
import {execFile} from "node:child_process"
import {promisify} from "node:util"
import {compile} from "../bridge.js"
import {installPulse} from "../index.js"
import {SceneChannel} from "../authoring/task-channel.js"
import {Programs} from "../authoring/program.js"

const lease="a".repeat(32),tag="b".repeat(32)
const grant={kind:"flow-scene-open",lease,handoff:tag,canvas:true,desktop:true,views:[{title:"全部屏幕",slot:"A",tag}]}
function setup(t){
  const calls=[],images=[]
  const scene=new SceneChannel(m=>{
    calls.push(m)
    if(m.kind!=="flow-scene-read")return
    const jpeg=Buffer.from("ffd8"+"00".repeat(40)+"ffd9","hex").toString("base64")
    queueMicrotask(()=>scene.receive({kind:"flow-scene-reply",lease,id:m.id,status:"ok",
      picture:{jpeg,width:1280,height:480,slot:"A",frame:"f".repeat(32),remaining:24-calls.length}}))
  })
  const panel={scene,roleRoot:"fixture"},agent={id:"example"},signal=AbortSignal.timeout(4000)
  const programs=new Programs({}, {canProgram:()=>true},async()=>{throw Error("unexpected picker")})
  const context={agent,session:panel,workspace:panel.roleRoot,currentPanel:()=>panel,feeds:{list:()=>[]},
    verify:async()=>{},attachments:{saveImage:async image=>{images.push(image);return {id:"saved"}}}}
  t.after(async()=>{scene.close();await programs.close()})
  return {scene,calls,images,signal,call:args=>programs.invoke(args,context,signal)}
}

test("a local desktop grant is reused only for explicit stills, without a fallback from window titles",async t=>{
  const {call,scene,calls,images}=setup(t)
  assert.deepEqual((await call({action:"sources"})).canvas.views,[])
  scene.receive(grant)
  const state=await call({action:"sources"});assert.equal(state.canvas.readOnly,true)
  assert.equal(state.canvas.source,"desktop");assert.equal(state.canvas.images,24)
  assert.equal((await call({action:"connect"})).shared,true)
  assert.equal((await call({action:"prepare",query:"private app"})).reason,"missing")
  assert.equal((await call({action:"frame",view:"B"})).reason,"missing");assert.equal(calls.length,0)
  for(const req of [{action:"prepare"},{action:"frame",view:"A"}]){
    const picture=await call(req);assert.equal(picture.source,"desktop");assert.equal(picture.readOnly,true)
    assert.equal(picture.dispatched,false);assert.equal(picture.authorized,false)
  }
  assert.equal(images.length,2);assert.equal((await call({action:"sources"})).canvas.images,22)
  assert.ok(calls.every(m=>m.kind==="flow-scene-read"&&m.canvasAction==="program-frame"&&m.tag===tag))
  scene.receive({kind:"flow-scene-close",lease});assert.equal(scene.desktop,false)
  await assert.rejects(call({action:"frame"}));assert.equal(images.length,2)
})

test("a desktop lease cannot be used for preflight, input, a stale image or implicit access",async t=>{
  const {scene,signal,calls}=setup(t);scene.receive(grant)
  for(const action of ["program-audit","program","preflight","trace","mark","frame"]){
    assert.throws(()=>scene.picture({canvasAction:action,tag,view:"A"},signal),/仅供按需查看/)
  }
  assert.throws(()=>scene.picture({canvasAction:"program-frame",tag:"d".repeat(32),view:"A"},signal),/仅供按需查看/)
  assert.throws(()=>scene.runProgram({view:"A",tag},signal,()=>{}),/仅供按需查看/)
  const pending=scene.picture({canvasAction:"program-frame",tag,view:"A"},signal)
  scene.close();await assert.rejects(pending,/共享已结束/);assert.equal(calls.length,1)
  scene.receive({...grant,desktop:false,lease:"9".repeat(32)})
  assert.equal(scene.desktop,false);assert.equal(scene.group,true);assert.equal(scene.directory.source,undefined)
})

test("mixed window and full-desktop grants are rejected",t=>{
  const {scene}=setup(t)
  for(const extras of [{system:true},{timeline:true},{voice:true},{desktop:"yes"},{views:undefined},
    {views:[...grant.views,{title:"other",tag:"e".repeat(32),slot:"B"}]}]){
    scene.receive({...grant,...extras});assert.equal(scene.available,false)
  }
})

test("the screen shortcut does not start a panel without required DSH services",async t=>{
  const cleanup=[],commands=[];let opened=0
  installPulse({get(){},on(){},inject(){},commands:{register(c){commands.push(c);return ()=>{}}},
    tools:{register(){return ()=>{}}},effect:f=>cleanup.push(f())},async()=>{opened++;throw Error("unexpected open")})
  t.after(async()=>{for(const dispose of cleanup.reverse())await dispose()})
  const cmd=commands.find(c=>c.name==="pulse")
  const result=await cmd.handler({agent:{id:"isolated"},rawInput:"screen",signal:AbortSignal.timeout(4000)})
  assert.equal(result.kind,"error");assert.match(result.text,/dependencies/);assert.equal(opened,0)
})

test("desktop capture: negative origins, scaled JPEG, revocation and topology changes",{skip:process.platform!=="win32"},async()=>{
  const {exe,clear}=await compile("--desktop-view-check")
  try{
    const result=await promisify(execFile)(exe,[],{windowsHide:true,timeout:10000})
    assert.equal(result.stdout.trim(),"desktop fixture ok")
  }finally{await clear()}
})

test("/pulse screen opens a local choice once, never inherits a desktop tool grant and forgets it when closed",async t=>{
  const commands=[],cleanup=[],sent=[],tools=new Map(),agent={id:"guest"},exit=Promise.withResolvers()
  const services={workspaceFiles:{scopeOf:async sessionId=>({sessionId,workspaceRoot:"fixture"})},storageDomain:{},attachments:{}}
  let emit
  installPulse({get:k=>services[k],on(){},inject(){},commands:{register(c){commands.push(c);return ()=>{}}},
    tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name)}},effect:f=>cleanup.push(f())},
    async(flag,receive,signal)=>{
      emit=receive;signal.addEventListener("abort",()=>exit.resolve(0),{once:true})
      return {finished:exit.promise,send(packet){
        if(packet.kind!=="flow-open")return
        sent.push(packet);receive({kind:"flow-access",request:packet.request,state:"selecting"})
      }}
    })
  t.after(async()=>{exit.resolve(0);for(const f of cleanup.reverse())await f()})
  const run=(rawInput,who=agent)=>commands.find(c=>c.name==="pulse").handler({agent:who,rawInput,signal:AbortSignal.timeout(6500)})
  const first=await run("screen");assert.equal(first.kind,"success");assert.match(first.text,/确认后才可取图/)
  assert.equal(sent.length,1);assert.equal(sent[0].query,"");assert.equal(sent[0].desktop,undefined)
  assert.equal((await run("screen",{id:"other"})).kind,"error")
  emit(grant);assert.match((await run("screen")).text,/全部屏幕已共享/);assert.equal(sent.length,1)
  assert.equal(tools.has("desktop_screen"),false);assert.deepEqual(commands.map(c=>c.name),["pulse"])
  emit({kind:"flow-scene-close",lease});await run("screen");assert.equal(sent.length,2)
})
