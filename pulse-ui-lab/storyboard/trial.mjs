// Only the PID and creation time of a fixture started here can be bound.
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {randomUUID,createHash} from "node:crypto"
import {gzipSync} from "node:zlib"
import {setTimeout as delay} from "node:timers/promises"
import assert from "node:assert/strict"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
import {open} from "../authoring/host.mjs"

const [mode,name]=process.argv.slice(2);assert.ok(["pilot","run","switch"].includes(mode));assert.match(name,/^[a-z]+[0-9]+$/)
const file=n=>new URL(n,import.meta.url)
const sources=["PROTOCOL.zh.md","trial.mjs","../authoring/host.mjs",
  ...["index.js","bridge.js","authoring/story.js","test/StoryCheck.cs","test/WindowCheck.cs","servo.js",
    "native/Storyboard.cs","native/Studio.cs","native/Window.cs","native/Vision.cs"].map(s=>"../../dsh-pulse/"+s)]
const hashes=async()=>Object.fromEntries(await Promise.all(sources.map(async s=>[s,createHash("sha256").update(await readFile(file(s))).digest("hex")])))
const locked=await hashes(),signal=AbortSignal.timeout(108000)
const panel=await compile("--story-check")
const root=await mkdtemp(join(tmpdir(),"pulse-stories-"))
let actor,closed,host,app,observer,error=""
const first=Promise.withResolvers(),bound=Promise.withResolvers(),log=[],traces=[]
const switched=Promise.withResolvers()
let waitTruth,origin,readyAt,cacheBytes
function deadline(task,ms){
  let timeout
  return Promise.race([task,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error("Fixture timed out: "+error)),ms)})]).finally(()=>clearTimeout(timeout))
}
async function startWindow(){
  actor=spawn(panel.exe,["scene"],{windowsHide:true,timeout:112000})
  closed=new Promise((resolve,reject)=>{actor.once("close",resolve);actor.once("error",reject)})
  actor.stderr.on("data",s=>{error=(error+s).slice(-540)});actor.stdin.on("error",()=>{})
  observer=createInterface({input:actor.stdout})
  observer.on("line",line=>{
    const msg=JSON.parse(line)
    if(msg.kind==="actor")first.resolve(msg)
    else if(msg.kind==="truth")waitTruth.resolve(msg)
  })
  const w=await deadline(first.promise,4200)
  host=await open(root,"lab:story",undefined,{images:true,openPanel:async(mode,receive,stop)=>{
    assert.equal(mode,"--dsh-precise")
    const childArgs=[actor.pid,w.birth,w.handle]
    if(process.argv[2]==="switch")childArgs.push("switch")
    app=await launchPanel({exe:panel.exe,clear:async()=>{}},childArgs.join("|"),msg=>{
      if(msg.kind==="fixture-switch"){switched.resolve(msg);return}
      if(msg.kind==="history"||msg.kind==="ordinary"){traces.push(msg);return}
      if(msg.kind==="story-started")origin=msg.origin
      if(msg.kind==="story-ready"){readyAt=now();cacheBytes=msg.bytes}
      if(msg.kind==="ask" || msg.mic)throw Error("Unexpected external channel")
      const res=receive(msg)
      if(msg.kind==="observe")bound.resolve()
      return res
    },stop)
    return app
  }})
}
function command(rawInput){return host.ctx.commands.find(host.agent,"pulse").handler({agent:host.agent,rawInput,signal})}
async function invoke(args){
  const block=await host.ctx.tools.execute({agent:host.agent,signal,calls:[{type:"tool-call",name:"pulse_story",id:randomUUID(),arguments:JSON.stringify(args)}]})
  const result=block.results[0].result
  if(result.isError)throw Error(result.error?.message??"Pulse tool rejected")
  const images=result.content.filter(b=>b.type==="image")
  if(args.action==="list"){assert.equal(images.length,0);return result.value}
  assert.equal(images.length,1);assert.equal(images[0].attachment.attachmentId,result.value.attachment.attachmentId)
  assert.equal(result.value.historical,true)
  const rendered=JSON.parse(result.content.find(b=>b.type==="text").text)
  assert.equal(rendered.historical,true);assert.equal(rendered.source,args.source)
  const attachment=images[0].attachment
  const data=await readFile(host.ctx.get("attachments").imageHostPath(attachment))
  assert.equal(attachment.bytes,data.length)
  return {...rendered,image:data.toString("base64"),widthOut:attachment.width,heightOut:attachment.height}
}
async function capture(seed,on){
  traces.length=0;origin=null;readyAt=null;waitTruth=Promise.withResolvers()
  if(on){const armed=await command("story");assert.equal(armed.kind,"success",armed.text);assert.ok(origin)}
  else origin=now()
  actor.stdin.write(`${seed} ${origin}\n`)
  const row={seed,on,origin}
  if(on){
    const {sources}=await invoke({action:"list"});assert.equal(sources.length,1)
    const {source}=sources[0];assert.equal(sources[0].state,"recording")
    const sheet=await invoke({action:"sheet",source});row.wall=now()-origin;row.fetchMs=now()-readyAt
    row.sheet=sheet;row.zooms=[];row.cacheBytes=cacheBytes
    for(const {cell} of sheet.cells){
      const start=now(),zoom=await invoke({action:"zoom",source,cell})
      assert.equal(zoom.cells[0].cell,cell);row.zooms.push({...zoom,ms:now()-start})
    }
    await assert.rejects(invoke({action:"zoom",source,cell:7}))
  }else await delay(2040)
  const truth=await deadline(waitTruth.promise,1500);assert.equal(truth.seed,seed);row.marks=truth.actual
  row.frames=traces.filter(t=>t.acquired>=origin && t.acquired<origin+2000)
  if(!on)assert.ok(!row.frames.some(t=>t.kind==="history"))
  else assert.equal(row.frames.filter(t=>t.kind==="history").length,row.sheet.count)
  assert.equal(row.marks.length,14);log.push(row)
}
async function revoke(){
  assert.equal((await command("story")).kind,"success")
  const {source}=(await invoke({action:"list"})).sources[0]
  const task=assert.rejects(invoke({action:"sheet",source}),/分镜|停止|过期|取消/)
  await delay(95);const start=now();assert.equal((await command("stop")).kind,"success");await task
  const stop=now()-start;assert.deepEqual((await invoke({action:"list"})).sources,[])
  await assert.rejects(invoke({action:"sheet",source}))
  return stop
}
const output=file(name+".json.gz")
try{
  await startWindow()
  assert.equal((await command("story")).kind,"error");assert.deepEqual((await invoke({action:"list"})).sources,[])
  const opened=await command("uniform precise");assert.equal(opened.kind,"success",opened.text)
  await deadline(bound.promise,4500)
  if(mode==="switch"){
    assert.equal((await command("story")).kind,"success")
    const {source}=(await invoke({action:"list"})).sources[0]
    const result=await deadline(switched.promise,6100)
    assert.ok(result.cleared && result.detached)
    assert.deepEqual((await invoke({action:"list"})).sources,[])
    await assert.rejects(invoke({action:"sheet",source}))
    assert.equal((await command("story")).kind,"error")
    await writeFile(file(name+".jpg"),Buffer.from(result.screen,"base64"),{flag:"wx"})
    console.log("Window switch: released images, refused pending source, re-preview required")
  }else{
  const pairs=mode==="pilot"?1:12
  for(let i=0;i<pairs;i++){
    for(const on of (i%2?[true,false]:[false,true]))await capture((mode==="pilot"?6171:793417)+37*i,on)
    if(i%3===2)console.log("pairs",i+1)
  }
  assert.equal((await command("story")).kind,"success")
  const silent=(await invoke({action:"list"})).sources[0]
  const still=await invoke({action:"sheet",source:silent.source})
  assert.equal(still.cells.length,1);assert.equal(still.cells[0].role,"context")
  const stopMs=await revoke()
  await assert.rejects(invoke({action:"sheet",source:silent.source}))
  assert.deepEqual(await hashes(),locked)
  await writeFile(output,gzipSync(JSON.stringify({mode,locked,log,stopMs,still:still.cells.length})),{flag:"wx"})
  console.log(JSON.stringify({pairs,stopMs,frames:log.filter(r=>r.on).map(r=>r.sheet.count),cells:log.filter(r=>r.on).map(r=>r.sheet.cells.length)}))
  }
}finally{
  if(host)await host.close();if(app)await app.finished
  if(actor){actor.stdin.end();const timeout=setTimeout(()=>actor.kill(),2000);await closed;clearTimeout(timeout)}
  observer?.close();await panel.clear();await rm(root,{recursive:true,force:true,maxRetries:4})
}
