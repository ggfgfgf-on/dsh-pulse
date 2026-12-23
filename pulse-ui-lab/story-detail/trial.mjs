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
assert.ok(["run","pilot"].includes(mode));assert.match(name,/^[a-z]+[0-9]+$/)
const file=n=>new URL(n,import.meta.url)
const native=["Servo","WarmRead","Vision","Window","RecordPreview","GridPreview","Studio","Storyboard"].map(k=>"../../dsh-pulse/native/"+k+".cs")
const inputs=["DetailCheck.cs","../../dsh-pulse/authoring/sense/Wasapi.cs","../../dsh-pulse/test/WindowCheck.cs",...native]
const files=[...inputs,"PROTOCOL.zh.md","trial.mjs","../authoring/host.mjs",
  ...["authoring/story.js","authoring/story-audio.js","authoring/sense/native.js","authoring/sense/acoustics.js","index.js","bridge.js"].map(k=>"../../dsh-pulse/"+k)]
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async key=>[key,createHash("sha256").update(await readFile(file(key))).digest("hex")])))
const locked=await hashes()
async function binary(root){
  const net=join(process.env.SystemRoot,"Microsoft.NET"),fx=join(net,"Framework64/v4.0.30319")
  const gac=join(net,"assembly/GAC_MSIL/System.Speech")
  const speech=join(gac,(await readdir(gac)).find(s=>s.startsWith("v4.0_4.")),"System.Speech.dll")
  return compile(root,"DetailCheck",inputs.map(s=>fileURLToPath(file(s))),[speech,
    ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(fx,"WPF",n+".dll")),
    "System.Web.Extensions.dll","System.Windows.Forms.dll","System.Drawing.dll"])
}
async function timed(task,limit=6500){
  let timer
  try{return await Promise.race([task,new Promise((_,rej)=>{timer=setTimeout(()=>rej(Error("fixture timed out")),limit)})])}
  finally{clearTimeout(timer)}
}
const actors=[],log=[],samples=[],signal=AbortSignal.timeout(100000)
const root=await mkdtemp(join(tmpdir(),"pulse-paired-"))
let host,app,start,readyAt,cache
async function actor(exe){
  const child=spawn(exe,["scene"],{windowsHide:true,timeout:115000})
  const closed=new Promise((res,rej)=>{child.once("close",res);child.once("error",rej)})
  const first=Promise.withResolvers(),reader=createInterface({input:child.stdout});let truth
  const owned={child,reader,closed,emit(origin,mode,seed){
    truth=Promise.withResolvers();child.stdin.write([origin,mode,seed].join(" ")+"\n");return truth.promise
  }}
  actors.push(owned);child.stderr.resume();child.stdin.on("error",()=>{})
  reader.on("line",line=>{const m=JSON.parse(line);if(m.kind==="actor")first.resolve(m);else if(m.kind==="truth")truth.resolve(m)})
  const id=await timed(first.promise)
  owned.target=[child.pid,id.birth,id.handle].join("|");return owned
}
const command=rawInput=>host.ctx.commands.find(host.agent,"pulse").handler({agent:host.agent,rawInput,signal})
async function invoke(action,more={}){
  const args={action,...more}
  const block=await host.ctx.tools.execute({agent:host.agent,signal,calls:[{type:"tool-call",name:"pulse_story",id:randomUUID(),arguments:JSON.stringify(args)}]})
  const r=block.results[0].result
  if(r.isError)throw Error(r.error?.message??"Rejected by host")
  if(action==="list")return r.value
  const images=r.content.filter(b=>b.type==="image");assert.equal(images.length,1)
  const ref=images[0].attachment;assert.equal(ref.attachmentId,r.value.attachment.attachmentId)
  const meta=JSON.parse(r.content.find(b=>b.type==="text").text)
  assert.ok(meta.historical && meta.source===args.source)
  assert.ok(!JSON.stringify(meta).match(/peakHz|peakDb|pcm16|[" ]pid[" ]|birth|recordingBytes/))
  const bytes=await readFile(host.ctx.get("attachments").imageHostPath(ref))
  return {...meta,png:bytes.toString("base64"),size:[ref.width,ref.height]}
}
async function trial(target,other,kind,seed){
  const sound=!["plain","silentGrant"].includes(kind),detail=!["plain","audioOnly"].includes(kind)
  const input="story"+(sound?" app":"")+(detail?" detail":"")
  samples.length=0;start=0;const reply=await command(input);assert.equal(reply.kind,"success",reply.text);assert.ok(start>0)
  const truth=target.emit(start,kind,seed),background=kind==="other"?other.emit(start,"decoy",seed):Promise.resolve()
  const {sources}=await invoke("list");assert.equal(sources.length,1)
  const {source}=sources[0];assert.equal(sources[0].detail,detail);assert.equal(sources[0].appSound,sound)
  await assert.rejects(invoke("crop",{source,cell:1,region:[500,200,990,500]}))
  const sheet=await invoke("sheet",{source}),elapsed=now()-start
  assert.equal(!!sheet.audio,sound);assert.equal(!!sheet.detail,detail)
  assert.equal(sheet.count,samples.filter(x=>x.kind==="story").length)
  const record={kind,seed,elapsed,fetchMs:now()-readyAt,cache,sheet,crops:[],zooms:[],
    timings:samples.filter(m=>m.at>=start && m.at<start+2000).map(m=>({...m,at:m.at-start}))}
  for(const cell of sheet.cells){
    const z=await invoke("zoom",{source,cell:cell.cell});assert.deepEqual(z.cells,[cell])
    record.zooms.push(z)
    if(!cell.hasDetail)continue
    for(const region of [[500,220,940,520],[500,540,940,850]]){
      const clock=now()
      const c=await invoke("crop",{source,cell:cell.cell,region})
      assert.deepEqual(c.cells,[cell]);record.crops.push({...c,region,ms:now()-clock})
    }
  }
  if(detail){
    await assert.rejects(invoke("crop",{source,cell:1,region:[0,0,1000,1000]}))
    const first=record.crops[0],again=await invoke("crop",{source,cell:first.cells[0].cell,region:first.region})
    assert.equal(again.png,first.png)
  }else await assert.rejects(invoke("crop",{source,cell:1,region:[500,220,940,520]}))
  const facts=await timed(truth);assert.equal(facts.seed,seed);await timed(background)
  record.events=facts.entries;assert.equal(record.events.length,2)
  log.push(record)
}

