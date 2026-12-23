import assert from "node:assert/strict"
import {createHash,randomUUID} from "node:crypto"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {gzipSync,gunzipSync} from "node:zlib"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {compile,launchPanel} from "../../dsh-pulse/bridge.js"
import {open} from "../authoring/host.mjs"
import {AppearanceReview} from "../../dsh-pulse/authoring/appearance.js"
const conf=JSON.parse(await readFile("plan.json")).visual
const inputs=["plan.json","PROTOCOL.zh.md","capture.mjs","visual-score.py","../authoring/host.mjs",
 ...["index.js","bridge.js","native/Studio.cs","native/Storyboard.cs","native/Vision.cs","native/Window.cs","test/IdentityCheck.cs",
  "authoring/story.js","authoring/appearance.js","authoring/sense/advisors.js","authoring/sense/discovery.js","authoring/sense/auto-clock.js"].map(n=>"../../dsh-pulse/"+n)]
const digest=x=>createHash("sha256").update(x).digest("hex")
const manifest=async()=>Object.fromEntries(await Promise.all(inputs.map(async f=>[f,digest(await readFile(f))])))
function wait(p,t=6000){
  const timer=Promise.withResolvers();const handle=setTimeout(()=>timer.reject(Error("fixture deadline")),t)
  return Promise.race([p,timer.promise]).finally(()=>clearTimeout(handle))
}
async function trial(exe,seed,style,shift){
  const dir=await mkdtemp(join(tmpdir(),"pulse21-study-")),origin=Promise.withResolvers(),ready=Promise.withResolvers(),outcome=Promise.withResolvers(),bound=Promise.withResolvers()
  let driver,meta,pending,protocol,epoch,preview=0
  const route=async(mode,push,signal)=>{
    assert.equal(mode,"--dsh-precise")
    driver=await launchPanel({exe,clear:async()=>{}},[seed,style,+shift].join(":"),m=>{
      if(m.kind==="fixture-truth"){outcome.resolve(m);return}
      if(m.kind==="story-texture"&&pending?.nonce===m.nonce){pending.reply.resolve(m);return}
      if(m.kind==="state"&&m.binding&&m.stage==="preview")bound.resolve(true)
      if(m.kind==="observe")preview++
      if(m.kind==="cut")epoch=m.id
      if(m.kind==="story-started"){protocol=m.source;origin.resolve(m.origin)}
      if(m.kind==="story-ready"){meta=m;ready.resolve(m)}
      return push(m)
    },signal);return driver
  }
  const host=await open(dir,"fixture:appearance",randomUUID(),{openPanel:route,images:true})
  const {agent,ctx}=host,signal=AbortSignal.timeout(15000)
  const cmd=async rawInput=>{const result=await ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal});assert.equal(result.kind,"success",result.text);return result.text}
  const tool=ctx.tools.get("pulse_story",agent),story=options=>tool.execute(options,{agent,signal})
  try{
    await cmd("discover precise");await wait(bound.promise);const guide=await cmd("story inspect")
    await wait(origin.promise);await wait(ready.promise);assert.ok(meta.inspect&&meta.detail&&meta.count>=2)
    const source=protocol
    const listed=await story({action:"list"});assert.equal(listed.sources.length,1)
    const ticket=listed.sources[0];assert.equal(ticket.source,source);assert.equal(ticket.inspect,true)
    await assert.rejects(story({action:"compare",source}),/sheet/)
    const sheet=await story({action:"sheet",source:ticket.source});assert.ok(sheet.attachment)
    assert.equal(sheet.comparison.focusGrid[2][1],10);assert.ok(sheet.comparison.guide.includes("空间格"))
    const before=performance.now();let discovered=null
    try{discovered=await story({action:"compare",source})}catch(e){if(!String(e.message).includes("没有稳定的自动起点"))throw e}
    const elapsedMs=performance.now()-before
    if(discovered){assert.equal(discovered.identityVerified,false);assert.equal(discovered.actionable,false);assert.deepEqual(await story({action:"compare",source}),discovered)}
    const truth=await wait(outcome.promise);assert.equal(truth.seed,seed);assert.equal(truth.style,style)
    const manual=await story({action:"compare",source,focus:truth.first})
    assert.equal(manual.state,style===1?"consistent":"interrupted")
    assert.match(manual.message,style===1?/外观连续/:/不能|断点|另选/)
    assert.ok(!manual.identityVerified&&!manual.actionable)
    const smoke={type:conf.cases[style],guide,cell:manual.initialCell,via:manual.selection,notice:manual.message,auto:!!discovered,
      anchor:sheet.comparison.autoAnchor,anchorAfter:sheet.comparison.anchorAfterMs,frames:meta.count}
    await cmd("stop");await assert.rejects(story({action:"compare",source}));return smoke
  }finally{await host.close();if(driver)await driver.finished;await rm(dir,{recursive:true,force:true,maxRetries:3})}
}
const binary=await compile("--identity-check")
try{
  const items=[]
  for(const style of [1,3])items.push(await trial(binary.exe,21201+style,style,false))
  console.log(items)
  if(process.argv[2]==="record")await writeFile("smoke.json",JSON.stringify(items,null,2),{flag:"wx"})
}finally{await binary.clear()}
