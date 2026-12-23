import assert from "node:assert/strict"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {randomUUID,createHash} from "node:crypto"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {gzipSync,gunzipSync} from "node:zlib"
import {open} from "../authoring/host.mjs"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const config=JSON.parse(await readFile("plan.json")).live
const hash=b=>createHash("sha256").update(b).digest("hex")
const inputs=["plan.json","SCALE.zh.md","PROTOCOL.zh.md","capture.mjs","score.py","../authoring/host.mjs",
  ...["index.js","bridge.js","native/Studio.cs","native/Follow.cs","native/Window.cs","native/RecordPreview.cs","test/FollowCheck.cs",
  "visual/fluid_patch.py","visual/live_follow.py","authoring/live-follow.js","authoring/sense/live.js","authoring/sense/native.js"].map(f=>"../../dsh-pulse/"+f)]
const seal=async()=>Object.fromEntries(await Promise.all(inputs.map(async f=>[f,hash(await readFile(f))])))
function wait(p,ms){
  const timer=Promise.withResolvers(),id=setTimeout(()=>timer.reject(Error("fixture timeout")),ms)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(id))
}
async function trial(exe,seed,index,shift,uia=true,kind="regular"){
  const feedback=[],accepted=Promise.withResolvers();let stoppedAt=null
  const n=seed>=236300&&seed<240000?seed%3:0,w=[72,48,60][n],h=[64,44,54][n]
  const region=[129,333,Math.round((62+w)/.48),Math.round((96+h)/.288)]
  const root=await mkdtemp(join(tmpdir(),"pulse24-marked-")),truth=Promise.withResolvers(),preview=Promise.withResolvers(),started=Promise.withResolvers()
  const packets=[],decisions=[],checks=[];let native,origin,stop=null,active=false,host
  const openPanel=async(mode,onEvent,signal)=>{
    native=await launchPanel({exe,clear:async()=>{}},[seed,index,+shift].join(":"),m=>{
      if(m.kind==="fixture-status"){feedback.push({text:m.text,shown:m.shown});return}
      if(m.kind==="fixture-truth"){truth.resolve(m);return}
      if(m.kind==="state"&&m.stage==="preview"&&m.binding)preview.resolve()
      if(m.kind==="follow-started"){origin=m.origin;started.resolve()}
      if(m.kind==="follow-frame"){const {source,id,...rec}=m;packets.push({...rec,arrival:now()})}
      if(m.kind==="follow-frame"&&(kind==="empty"||kind==="gap"&&packets.length>4))return
      if(m.kind==="follow-error")stop={reason:m.reason,at:now()}
      return onEvent(m)
    },signal)
    return {...native,send:m=>{
      if(m.kind==="follow-feedback"){
        const {source,id,text,...e}=m;decisions.push({...e,resultAt:now()});
        if(active&&(decisions.length===1||e.status==="resumed"||decisions.length%8===0))checks.push(status())
        if(decisions.length===4)accepted.resolve()
      }
      if(m.kind==="follow-stop"&&!stop)stop={reason:m.reason,at:now()}
      native.send(m)
    }}
  }
  host=await open(root,"fixture:live",randomUUID(),{openPanel})
  const {ctx,agent}=host,signal=AbortSignal.timeout(12500)
  const command=async rawInput=>{const r=await ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal});assert.equal(r.kind,"success",r.text);return r.text}
  const tool=ctx.tools.get("pulse_follow",agent),status=()=>tool.execute({},{agent,signal})
  try{
    assert.equal((await status()).status,"inactive");await command("uniform precise");await wait(preview.promise,3800)
    active=true;const opened=await command("follow "+(uia?"uia ":"")+region.join(","));await wait(started.promise,3000)
    if(kind==="cancel"){
      await wait(accepted.promise,2000);stoppedAt=decisions.length;await command("stop");assert.equal((await status()).status,"inactive")
      assert.equal((await ctx.commands.find(agent,"pulse").handler({rawInput:"follow uia "+region.join(","),agent,signal})).kind,"error")
    }
    const reference=await wait(truth.promise,6200);assert.equal(reference.inputs,0);assert.equal(reference.seed,seed)
    active=false;const final=await status(),readouts=await Promise.all(checks)
    for(const item of [...readouts,final]){
      assert.ok(!item.identityVerified&&!item.actionable)
      assert.doesNotMatch(JSON.stringify(item),/jpeg|fixture-a|fixture-b|pid|birth|dsh[.]record/i)
      if(item.region)assert.ok(item.ageMs<=190)
    }
    assert.ok(!final.region);assert.ok(packets.length<=48)
    if(kind==="cancel"){assert.equal(stoppedAt,decisions.length);assert.equal(final.status,"inactive");assert.ok(feedback.some(f=>f.text.includes("已撤销")))}
    else{
      assert.ok(stop);if(kind==="empty")assert.equal(final.reason,"noFrame")
      if(kind==="gap")assert.equal(final.reason,"gap")
      if(kind==="regular"&&index===2&&uia){assert.equal(final.segments,2);assert.ok(final.paused>0)}
      if(kind==="regular"&&index===2&&!uia){assert.equal(final.segments,1);assert.equal(final.status,"stopped")}
      if(index===6){assert.equal(final.reason,"binding");assert.ok(feedback.some(f=>f.text.includes("控件或业务标记已变")))}
    }
    await command("stop");assert.equal((await status()).status,"inactive")
    return {seed,kind,scene:config.cases[index],uia,opened,final,observations:decisions.length,
      end:feedback.at(-1),reason:feedback.filter(f=>f.text.includes("帧，")||f.text.includes("已撤销")).at(-1),
      localBox:feedback.some(f=>f.shown),revoked:true,inputs:reference.inputs}
  }finally{
    if(native){native.send({kind:"stop"});await wait(native.finished,620).catch(()=>native.close())}
    await wait(host.close(),4500);if(native)await wait(native.finished,3000)
    await rm(root,{recursive:true,force:true,maxRetries:4})
  }
}
const binary=await compile("--follow-check")
try{
  const rows=[]
  for(const [index,uia,kind] of [[2,true,"regular"],[6,true,"regular"],[2,false,"regular"],[0,true,"cancel"],[0,false,"empty"],[0,false,"gap"]]){
    const outcome=await trial(binary.exe,241340+rows.length,index,false,uia,kind);rows.push(outcome)
    console.log(kind,index,uia,outcome.final.status,outcome.final.reason,outcome.observations,outcome.localBox,outcome.reason)
  }
  if(process.argv[2]==="record")await writeFile("marked.json",JSON.stringify(rows,null,2),{flag:"wx"})
}finally{await binary.clear()}