try{
  const exe=await binary(root),target=await actor(exe),other=await actor(exe)
  const first=Promise.withResolvers()
  host=await open(root,"lab:detail",undefined,{images:true,openPanel:async(mode,receive,stop)=>{
    app=await launchPanel({exe,clear:async()=>{}},target.target,m=>{
      if(m.kind==="story"||m.kind==="preview"){samples.push(m);return}
      if(m.kind==="observe")first.resolve()
      if(m.kind==="story-started")start=m.origin
      if(m.kind==="story-ready"){cache=m.bytes;readyAt=now()}
      if(m.kind==="ask" || m.mic)throw Error("Unexpected external request")
      return receive(m)
    },stop);return app
  }})
  const openResult=await command("uniform precise");assert.equal(openResult.kind,"success",openResult.text)
  await timed(first.promise)
  assert.equal((await command("story mix")).kind,"error")
  assert.equal((await command("story mic")).kind,"error")
  const order=["aligned","late","early","quiet","other","silentGrant","audioOnly","plain"]
  for(let rep=0;rep<(mode==="run"?4:1);rep++){
    for(let j=0;j<order.length;j++)await trial(target,other,order[(j+rep)%order.length],(mode==="run"?719310:70231)+rep*1000+j*47)
    console.log("completed",log.length,log.slice(-order.length).map(r=>[r.kind,r.sheet.count,r.sheet.audio?.status,r.sheet.audio?.events.length]))
  }
  const armed=await command("story detail app");assert.equal(armed.kind,"success",armed.text)
  const old=(await invoke("list")).sources[0]
  const revoked=assert.rejects(invoke("sheet",{source:old.source}));await delay(100)
  const at=now();await command("stop");await revoked;const stopMs=now()-at
  assert.deepEqual((await invoke("list")).sources,[])
  assert.deepEqual(locked,await hashes())
  await writeFile(file(name+".json.gz"),gzipSync(JSON.stringify({mode,locked,log,stopMs})),{flag:"wx"})
  console.log({stopMs,trials:log.length})
}finally{
  if(host)await host.close();if(app)await app.finished
  for(const a of actors){a.child.stdin.end();const kill=setTimeout(()=>a.child.kill(),2000);await a.closed;clearTimeout(kill);a.reader.close()}
  await rm(root,{recursive:true,force:true,maxRetries:5})
}
