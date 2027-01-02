import test from "node:test"
import assert from "node:assert/strict"
import {EventEmitter} from "node:events"
import {deflateSync,crc32} from "node:zlib"
import {setTimeout as delay} from "node:timers/promises"
import * as sdk from "dsh-pulse/sdk"
import {Programs,programTool} from "../authoring/program.js"
import {mountStageSkill} from "../authoring/stage-skill.js"
import {SessionJournals} from "../authoring/stage-journal.js"

// Synthetic frames and a virtual pointer. No network, game files, screen or credentials.
function picture(red){
  function chunk(type,data){
    const b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);b.write(type,4);data.copy(b,8)
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b
  }
  const hdr=Buffer.alloc(13);hdr.writeUInt32BE(40);hdr.writeUInt32BE(24,4);hdr[8]=8;hdr[9]=2
  const rgb=Buffer.alloc(121*24);rgb.set([red,22,33],1)
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",hdr),chunk("IDAT",deflateSync(rgb)),chunk("IEND",Buffer.alloc(0))])
}
const tap={action:"tap",x:6,y:5}
const effects=[{action:"tap",region:[0,0,500,500]}]
const click={locate:()=>tap,confirm:()=>true,idleMs:600}
const stage=(options={})=>({name:"stage",steps:[click],effects,tick:12,ms:1200,maxAgeMs:220,...options})
function fixture(t,{approve=()=>true,budget=12,visual=false,screenshot}={}){
  const life=new AbortController(),acts=[],requests=[]
  let reads=0,valid=true
  const page=Object.assign(new EventEmitter(),{isClosed:()=>false,viewportSize:()=>({width:40,height:24}),
    screenshot:async()=>picture(screenshot?.(++reads,acts.length)??(10+acts.length)),
    mouse:{move:async()=>{},down:async()=>acts.push("tap"),up:async()=>{}}})
  const source=sdk.pageSource(page,{clip:{x:0,y:0,width:40,height:24},signal:life.signal,limit:budget,
    gestures:["tap"],check:()=>valid,approve:plan=>{requests.push(plan);return approve(plan)}})
  const run=sdk.taskSession({source,signal:life.signal,visual})
  t.after(async()=>{await run.close();source.close();life.abort()})
  return {run,acts,requests,life,source,invalidate(){valid=false}}
}

test("continuous skill is a disposable DSH runtime registration and sdk exposes its installed path",()=>{
  const registry=new Map(),cleanup=[]
  mountStageSkill({inject(deps,setup){
    assert.deepEqual(deps,["skills"])
    setup({effect:f=>cleanup.push(f()),skills:{register(def){registry.set(def.name,def);return ()=>registry.delete(def.name)}}})
  }})
  const skill=registry.get(sdk.sdkInfo().skill)
  assert.equal(skill.source,"runtime");assert.match(skill.content,/pending/);assert.match(skill.content,/taskSession/)
  cleanup[0]();assert.equal(registry.size,0)
})

test("stage sessions reuse a source without extending its budget or reusing approval",async t=>{
  const {run,acts,requests}=fixture(t,{budget:3,visual:true})
  const first=await run.runStage(stage({steps:[click,click]})),second=await run.runStage(stage())
  assert.equal(first.sequence.confirmed,2);assert.equal(first.delta.type,"full");assert.equal(second.delta.type,"patch")
  assert.equal(first.timing.ackToNextInputMs.n,1);assert.ok(first.timing.firstDispatchMs>=first.timing.reviewMs)
  assert.equal(second.efficiency.actions,3);assert.equal(run.records().length,2)
  const overflow=await run.runStage(stage())
  assert.equal(overflow.reason,"declined");assert.equal(overflow.delta,undefined)
  assert.deepEqual(requests.map(p=>p.limit),[2,1]);assert.equal(acts.length,3)
  run.clearHistory();assert.equal(run.records().length,0)
})

test("pending prevents replay or continuation, even with a fresh plan",async t=>{
  const {run,acts}=fixture(t,{visual:true})
  const stopped=await run.runStage(stage({steps:[{...click,confirm:()=>false,idleMs:60},click]}))
  assert.equal(stopped.pending,true);assert.equal(stopped.reason,"sequence-stalled");assert.equal(stopped.delta,undefined)
  await assert.rejects(run.runStage(stage()),/review/);assert.equal(acts.length,1)
  assert.equal(run.reviewed("fake"),false);assert.equal(run.reviewed(stopped.reviewId),true)
  assert.equal(acts.length,1);assert.equal(run.hint(),null)
})

test("a planner may overlap observation, but a candidate cannot act or grant a later stage",async t=>{
  const {run,acts,requests}=fixture(t,{approve:()=>requests.length===1})
  const ready=Promise.withResolvers();let planning=false
  const work=run.runStage(stage({steps:[{...click,confirm:()=>planning&&acts.length===1}],
    anticipate:{ids:["shop","camp"],async prepare({signal}){
      assert.ok(!signal.aborted);planning=true;ready.resolve();return "shop"
    }}}))
  await ready.promise;assert.equal(run.hint(),null)
  assert.equal((await work).reason,"complete")
  assert.deepEqual(run.hint(),{id:"shop",authorized:false,dispatched:false,requiresFreshCheck:true})
  assert.equal((await run.runStage(stage())).reason,"declined");assert.equal(run.hint(),null)
  assert.equal(acts.length,1);assert.equal(requests.length,2)
})

