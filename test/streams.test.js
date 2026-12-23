import test from "node:test"
import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"
import { Library } from "../authoring/library.js"
import { Observations } from "../authoring/streams.js"
import { PanelFeed } from "../authoring/panel-feed.js"

const descriptor={label:"test",fields:"number",leaseMs:5000,maxAgeMs:150,maxGapMs:500}
const source = "({observation:x,memory:m})=>({status:x<0?'pause':x===99?'done':'running',memory:(m??0)+x,value:(m??0)+x})"
const example={name:"first",input:{observation:1,memory:null,meta:{seq:1,deltaMs:null,elapsedMs:0}},
  expected:{status:"running",memory:1,value:1}}
const spec={action:"draft",id:"count",kind:"skill",base:"new",description:"sum",source,examples:[example]}

async function harness(t,definition=spec) {
  const table=new Map()
  table.put=async (k,d)=>table.set(k,d)
  const lib=new Library(table),feeds=new Observations(),owner={id:"A"},workspace="lab"
  t.after(async()=>{feeds.close();await lib.close()})
  const call=(args,agent=owner,root=workspace,signal)=>lib.call(root,args,signal,{owner:agent,workspace:root,feeds})
  async function adopt(item) {
    const d=await call(item)
    const checked=await call({action:"test",id:d.id,base:d.tag,rev:d.head})
    assert.equal(checked.lastCheck.failed,null)
    return call({action:"activate",id:d.id,base:checked.tag,rev:d.head})
  }
  let driver
  if (definition.driver) driver=await adopt({...spec,id:definition.driver.id,kind:"driver",source:"x=>x",
    examples:[{name:"forward",input:example.input,expected:example.input}]})
  const row=await adopt(definition)
  const watch=stream=>({action:"watch",id:row.id,rev:row.active,base:row.tag,stream})
  const grant=(f,options={})=>feeds.grant(owner,workspace,{...descriptor,...options},f)
  const open=(options={})=>{
    const ready=Promise.withResolvers();let removed=0
    const token=grant(send=>{ready.resolve(send);return ()=>removed++},options)
    const args=watch({source:token.source,durationMs:1500,limit:3})
    return {ready:ready.promise,token,args,removed:()=>removed}
  }
  return {lib,owner,call,row,watch,feeds,table,grant,open,driver}
}

const replay=(frames,initial=null)=>({frames,initial,periodMs:40,durationMs:1200})
const frame=(seq,observation=1)=>({seq,observation,at:performance.now()})

test("a single model call consumes multiple frames; memory is explicit and ephemeral",async t=>{
  const {call,watch,table}=await harness(t)
  const persisted=JSON.stringify([...table.values()])
  const one=await call(watch(replay([1,2,3],10)))
  assert.deepEqual([one.source,one.status,one.processed,one.value],["replay","done",3,16])
  const two=await call(watch(replay([2,99,200])))
  assert.deepEqual([two.reason,two.processed,two.value],["skill",2,101])
  const pause=await call(watch(replay([2,-1,9])))
  assert.deepEqual([pause.status,pause.value,pause.processed],["pause",null,2])
  assert.equal(JSON.stringify([...table.values()]),persisted)
  assert.ok(!Object.hasOwn(one,"memory"))
})

test("grants are single-use and bound to agent object and workspace",async t=>{
  const {call,owner,open}=await harness(t)
  const s=open()
  assert.equal((await call({action:"list"})).sources.length,1)
  assert.equal((await call({action:"list"},{id:owner.id})).sources.length,0)
  assert.equal((await call({action:"list"},owner,"other")).sources.length,0)
  await assert.rejects(call(s.args,{id:owner.id}),/source/)
  await assert.rejects(call(s.args,owner,"other"),/conflict/)
  const work=call(s.args),send=await s.ready
  await assert.rejects(call(s.args),/already active/)
  send(frame(7,99))
  const result=await work
  assert.equal(result.seq,7);assert.equal(result.value,99)
  assert.equal(s.removed(),1)
  await assert.rejects(call(s.args),/source/)
})

test("out-of-order, gap and missing evidence never return a prior result",async t=>{
  const {call,open}=await harness(t)
  for (const gap of [0,2]) {
    const s=open(),work=call(s.args),send=await s.ready
    send(frame(1));await delay(35);send(frame(1+gap))
    const out=await work
    assert.equal(out.reason,"order");assert.equal(out.value,null)
  }
  const s=open({maxGapMs:50}),job=call(s.args)
  ;(await s.ready)(frame(1))
  assert.equal((await job).reason,"silence")
  assert.equal(s.removed(),1)
})

