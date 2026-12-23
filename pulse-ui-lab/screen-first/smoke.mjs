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
async function trial(exe,seed,index,shift,seconds,pick,strict=false,mode="visual"){
  const hints=[],first=Promise.withResolvers();let cut=null
  const selection=Promise.withResolvers();let audit,region,changes=0,queries=0
  const n=seed%3,w=[72,52,62][n],h=[64,46,54][n]
  region=[133,361,Math.round((64+w)/.48),Math.round((104+h)/.288)]
  const root=await mkdtemp(join(tmpdir(),"pulse24-real-")),truth=Promise.withResolvers(),preview=Promise.withResolvers(),started=Promise.withResolvers()
  const packets=[],decisions=[],checks=[];let native,origin,stop=null,active=false,host
  const openPanel=async(mode,onEvent,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[seed,index,+shift,seconds,+pick].join(":"),m=>{
      if(m.kind==="fixture-hint"){hints.push(m);return}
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
        if(decisions.length===4)first.resolve()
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
    const cmd=mode==="uia"?"follow uia "+region.join(","):strict?"follow "+region.join(","):"follow visual"+(pick?"":" "+region.join(","))+" seconds="+seconds
    active=true;const opened=await command(cmd);await wait(started.promise,3500)
    if(mode==="cancel"){await wait(first.promise,3000);cut=decisions.length;await command("stop");assert.equal((await status()).status,"inactive")}
    const reference=await wait(truth.promise,seconds*1000+2200);assert.equal(reference.inputs,0);assert.equal(reference.seed,seed)
    assert.equal(reference.controls,0);assert.equal(audit.uia,mode==="uia"?1:0)
    for(const packet of packets){assert.equal(packet.box,null);assert.equal(packet.state,"visual")}
    active=false;const final=await status(),readouts=await Promise.all(checks)
    for(const item of [...readouts,final]){
      assert.ok(!item.identityVerified&&!item.actionable)
      assert.doesNotMatch(JSON.stringify(item),/jpeg|fixture-a|fixture-b|pid|birth|dsh[.]record/i)
      if(mode!=="uia")assert.ok(!item.uia);if(item.region)assert.ok(item.ageMs<=(strict?190:120))
    }
    assert.ok(!final.region);assert.ok(stop);assert.ok(packets.length<=12*seconds)
    if(mode==="cancel"){assert.equal(cut,decisions.length);assert.equal(final.status,"inactive")}
    else if(mode==="uia"){assert.ok(["provider","unbound","stale"].includes(final.reason));assert.equal(decisions.length,0)}
    else if(index===8){assert.equal(final.reason,"selection");assert.equal(decisions.length,0)}
    else if(strict){assert.equal(final.status,"stopped");assert.equal(final.segments,1)}
    else if(index===2){assert.equal(final.segments,2);assert.equal(final.status,"ended");assert.ok(hints.filter(x=>x.provisional&&x.box&&x.text.includes("外观候选")).length>2)}
    else assert.equal(final.status,"ended")
    await command("stop");assert.equal((await status()).status,"inactive")
    return {seed,index,mode,seconds,pick,strict,region,inputs:reference.inputs,controlCount:reference.controls,uia:audit.uia,
      opened,final,feedback:decisions.length,revoked:true,provisional:hints.filter(h=>h.provisional&&h.box).length,
      hint:hints.filter(h=>h.text.includes("帧，")).at(-1)?.text??null,redirected:hints.some(h=>h.text.includes("请把 /pulse"))}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,620).catch(()=>native.close())}
    await wait(host.close(),4500);if(native)await wait(native.finished,3000)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
const binary=await compile("--raster-trial")
try{
  const out=[]
  for(const [index,seconds,pick,mode] of [[2,5,true,"visual"],[8,4,true,"changed"],[2,4,false,"strict"],[1,4,false,"cancel"],[0,4,false,"uia"],[3,30,true,"visual"]]){
    const row=await trial(binary.exe,251100+out.length,index,true,seconds,pick,mode==="strict",mode)
    out.push(row);console.log(mode,index,row.feedback,row.final.reason,row.final.segments,row.uia,row.redirected)
  }
  if(process.argv[2]==="record")await writeFile("smoke.json",JSON.stringify(out,null,2),{flag:"wx"})
}finally{await binary.clear()}
