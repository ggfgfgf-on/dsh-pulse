import test from "node:test"
import {commonOffset,alignEvents} from "../authoring/sense/clock-series.js"
import assert from "node:assert/strict"
import {Senses} from "../authoring/sense/hub.js"
import {Observations} from "../authoring/streams.js"
import {GrantClock} from "../authoring/field.js"

function rig(t,probe){
  const feeds=new Observations(),agent={id:"fixture"},root="fixture-workspace",scope={sessionId:agent.id,workspaceRoot:root}
  const senses=new Senses(feeds,{workspaceFiles:{scopeOf:()=>scope}})
  const register=()=>senses.readers.register({name:"timer",open:()=>assert.fail("No application read"),probeClock:probe})
  const unregister=register()
  const cmd=(op="listen clock timer")=>senses.command(op,null,agent,root,AbortSignal.timeout(2500))
  const list=(w=root,a=agent)=>senses.invoke({action:"list"},a,w,AbortSignal.timeout(500))
  t.after(async()=>{feeds.close();await senses.close()})
  return {cmd,scope,agent,root,list,register,unregister,senses}
}

test("clock command probes only the opted-in callback; list is historical and scoped",async t=>{
  let seq=0;const ids=new Set()
  const {cmd,list,agent,root,senses,unregister}=rig(t,({id,signal})=>{
    assert.ok(!signal.aborted);ids.add(id)
    return {id,generation:"device-a",sequence:++seq,stamp:performance.now()+800000}
  })
  assert.match(await cmd("listen sources"),/listen clock timer/);assert.deepEqual((await list()).clocks,["timer"])
  await assert.rejects(senses.invoke({action:"clock",source:"timer"},agent,root,AbortSignal.timeout(50)))
  assert.equal(seq,0);assert.match(await cmd(),/6 次应答连续/);assert.equal(ids.size,6)
  const {lastClockCheck:r,sources}=await list();assert.deepEqual(sources,[])
  assert.ok(r.historical&&!r.physicalDevicesVerified&&!r.authorized&&!r.verified&&r.probes===6)
  assert.ok(r.uncertaintyMs>=0&&r.uncertaintyMs<=r.worstRoundTripMs)
  assert.doesNotMatch(JSON.stringify(r),/device-a|stamp|generation|sequence/)
  r.probes=0;assert.equal((await list()).lastClockCheck.probes,6)
  assert.equal((await list(root,{id:agent.id})).lastClockCheck,null)
  assert.equal((await list("moved")).lastClockCheck,null);assert.equal((await list()).lastClockCheck,null)
  await cmd();unregister();assert.equal((await list()).lastClockCheck,null)
  await assert.rejects(cmd(),/不支持独立校时/)
})

test("malformed, replayed, mixed generation and shifted responses never yield a partial success",async t=>{
  for(const bad of [q=>({...q,id:crypto.randomUUID()}),q=>({...q,sequence:1}),q=>({...q,generation:"b"}),
    q=>({...q,stamp:q.stamp+500}),q=>({...q,stamp:0}),q=>({...q,sentMs:123}),()=>{throw Error("fixture-private") }]){
    let seq=0;const x=rig(t,({id})=>{const msg={id,generation:"a",sequence:++seq,stamp:performance.now()};return seq===2?bad(msg):msg})
    await assert.rejects(x.cmd(),err=>/校时未通过/.test(err.message)&&!err.message.includes("fixture-private"))
    assert.equal((await x.list()).lastClockCheck,null);assert.equal(seq,2)
  }
})

test("stop, source switch, unregister and workspace change cancel an in-flight diagnostic",async t=>{
  for(const mode of ["stop","switch","unregister","workspace"]){
    const pending=Promise.withResolvers(),entered=Promise.withResolvers()
    const x=rig(t,({id,signal})=>{entered.resolve({id,signal});return pending.promise})
    const call=assert.rejects(x.cmd());const {id,signal}=await entered.promise
    if(mode==="stop")x.senses.revoke(x.agent)
    if(mode==="switch")await assert.rejects(x.cmd("listen api missing"))
    if(mode==="unregister")x.unregister()
    if(mode==="workspace")x.scope.workspaceRoot="other"
    pending.resolve({id,sequence:1,generation:1,stamp:performance.now()});await call
    assert.ok(signal.aborted);assert.equal((await x.list()).lastClockCheck,null)
  }
})

test("a broken probe envelope cannot report yesterday’s bound",()=>{
  const c=new GrantClock();assert.equal(c.uncertaintyMs(),null)
  c.read({sentMs:0,receivedMs:3,remoteMs:20,sampleMs:20},0,4,1);assert.equal(c.uncertaintyMs(),3)
  c.read({sentMs:20,receivedMs:21,remoteMs:38,sampleMs:38},20,22,1);assert.equal(c.uncertaintyMs(),1)
  assert.throws(()=>c.read({sentMs:45,receivedMs:46,remoteMs:90,sampleMs:90},45,47,1))
  assert.equal(c.uncertaintyMs(),null)
})

test("clock help and errors disclose the one-shot grant revocation without stopping a scene",async t=>{
  const x=rig(t,()=>assert.fail("unsupported clock should not send a probe"))
  assert.match(await x.cmd("listen sources"),/一次性来源授权.*场景跟随/)
  x.senses.readers.register({name:"local",open:()=>({binding:{instance:"one",version:"v1",context:"unit"},read(){}})})
  await x.cmd("listen api local");assert.equal((await x.list()).sources.length,1)
  await assert.rejects(x.cmd("listen clock local"),/一次性来源授权已撤销.*场景跟随/)
  assert.equal((await x.list()).sources.length,0)
  await assert.rejects(x.cmd("listen clock"),/用法.*一次性来源授权已撤销/)
})

test("a precise interior clock sample constrains both slow ends without losing drift uncertainty",()=>{
  const v=commonOffset([{at:0,lowMs:0,highMs:35},{at:1000,lowMs:14,highMs:15},{at:2000,lowMs:0,highMs:35}])
  assert.ok(v.low<=-15.1&&v.low>=-15.102);assert.ok(v.high>=-13.9&&v.high<=-13.898)
  assert.throws(()=>commonOffset([{at:0,lowMs:0,highMs:1},{at:1500,lowMs:8,highMs:10}]))
})

test("events must fit the actual intersection, not just their individual source",()=>{
  const lane=(source,hostStart,hostEnd)=>({source,hostStart,hostEnd,offsetRange:{low:-2,high:2},fromRound:2,toRound:5})
  const summary={finished:true,watch:true,common:true,alignment:[lane("a",200,2700),lane("b",500,3200)]}
  const ev=(source,stampMs)=>({source,stampMs,uncertaintyMs:3})
  assert.throws(()=>alignEvents(summary,[ev("a",400),ev("b",550)]),/共同连续/)
  assert.throws(()=>alignEvents(summary,[ev("a",520),ev("b",2698)]),/共同连续/)
  const x=alignEvents(summary,[ev("a",510),ev("b",514),ev("b",580)])
  assert.equal(x.commonSpanMs,2200);assert.equal(x.pairs[0].order,"uncertain")
  assert.equal(x.pairs[1].order,"before");assert.equal(x.times[0].earliestMs,5);assert.equal(x.causal,false)
  summary.alignment[1].fromRound++;assert.throws(()=>alignEvents(summary,[ev("a",520),ev("b",570)]))
})
