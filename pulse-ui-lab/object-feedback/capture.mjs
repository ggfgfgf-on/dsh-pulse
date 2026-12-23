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
    const sheet=await story({action:"sheet",source});assert.ok(sheet.attachment)
    const before=performance.now();let discovered=null
    try{discovered=await story({action:"compare",source})}catch(e){if(!String(e.message).includes("没有稳定的自动起点"))throw e}
    const elapsedMs=performance.now()-before
    if(discovered){assert.equal(discovered.identityVerified,false);assert.equal(discovered.actionable,false);assert.deepEqual(await story({action:"compare",source}),discovered)}
    const truth=await wait(outcome.promise);assert.equal(truth.seed,seed);assert.equal(truth.style,style)
    const manual=await story({action:"compare",source,focus:truth.first})
    const rows=[]
    while(rows.length<meta.count){
      const nonce=randomUUID(),reply=Promise.withResolvers();pending={nonce,reply}
      driver.send({kind:"story-texture",source,id:epoch,nonce,sample:rows.length+1})
      const response=await wait(reply.promise,2500);assert.equal(response.sample,rows.length+1)
      assert.equal(response.source,source);rows.push(...response.rows);pending=null
    }
    const compare=(focus,fine)=>{
      const pass=new AppearanceReview(focus,fine)
      for(const r of rows)pass.push(r.texture,r.atMs,r.readyMs)
      const status=pass.result();pass.drop();return status
    }
    const coarse=compare(truth.first,false),fine=compare(truth.first,true)
    if(!meta.trimmed&&meta.lastMs>=1900)for(const key of Object.keys(fine))assert.equal(manual[key],fine[key],key)
    assert.equal(manual.identityVerified,false);assert.ok(!Object.hasOwn(manual,"attachment"))
    await cmd("stop");await assert.rejects(story({action:"compare",source}))
    const project=x=>{if(!x)return null;const {source,...rest}=x;return rest}
    return {seed,style:conf.cases[style],truth,detail:meta.detail,count:meta.count,lastMs:meta.lastMs,maxGapMs:meta.maxGapMs,
      trimmed:meta.trimmed,preview,elapsedMs,manual:project(manual),discovered:project(discovered),coarse,frames:rows,revoked:true}
  }finally{await host.close();if(driver)await driver.finished;await rm(dir,{recursive:true,force:true,maxRetries:3})}
}
const binary=await compile("--identity-check")
try{
  for(const split of process.argv.slice(2)){
    if(split==="seal"){await writeFile("capture-lock.json",JSON.stringify(await manifest(),null,2),{flag:"wx"});continue}
    const pilot=split==="pilot";assert.ok(Object.hasOwn(conf.seeds,split))
    const seal=pilot?null:await readFile("capture-lock.json");if(seal)assert.deepEqual(JSON.parse(seal),await manifest())
    const index=[]
    for(let j=0;j<(pilot?6:conf.n);j++){
      const seed=conf.seeds[split]+j,kind=j%conf.cases.length,file=split+"-"+j+".frames.gz"
      let item,bytes
      try{bytes=await readFile(file);item=JSON.parse(gunzipSync(bytes))}catch(e){
        if(e.code!=="ENOENT")throw e
        item=await trial(binary.exe,seed,kind,split==="second");item.seal=seal?digest(seal):null
        bytes=gzipSync(JSON.stringify(item));await writeFile(file,bytes,{flag:"wx"})
      }
      assert.equal(item.seed,seed);assert.equal(item.seal,seal?digest(seal):null)
      const {frames,...summary}=item;index.push({...summary,file,hash:digest(bytes)})
      console.log(split,j,item.style,item.count,item.manual.reason,item.coarse.reason,item.discovered?.initialCell,item.discovered?.reason)
    }
    if(seal)assert.deepEqual(JSON.parse(seal),await manifest())
    await writeFile(split+"-visual.json",JSON.stringify(index,null,1),{flag:"wx"})
  }
}finally{await binary.clear()}
