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
assert.ok(["pilot","run","repeat"].includes(mode));assert.match(name,/^[a-z]+[0-9]+$/)
const file=n=>new URL(n,import.meta.url)
const native=["Servo","WarmRead","Vision","Window","RecordPreview","GridPreview","Studio","Storyboard"].map(k=>"../../dsh-pulse/native/"+k+".cs")
const inputs=["StateBoard.cs","../../dsh-pulse/test/WindowCheck.cs",...native]
const files=[...inputs,"PROTOCOL.zh.md","trial.mjs","../authoring/host.mjs",
  ...["authoring/story.js","authoring/story-track.js","authoring/story-state.js","index.js","bridge.js",
    ...["story_track","competition","motion","track","freshness","pacing"].map(s=>"visual/"+s+".py")].map(k=>"../../dsh-pulse/"+k)]
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async s=>[s,createHash("sha256").update(await readFile(file(s))).digest("hex")])))
const locked=await hashes()
const actorReady=Promise.withResolvers(),bound=Promise.withResolvers(),signal=AbortSignal.timeout(288000)
const root=await mkdtemp(join(tmpdir(),"pulse-states-"))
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
  const exe=await compile(root,"StateBoard",inputs.map(s=>fileURLToPath(file(s))),[speech,
    ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(fx,"WPF",n+".dll")),
    "System.Web.Extensions.dll","System.Windows.Forms.dll","System.Drawing.dll"])
  actor=spawn(exe,["scene"],{windowsHide:true,timeout:304000})
  closed=new Promise((res,rej)=>{actor.once("close",res);actor.once("error",rej)})
  actor.stderr.resume();actor.stdin.on("error",()=>{});reader=createInterface({input:actor.stdout})
  reader.on("line",line=>{const m=JSON.parse(line);if(m.kind==="actor")actorReady.resolve(m);else if(m.kind==="prepared")prepared.resolve();else truth.resolve(m)})
  const a=await timeout(actorReady.promise)
  host=await open(root,"lab:states",undefined,{images:true,openPanel:async(mode,receive,stop)=>{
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
  if(action==="list"||action==="state"){assert.equal(res.content.filter(b=>b.type==="image").length,0);return res.value}
  const image=res.content.filter(b=>b.type==="image");assert.equal(image.length,1)
  const text=JSON.parse(res.content.find(b=>b.type==="text").text)
  assert.ok(text.historical && text.source===more.source)
  assert.ok(!JSON.stringify(text).match(/jpeg|pixelsSeen|birth|[" ]pid[" ]/))
  const raw=await readFile(host.ctx.get("attachments").imageHostPath(image[0].attachment))
  return {...text,image:raw.toString("base64")}
}
let previous
async function runCase({scenario,seed}){
  prepared=Promise.withResolvers();truth=Promise.withResolvers();frames=[];origin=0
  actor.stdin.write(`seed ${seed}\n`);await timeout(prepared.promise);await delay(150)
  const grant=await command("story track");assert.equal(grant.kind,"success",grant.text);assert.ok(origin)
  actor.stdin.write(`${origin} ${scenario} ${seed}\n`)
  const [offer]=(await invoke("list")).sources;assert.ok(offer.track&&!offer.detail&&!offer.appSound)
  if(previous)await assert.rejects(invoke("state",previous))
  const source=offer.source,sheet=await invoke("sheet",{source}),sheetMs=now()-origin
  const query=now(),response=await invoke("track",{source,cell:1,region}),trackMs=now()-query
  const {track}=response;assert.ok(track.objectId);assert.equal(frames.length,sheet.count)
  assert.ok(!JSON.stringify(track).includes("jpeg"))
  const ticket={source,objectId:track.objectId}
  const listing=(await invoke("list")).sources[0]
  assert.deepEqual(listing.objects,[{objectId:track.objectId,fromCell:1}])
  const queries=[]
  for(let atMs=320;atMs<=1760;atMs+=80){
    for(const horizonMs of [48,80,160]){
      const params={...ticket,atMs,horizonMs}
      const start=now(),state=await invoke("state",params),costMs=now()-start
      assert.equal(state.historical,true);assert.equal(state.identityVerified,false)
      assert.ok(!state.verification && !state.attachment && !state.audio && !state.cells)
      const {verification,...same}=await invoke("state",{...params,verify:true})
      assert.deepEqual(state,same);assert.ok(verification)
      if(state.status==="observed")assert.ok(state.observed.readyMs<=atMs)
      else assert.ok(!state.observed && !state.forecast)
      queries.push({atMs,horizonMs,state,verification,costMs})
    }
  }
  assert.equal(track.untilReadyMs,frames[track.matched-1].readyMs)
  assert.equal(track.breakReadyMs,frames[track.matched]?.readyMs??null)
  if(track.breakReadyMs!==null){
    assert.equal((await invoke("state",{...ticket,atMs:track.breakReadyMs})).status,"interrupted")
  }
  await assert.rejects(invoke("state",{...ticket,horizonMs:80}))
  await assert.rejects(invoke("state",{...ticket,atMs:1950,horizonMs:80}))
  const terminal=await invoke("state",ticket)
  assert.equal(frames.length,sheet.count)
  const facts=await timeout(truth.promise);assert.equal(facts.seed,seed)
  log.push({scenario,seed,sheetMs,trackMs,sheet,bytes,frames:frames.slice(),track,image:response.image,queries,terminal,facts:facts.facts})
  previous=ticket
  console.log(scenario,track.state,track.reason,track.matched,terminal.status,queries.filter(v=>v.state.forecast?.status==="estimated").length)
}
const kinds=["drift","diagonal","pause","reverse","accelerate","corner","occlusion","twin"]
let state=mode==="pilot"?214551:mode==="run"?62844007:74574209
const draw=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return (state>>>5)%n}
const jobs=Array.from({length:mode==="pilot"?8:32},(_,i)=>({scenario:kinds[i%8],seed:10+draw(999000)}))
for(let i=jobs.length-1;i>0;i--){const j=draw(i+1);[jobs[i],jobs[j]]=[jobs[j],jobs[i]]}
const output=file(name+".json.gz")
try{
  await setup()
  for(const task of jobs)await runCase(task)
  await command("stop");await assert.rejects(invoke("state",previous))
  assert.deepEqual((await invoke("list")).sources,[])
  assert.deepEqual(await hashes(),locked)
  await writeFile(output,gzipSync(JSON.stringify({log,mode,region,locked})),{flag:"wx"})
  console.log({trials:log.length,queries:log.length*57})
}finally{
  if(host)await host.close();if(app)await app.finished
  if(actor){actor.stdin.end();const kill=setTimeout(()=>actor.kill(),2000);await closed;clearTimeout(kill);reader.close()}
  await rm(root,{recursive:true,force:true,maxRetries:4})
}
