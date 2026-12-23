import assert from "node:assert/strict"
import {readFile,writeFile,mkdtemp,rm,readdir} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {gzipSync} from "node:zlib"
import {randomUUID,createHash} from "node:crypto"
import {setTimeout as delay} from "node:timers/promises"
import {compile,now} from "../../dsh-pulse/authoring/sense/native.js"
import {launchPanel} from "../../dsh-pulse/bridge.js"
import {open} from "../authoring/host.mjs"

const [mode,name]=process.argv.slice(2)
assert.ok(["pilot","run"].includes(mode));assert.match(name,/^[a-z]+[0-9]+$/)
const file=n=>new URL(n,import.meta.url)
const native=["Servo","WarmRead","Vision","Window","RecordPreview","GridPreview","Studio","Storyboard"].map(k=>"../../dsh-pulse/native/"+k+".cs")
const inputs=["TrailCheck.cs","../../dsh-pulse/test/WindowCheck.cs",...native]
const files=[...inputs,"PROTOCOL.zh.md","trial.mjs","../authoring/host.mjs",
  ...["authoring/story.js","authoring/story-track.js","index.js","bridge.js",
    ...["story_track","competition","motion","track","freshness","pacing"].map(s=>"visual/"+s+".py")].map(k=>"../../dsh-pulse/"+k)]
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async s=>[s,createHash("sha256").update(await readFile(file(s))).digest("hex")])))
const locked=await hashes()
const actorReady=Promise.withResolvers(),bound=Promise.withResolvers(),signal=AbortSignal.timeout(224000)
const root=await mkdtemp(join(tmpdir(),"pulse-tracks-"))
const log=[],region=[96,326,196,504]
let actor,reader,closed,host,app,prepared,truth,origin,frames,bytes
const command=rawInput=>host.ctx.commands.find(host.agent,"pulse").handler({agent:host.agent,rawInput,signal})
async function timeout(promise,ms=5000){
  let id;try{return await Promise.race([promise,new Promise((_,reject)=>{id=setTimeout(()=>reject(Error("Fixture timeout")),ms)})])}
  finally{clearTimeout(id)}
}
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
async function runCase({scenario,seed}){
  prepared=Promise.withResolvers();truth=Promise.withResolvers();frames=[];origin=0
  actor.stdin.write(`seed ${seed}\n`);await timeout(prepared.promise)
  // Refresh() completion can precede the new surface becoming capturable.
  await delay(140)
  const grant=await command("story track");assert.equal(grant.kind,"success",grant.text);assert.ok(origin)
  actor.stdin.write(`${origin} ${scenario} ${seed}\n`)
  const [offer]=(await invoke("list")).sources;assert.ok(offer.track && !offer.appSound && !offer.detail)
  const source=offer.source,sheet=await invoke("sheet",{source}),sheetMs=now()-origin
  const params={source,cell:1,region},start=now(),response=await invoke("track",params),trackMs=now()-start
  const {track}=response;assert.equal(track.identityVerified,false);assert.equal(frames.length,sheet.count)
  const repeated=await invoke("track",params);assert.deepEqual(repeated.track,track);assert.equal(repeated.image,response.image)
  assert.equal(frames.length,sheet.count)
  const facts=await timeout(truth.promise);assert.equal(facts.seed,seed)
  const row={scenario,seed,sheetMs,trackMs,sheet,bytes,frames:frames.slice(),track,image:response.image,facts:facts.facts}
  log.push(row);console.log(scenario,track.state,track.reason,track.matched,"/",sheet.count,Math.round(trackMs))
}
const kinds=["move","scale","occlusion","jump","cross","changed","blink","identical"]
let state=mode==="pilot"?5619:74208522
const draw=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return (state>>>5)%n}
const jobs=Array.from({length:mode==="pilot"?8:32},(_,i)=>({scenario:kinds[i%8],seed:10+draw(999000)}))
for(let i=jobs.length-1;i>0;i--){const j=draw(i+1);[jobs[i],jobs[j]]=[jobs[j],jobs[i]]}
const output=file(name+".json.gz")
try{
  await setup()
  for(const task of jobs)await runCase(task)
  const [offer]=(await invoke("list")).sources
  frames=[]
  // A new query is in flight while the human revokes the old clip.
  const pending=assert.rejects(invoke("track",{source:offer.source,cell:1,region:[94,323,197,505]}))
  await delay(55);const start=now();await command("stop");await pending
  const stopMs=now()-start;assert.deepEqual((await invoke("list")).sources,[])
  await assert.rejects(invoke("track",{source:offer.source,cell:1,region}))
  assert.deepEqual(await hashes(),locked)
  await writeFile(output,gzipSync(JSON.stringify({log,mode,region,locked,stopMs})),{flag:"wx"})
  console.log({stopMs,trials:log.length})
}finally{
  if(host)await host.close();if(app)await app.finished
  if(actor){actor.stdin.end();const kill=setTimeout(()=>actor.kill(),2000);await closed;clearTimeout(kill);reader.close()}
  await rm(root,{recursive:true,force:true,maxRetries:4})
}
