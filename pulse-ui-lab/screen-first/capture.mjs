import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {gzipSync,gunzipSync} from "node:zlib"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const settings=JSON.parse(await readFile("plan.json")),config=settings.live
const hash=b=>createHash("sha256").update(b).digest("hex")
const inputs=["plan.json","PROTOCOL.zh.md","capture.mjs","score.py","../authoring/host.mjs",
  ...["index.js","bridge.js","native/Studio.cs","native/Follow.cs","native/Window.cs","native/RecordPreview.cs","test/RasterTrial.cs",
  "visual/pixel_follow.py","visual/fluid_patch.py","visual/live_follow.py","authoring/live-follow.js","authoring/sense/live.js","authoring/sense/native.js"].map(f=>"../../dsh-pulse/"+f)]
const seal=async()=>Object.fromEntries(await Promise.all(inputs.map(async f=>[f,hash(await readFile(f))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
async function trial(exe,seed,index,shift,seconds,pick,strict=false){
  const selection=Promise.withResolvers();let audit,region,changes=0,queries=0
  const n=seed%3,w=[72,52,62][n],h=[64,46,54][n]
  region=[133,361,Math.round((64+w)/.48),Math.round((104+h)/.288)]
  const root=await mkdtemp(join(tmpdir(),"pulse24-real-")),truth=Promise.withResolvers(),preview=Promise.withResolvers(),started=Promise.withResolvers()
  const packets=[],decisions=[],checks=[];let native,origin,stop=null,active=false,host
  const openPanel=async(mode,onEvent,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[seed,index,+shift,seconds,+pick].join(":"),m=>{
      if(m.kind==="fixture-audit"){audit=m;return}
      if(m.kind==="follow-selection"&&m.region)selection.resolve(m.region)
      if(m.kind==="follow-replace")changes++
      if(m.kind==="fixture-truth"){truth.resolve(m);return}
      if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
      if(m.kind==="follow-started"){origin=m.origin;started.resolve()}
      if(m.kind==="follow-frame"){const {source,id,...rec}=m;packets.push({...rec,arrival:now()})}
      if(m.kind==="follow-error")stop={reason:m.reason,at:now()}
      return onEvent(m)
    },signal)
    return {...native,send:m=>{
      if(m.kind==="follow-feedback"){
        const {source,id,text,...e}=m;decisions.push({...e,resultAt:now()});
        if(active&&(decisions.length===1||e.status==="candidate"||decisions.length%8===0))checks.push(status())
      }
      if(m.kind==="follow-stop"&&!stop)stop={reason:m.reason,at:now()}
      native.send(m)
    }}
  }
  host=await open(root,"fixture:pixels",randomUUID(),{openPanel})
  const {ctx,agent}=host,signal=AbortSignal.timeout(seconds*1000+8500)
  const command=async rawInput=>{const r=await ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal});assert.equal(r.kind,"success",r.text);return r.text}
  const tool=ctx.tools.get("pulse_follow",agent),status=async()=>{queries++;return tool.execute({},{agent,signal})}
  try{
    assert.equal((await status()).status,"inactive");await command("uniform precise");await wait(preview.promise,3800)
    if(pick)region=await wait(selection.promise,1800)
    active=true;const opened=await command(strict?"follow "+region.join(","):"follow visual"+(pick?"":" "+region.join(","))+" seconds="+seconds);await wait(started.promise,3500)
    const reference=await wait(truth.promise,seconds*1000+2200);assert.equal(reference.inputs,0);assert.equal(reference.seed,seed)
    assert.equal(reference.controls,0);assert.equal(audit.uia,0)
    for(const packet of packets){assert.equal(packet.box,null);assert.equal(packet.state,"visual")}
    active=false;const final=await status(),readouts=await Promise.all(checks)
    for(const item of [...readouts,final]){
      assert.ok(!item.identityVerified&&!item.actionable)
      assert.doesNotMatch(JSON.stringify(item),/jpeg|fixture-a|fixture-b|pid|birth|dsh[.]record/i)
      assert.ok(!item.uia);if(item.region)assert.ok(item.ageMs<=(strict?190:120))
    }
    assert.ok(!final.region);assert.ok(stop);assert.ok(packets.length<=12*seconds)
    await command("stop");assert.equal((await status()).status,"inactive")
    return {seed,index,region,scene:config.cases[index],shift,seconds,pick,strict,uia:audit.uia,changes,queries,origin,opened,packets,decisions,reference,readouts,final,stop,revoked:true}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,620).catch(()=>native.close())}
    await wait(host.close(),4500);if(native)await wait(native.finished,3000)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
const binary=await compile("--raster-trial")
try{
  for(const group of process.argv.slice(2)){
    if(group==="seal"){await writeFile("live-lock.json",JSON.stringify(await seal(),null,2),{flag:"wx"});continue}
    const pilot=group==="pilot"||group==="smoke",extra=group==="smoke",long=group==="long"
    const start=extra?250100:long?settings.long.seeds[0]:config.seeds[group];assert.ok(start)
    const locked=pilot?null:await readFile("live-lock.json");if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    const index=[]
    for(let i=0;i<(long?2:extra?3:pilot?8:config.n);i++){
      const key=long?[3,1][i]:extra?[2,4,2][i]:i%8,seed=start+i,file=group+"-"+i+".run.gz";let content,row
      try{content=await readFile(file);row=JSON.parse(gunzipSync(content))}catch(e){
        if(e.code!=="ENOENT")throw e
        const strict=extra&&i===2
        row=await trial(binary.exe,seed,key,group==="second"||long,long?settings.long.seconds:strict?4:config.duration,!strict&&i%2===0,strict)
        row.lock=locked?hash(locked):null
        if(pilot&&!row.packets.length)throw Error("No preview evidence: "+JSON.stringify(row.stop))
        content=gzipSync(JSON.stringify(row));await writeFile(file,content,{flag:"wx"})
      }
      assert.equal(row.seed,seed);assert.equal(row.lock,locked?hash(locked):null)
      const {scene,final,stop,origin,packets}=row
      index.push({file,hash:hash(content),seed,scene,final,packets:packets.length,stopMs:Math.round(stop.at-origin)})
      console.log(group,i,scene,packets.length,final.frames,final.paused,final.segments,stop.reason,Math.round(stop.at-origin))
    }
    if(locked)assert.deepEqual(await seal(),JSON.parse(locked))
    await writeFile(group+"-capture.json",JSON.stringify(index,null,2),{flag:"wx"})
  }
}finally{await binary.clear()}
