import assert from "node:assert/strict"
import {readFile,mkdtemp,rm,readdir} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {randomUUID} from "node:crypto"
import {setTimeout as delay} from "node:timers/promises"
import {compile,now} from "../../dsh-pulse/authoring/sense/native.js"
import {launchPanel} from "../../dsh-pulse/bridge.js"
import {open} from "../authoring/host.mjs"

const file=n=>new URL(n,import.meta.url)
const native=["Servo","WarmRead","Vision","Window","RecordPreview","GridPreview","Studio","Storyboard"].map(k=>"../../dsh-pulse/native/"+k+".cs")
const inputs=["TrailCheck.cs","../../dsh-pulse/test/WindowCheck.cs",...native]
const actorReady=Promise.withResolvers(),bound=Promise.withResolvers(),signal=AbortSignal.timeout(224000)
const root=await mkdtemp(join(tmpdir(),"pulse-tracks-"))
let actor,reader,closed,host,app,prepared,truth,origin,frames,bytes
const command=rawInput=>host.ctx.commands.find(host.agent,"pulse").handler({agent:host.agent,rawInput,signal})
async function timeout(promise,ms=5000){
  let id;try{return await Promise.race([promise,new Promise((_,reject)=>{id=setTimeout(()=>reject(Error("Fixture timeout")),ms)})])}
  finally{clearTimeout(id)}
}
const region=[96,326,196,504]
async function setup(){
  const net=join(process.env.SystemRoot,"Microsoft.NET"),fx=join(net,"Framework64/v4.0.30319")
  const gac=join(net,"assembly/GAC_MSIL/System.Speech")
  const speech=join(gac,(await readdir(gac)).find(s=>s.startsWith("v4.0_4.")),"System.Speech.dll")
  const exe=await compile(root,"TrailCheck",inputs.map(s=>fileURLToPath(file(s))),[speech,
    ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(fx,"WPF",n+".dll")),
    "System.Web.Extensions.dll","System.Windows.Forms.dll","System.Drawing.dll"])
  actor=spawn(exe,["scene"],{windowsHide:true,timeout:232000})
  closed=new Promise((res,rej)=>{actor.once("close",res);actor.once("error",rej)})
  actor.stderr.resume();actor.stdin.on("error",()=>{});reader=createInterface({input:actor.stdout})
  reader.on("line",line=>{const m=JSON.parse(line);if(m.kind==="actor")actorReady.resolve(m);else if(m.kind==="prepared")prepared.resolve();else truth.resolve(m)})
  const a=await timeout(actorReady.promise)
  host=await open(root,"lab:trail",undefined,{images:true,openPanel:async(mode,receive,stop)=>{
    app=await launchPanel({exe,clear:async()=>{}},[actor.pid,a.birth,a.handle].join("|"),m=>{
      if(m.kind==="observe")bound.resolve()
      if(m.kind==="story-started")origin=m.origin
      if(m.kind==="story-ready")bytes=m.bytes
      if(m.kind==="story-batch")frames.push(...m.rows)
      if(m.kind==="ask" || m.mic)throw Error("Unexpected external request")
      return receive(m)
    },stop);return app
  }})
  const opened=await command("uniform precise");assert.equal(opened.kind,"success",opened.text)
  await timeout(bound.promise)
}
async function invoke(action,more={}){
  const calls=[{type:"tool-call",name:"pulse_story",id:randomUUID(),arguments:JSON.stringify({action,...more})}]
  const res=(await host.ctx.tools.execute({agent:host.agent,signal,calls})).results[0].result
  if(res.isError)throw Error(res.error?.message??"Tool rejected")
  if(action==="list")return res.value
  const image=res.content.filter(b=>b.type==="image");assert.equal(image.length,1)
  const text=JSON.parse(res.content.find(b=>b.type==="text").text)
  assert.ok(text.historical && text.source===more.source)
  assert.ok(!JSON.stringify(text).match(/jpeg|pixelsSeen|birth|[" ]pid[" ]/))
  const raw=await readFile(host.ctx.get("attachments").imageHostPath(image[0].attachment))
  return {...text,image:raw.toString("base64")}
}
try{
  await setup();prepared=Promise.withResolvers();truth=Promise.withResolvers();frames=[]
  actor.stdin.write("seed 42791\n");await prepared.promise;await delay(150)
  const commandResult=await command("story track detail app");assert.equal(commandResult.kind,"success",commandResult.text)
  const [ticket]=(await invoke("list")).sources
  assert.ok(ticket.track && ticket.detail && ticket.appSound)
  actor.stdin.write(`${origin} occlusion 42791\n`)
  const source=ticket.source,sheet=await invoke("sheet",{source})
  // The live sheet does not guarantee a tile in any fixed interior time bin.
  // Select the first post-occlusion tile. Use the fixture only to supply the
  // explicit second seed, never for the resulting trajectory or identity.
  const later=sheet.cells.find(c=>c.atMs>=1250)??sheet.cells.at(-1)
  assert.equal(sheet.detail.width,480);assert.ok(sheet.audio && sheet.audio.scope==="process-tree")
  const lost=await invoke("track",{source,cell:1,region})
  assert.equal(lost.track.state,"interrupted");assert.equal(lost.track.identityVerified,false)
  assert.deepEqual(lost.audio,sheet.audio)
  assert.ok(later);assert.ok(later.hasDetail)
  const clip=await invoke("crop",{source,cell:later.cell,region:[360,100,950,800]})
  assert.deepEqual(clip.cells[0],later);assert.deepEqual(clip.audio,sheet.audio)
  const state=(await truth.promise).facts.filter(v=>v.at<=later.atMs+1).at(-1)
  const step=Math.max(0,Math.min(18,Math.round((state.x-70)/16)))
  const center=(70+step*16)/480*1000,cy=state.y/270*1000
  const newBox=[center-51,cy-90,center+51,cy+90].map(Math.round)
  const reset=await invoke("track",{source,cell:later.cell,region:newBox})
  assert.equal(reset.track.identityVerified,false);assert.equal(reset.track.path[0].sample,later.sample)
  assert.ok(reset.cells.slice(0,later.cell-1).every(s=>!s.region))
  assert.deepEqual(lost.track,(await invoke("track",{source,cell:1,region})).track)
  const plain=await command("story");assert.equal(plain.kind,"success",plain.text)
  await assert.rejects(invoke("track",{source,cell:1,region}))
  const [normal]=(await invoke("list")).sources;assert.ok(!normal.track && !normal.appSound && !normal.detail)
  const preview=await invoke("sheet",{source:normal.source})
  assert.ok(!preview.audio && !preview.detail && preview.cells.every(c=>c.sample==null))
  await assert.rejects(invoke("track",{source:normal.source,cell:1,region}))
  await command("stop")
  console.log(JSON.stringify({status:lost.track.state,reason:lost.track.reason,reselection:later.cell,
    newState:reset.track.state,firstSample:later.sample,app:sheet.audio.status,detail:clip.pixelBox,plain:normal.track}))
}finally{
  if(host)await host.close();if(app)await app.finished
  if(actor){actor.stdin.end();const kill=setTimeout(()=>actor.kill(),2000);await closed;clearTimeout(kill);reader.close()}
  await rm(root,{recursive:true,force:true,maxRetries:4})
}