test("new evidence during computation vetoes the entire update including its memory",async t=>{
  const {call,open}=await harness(t)
  const s=open(),job=call(s.args),send=await s.ready
  send(frame(1,99));send(frame(2,99))
  const r=await job
  assert.deepEqual([r.reason,r.value,r.processed],["superseded",null,0])
  assert.equal(s.removed(),1)
})

test("expired evidence is refused both on receipt and after the computation",async t=>{
  const slow={...spec,source:"x=>{if(x.observation===2){let z=0;for(let i=0;i<650000;i++)z+=i}return {status:'running',memory:1,value:1}}"}
  const {call,open}=await harness(t,slow)
  const s=open({maxAgeMs:5}),job=call(s.args),send=await s.ready
  const past=frame(1);await delay(15);send(past)
  const aged=await job
  assert.deepEqual([aged.reason,aged.value],["stale",null])
  const b=open({maxAgeMs:5}),w=call(b.args),publish=await b.ready
  publish(frame(1,2))
  const reply=await w
  assert.equal(reply.reason,"stale");assert.equal(reply.value,null)
})

test("stop, source replacement and disposal interrupt without late output",async t=>{
  const {call,open,feeds,owner}=await harness(t)
  for (const reason of ["cancel","replace","close"]) {
    const s=open(),work=call(s.args),send=await s.ready
    const check=assert.rejects(work)
    send(frame(1,99))
    if (reason==="cancel") feeds.revoke(owner)
    else if(reason==="replace")open()
    else feeds.close()
    await check
    assert.equal(s.removed(),1)
    send(frame(2,99))
  }
})

test("editing the skill or disabling its driver revokes an idle watch",async t=>{
  for(const key of ["skill","driver"]) {
    const {call,open,driver,row}=await harness(t,{...spec,driver:{id:"norm",rev:1}})
    const s=open(),job=call(s.args);await s.ready
    const check=assert.rejects(job)
    if (key==="driver") await call({action:"disable",id:driver.id,base:driver.tag})
    else await call({...spec,base:row.tag})
    await check
    assert.equal(s.removed(),1)
  }
})

test("ordinary functions and forged live frames do not qualify as observation skills",async t=>{
  const {call,watch}=await harness(t,{...spec,source:"x=>x",examples:[{name:"echo",input:1,expected:1}]})
  await assert.rejects(call(watch(replay([1]))),/observation skill/)
  await assert.rejects(call(watch({...replay([1]),source:"spoof"})),/Invalid/)
  await assert.rejects(call(watch({...replay([1]),durationMs:5000})),/Invalid/)
})

test("panel projection is opt-in, rejects a changed window and passes no text or pixels",async t=>{
  const {owner,grant,call,watch}=await harness(t,{...spec,source:"x=>({status:'done',memory:null,value:x.observation})",
    examples:[{...example,expected:{status:"done",memory:null,value:1}}]})
  const source=new PanelFeed()
  const offer=(agent,desc,subscribe)=>{assert.equal(agent,owner);return grant(subscribe,desc)}
  await assert.rejects(source.allow(owner,offer),/预览/)
  source.event({kind:"cut",id:7});source.event({kind:"state",mode:"window",stage:"preview"})
  assert.equal((await call({action:"list"})).sources.length,0)
  await source.allow(owner,offer)
  const [live]=(await call({action:"list"})).sources
  const job=call(watch({source:live.source,limit:1,durationMs:1100}))
  let seq=0
  const timer=setInterval(()=>source.event({kind:"observe",id:7,seq:++seq,workMs:2,delta:.25,text:"not for guests",jpeg:"forbidden"}),25)
  try {assert.deepEqual((await job).value,{workMs:2,delta:.25})} finally {clearInterval(timer)}
  await source.allow(owner,offer)
  source.event({kind:"cut",id:8})
  assert.deepEqual((await call({action:"list"})).sources,[])
})

test("switching preview while subscribed cancels the watch and rejects the old source",async t=>{
  const {owner,grant,call,watch}=await harness(t)
  const feed=new PanelFeed(), started=Promise.withResolvers()
  const offer=(_,desc,subscribe)=>grant(send=>{
    const dispose=subscribe(send)
    started.resolve()
    return dispose
  },desc)
  feed.event({kind:"cut",id:1});feed.event({kind:"state",mode:"window",stage:"preview"})
  await feed.allow(owner,offer)
  const [ticket]=(await call({action:"list"})).sources
  const args=watch({source:ticket.source,limit:3,durationMs:1100})
  const cancelled=assert.rejects(call(args),/cancel|abort/i)
  await started.promise
  feed.event({kind:"cut",id:2})
  feed.event({kind:"state",mode:"window",stage:"preview"})
  feed.event({kind:"observe",id:1,seq:1,delta:0,workMs:0})
  await cancelled
  await assert.rejects(call(args),/pulse observe/)
  assert.deepEqual((await call({action:"list"})).sources,[])
})