test("stop, replacement, timeout, rejection and external cancellation invalidate candidates",async t=>{
  const {run,life}=fixture(t)
  const go=async (prepare,ttlMs=5000)=>run.runStage(stage({anticipate:{ids:["A"],prepare,ttlMs}}))
  await go(()=>"B");assert.equal(run.hint(),null)
  await go(async()=>{throw Error("unavailable")});assert.equal(run.hint(),null)
  await go(()=>"A",70);await delay(88);assert.equal(run.hint(),null)
  const deferred=Promise.withResolvers();let old
  await go(({signal})=>{old=signal;return deferred.promise})
  assert.equal(run.status().planning,true);await run.runStage(stage());assert.equal(old.aborted,true)
  deferred.resolve("A");await delay(0);assert.equal(run.hint(),null)
  await go(()=>"A");assert.equal(run.hint().id,"A");run.stop();assert.equal(run.hint(),null)
  await go(()=>"A");life.abort();assert.equal(run.hint(),null);await run.close()
  await assert.rejects(run.runStage(stage()))
})

test("a local choice needs a unique stable winner and its own receipt",async t=>{
  const {run,acts}=fixture(t,{screenshot:n=>[0,1,2,2,2,3][Math.min(5,n)]})
  const branch=sdk.localChoice([
    {when:f=>f.pixels[2]===1,locate:()=>{throw Error("ambiguous")},confirm:()=>false},
    {when:f=>f.pixels[2]===1||f.pixels[2]===2,locate:()=>tap,confirm:f=>f.pixels[2]===3}
  ])
  const r=await run.runStage(stage({steps:[branch]}));assert.equal(r.sequence.confirmed,1)
  assert.ok(r.frames>=5);assert.equal(acts.length,1)
  const ambiguous=sdk.localChoice([1,2].map(()=>({...click,when:()=>true})),{idleMs:65})
  assert.equal((await run.runStage(stage({steps:[ambiguous]}))).attempted,0);assert.equal(acts.length,1)
})

test("explicit vision deltas reconstruct BGRX exactly and lost or stale packets fail closed",()=>{
  const delta=sdk.frameDelta(),pixels=Buffer.alloc(65*34*4,127)
  const send=options=>delta.encode({pixels,width:65,height:34},options)
  const base=send();assert.equal(base.type,"full")
  const f=sdk.applyFrameDelta(null,base);assert.deepEqual(f.pixels,pixels)
  const same=send();assert.equal(same.type,"same");assert.equal(same.data,"")
  const s=sdk.applyFrameDelta(f,same);pixels[pixels.length-2]=88
  const patch=send();assert.equal(patch.type,"patch");assert.deepEqual(patch.region,[64,33,1,1])
  assert.throws(()=>sdk.applyFrameDelta(f,patch),/missing/)
  assert.throws(()=>sdk.applyFrameDelta(s,{...patch,region:[65,33,1,1]}),/bounds/)
  assert.deepEqual(sdk.applyFrameDelta(s,patch).pixels,pixels);assert.notDeepEqual(s.pixels,pixels)
  assert.throws(()=>sdk.applyFrameDelta(s,base),/Stale/)
  assert.equal(send({keyframe:true}).type,"full");delta.clear();assert.notEqual(send().stream,base.stream)
  assert.throws(()=>delta.encode({pixels,width:65,height:33}))
})

test("scope loss, no approval, and a blocked planner do not bypass the native executor",async t=>{
  const {run,acts}=fixture(t,{approve:()=>false});let calls=0
  const r=await run.runStage(stage({anticipate:{ids:["A"],prepare:()=>{calls++}}}))
  assert.equal(r.reason,"declined");assert.equal(calls,0);assert.deepEqual(acts,[])
  const other=fixture(t);other.invalidate();const lost=await other.run.runStage(stage())
  assert.ok(["stopped","source-ended"].includes(lost.reason));assert.equal(other.acts.length,0)
  const third=fixture(t);const never=new Promise(()=>{})
  const pending=await third.run.runStage(stage({anticipate:{ids:["A"],prepare:()=>never}}))
  assert.equal(pending.reason,"complete");await third.run.close();assert.equal(third.run.hint(),null)
})

test("aggregate counters cover handoffs without content; a pending input blocks merge suggestions",()=>{
  const a={startMs:10,endMs:42,actions:1,seen:1,complete:true,pending:false,secret:"private"}
  const b={...a,startMs:8042,endMs:8100}
  const r=sdk.summarizeStages([a,b])
  assert.equal(r.withinMs,90);assert.equal(r.betweenMs,8000);assert.equal(r.candidates[0].after,1)
  assert.ok(!JSON.stringify(r).includes("private"));assert.equal(r.authorized,false)
  assert.equal(sdk.summarizeStages([a,{...b,complete:false,pending:true}]).candidates.length,0)
  assert.throws(()=>sdk.summarizeStages([b,a]));assert.throws(()=>sdk.summarizeStages([{...a,actions:0}]))
})

test("Host counters stay under their Agent, workspace, channel and binding",async t=>{
  const journal=new SessionJournals(),agent={},ok={attempted:1,seen:1,reason:"complete"}
  journal.begin(agent,"A","page","one")(ok);journal.begin(agent,"A","page","one")(ok)
  assert.equal(journal.read(agent,"A").page.stages,2);assert.equal(journal.read(agent,"B").page.stages,0)
  assert.equal(journal.read({},"A").page.stages,0);assert.equal(journal.read(agent,"A").window.stages,0)
  journal.begin(agent,"A","page","two")(ok);assert.equal(journal.read(agent,"A").page.stages,1)
  const late=journal.begin(agent,"A","page","two");journal.clear(agent);late(ok)
  assert.equal(journal.read(agent,"A").page.stages,0)
  const programs=new Programs({},{});t.after(()=>programs.close())
  const context={agent,workspace:"A"},signal=AbortSignal.timeout(3000)
  assert.ok(programTool(()=>{}).parameters.properties.action.enum.includes("efficiency"))
  const response=await programs.invoke({action:"efficiency"},context,signal)
  assert.equal(response.window.stages,0);assert.equal(response.authorized,false);assert.equal(response.dispatched,false)
  assert.deepEqual(JSON.parse(JSON.stringify(response)),response,"empty summaries must be lossless JSON")
  assert.equal(response.windowAdvice,null);assert.equal(response.pageAdvice,null)
  await assert.rejects(programs.invoke({action:"efficiency",workspace:"B"},context,signal))
})

test("pause and stop remove speculative work without authorizing the next stage",async t=>{
  const {run,acts}=fixture(t)
  const entered=Promise.withResolvers();let plannerSignal
  const work=run.runStage(stage({steps:[{...click,confirm:()=>false,idleMs:100}],anticipate:{ids:["A"],
    async prepare({signal}){plannerSignal=signal;entered.resolve();return "A"}}}))
  await entered.promise;await assert.rejects(run.runStage(stage()),/busy/)
  assert.equal(run.pause(),true);assert.equal(plannerSignal.aborted,true);run.stop()
  const r=await work;assert.notEqual(r.reason,"complete");assert.ok(acts.length<=1);assert.equal(run.hint(),null)
})

test("a fresh local choice is still constrained by the approved effect area",async t=>{
  const {run,acts}=fixture(t)
  const branch=sdk.localChoice([{...click,when:()=>true,locate:()=>({...tap,x:35})},{...click,when:()=>false}])
  let plans=0
  const r=await run.runStage(stage({steps:[branch],anticipate:{ids:["A"],prepare:()=>{plans++;return "A"}}}))
  assert.equal(r.reason,"out-of-zone");assert.equal(acts.length,0);assert.equal(plans,0)
  await assert.rejects(run.runStage(stage({anticipate:{ids:["bad value"],prepare:()=>"x"}})))
  assert.equal(acts.length,0)
})

test("no implicit handoff frames or planner calls; opt-in state clears on reset",async t=>{
  const {run}=fixture(t);assert.equal((await run.runStage(stage())).delta,undefined)
  const visual=fixture(t,{visual:true}).run
  const first=await visual.runStage(stage());visual.resetVisual()
  const next=await visual.runStage(stage());assert.equal(next.delta.type,"full");assert.notEqual(first.delta.stream,next.delta.stream)
  assert.equal(visual.hint(),null)
})

test("the public efficiency command reads only its host session, without opening a panel",async t=>{
  const {installPulse}=await import("../index.js")
  const cleanup=[],commands=[],tools=[]
  const ctx={commands:{register(c){commands.push(c);return ()=>{}}},tools:{register(tool){tools.push(tool);return ()=>{}}},
    workspaceFiles:{scopeOf:async sessionId=>({sessionId,workspaceRoot:"one"})},storageDomain:{open(){throw Error("unexpected storage")}},
    inject(keys,mount){if(keys.includes("workspaceFiles")&&keys.includes("tools"))mount(ctx)},
    get(){},on(){},provide(){},effect:f=>cleanup.push(f())}
  t.after(async()=>{for(const fn of cleanup.reverse())await fn?.()})
  installPulse(ctx,()=>{throw Error("unexpected panel")})
  const pulse=commands.find(c=>c.name==="pulse"),env={agent:{id:"demo"},signal:AbortSignal.timeout(3000)}
  const answer=await pulse.handler({...env,rawInput:"efficiency"})
  assert.equal(answer.kind,"success",answer.text);assert.match(answer.text,/未记录/)
  const tool=tools.find(t=>t.name==="pulse_program")
  const metrics=await tool.execute({action:"efficiency"},env)
  assert.equal(metrics.historical,true);assert.equal(metrics.window.stages,0)
})
