import test from "node:test"
import assert from "node:assert/strict"
import {setTimeout as sleep} from "node:timers/promises"
import {Senses} from "../authoring/sense/hub.js"
import {Observations} from "../authoring/streams.js"

const agent={id:"owner"},root="test"
function rig(t){
  const workspace={sessionId:agent.id,workspaceRoot:root},feeds=new Observations()
  const senses=new Senses(feeds,{workspaceFiles:{scopeOf:async()=>workspace}})
  t.after(async()=>{feeds.close();await senses.close()})
  const row={key:"row1",role:"row",state:"current",label:"one"}
  const binding={instance:"instance",version:"v1",context:"jobs"}
  let rev=1,reads=0
  const read=()=>({binding,revision:rev,items:[row]})
  const command=(raw="listen api queue")=>senses.command(raw,null,agent,root,AbortSignal.timeout(3500))
  const allow=async raw=>{await command(raw);return feeds.list(agent,root)[0].source}
  const sample=(source,opts={})=>senses.invoke({action:"sample",source,mode:"once",durationMs:300,...opts},agent,root,AbortSignal.timeout(3500))
  const install=(get=read)=>senses.readers.register({name:"queue",open:()=>({binding,read:async args=>{reads++;return get(args,reads)}})})
  return {senses,read,row,binding,workspace,feeds,allow,command,sample,install,set:v=>{rev=v},reads:()=>reads}
}

test("source swap, stale event, duplicate row and foreign workspace discard results",async t=>{
  const x=rig(t);let dispose=x.install()
  const old=await x.allow();await assert.rejects(x.command("listen api absent"));await assert.rejects(x.sample(old))
  dispose();dispose=x.install((_,n)=>({...x.read(),revision:3-n}))
  await assert.rejects(x.sample(await x.allow(),{mode:"event"}),/来源/);dispose()
  dispose=x.install(()=>({...x.read(),items:[x.row,x.row]}))
  await assert.rejects(x.sample(await x.allow()),/重复/);dispose()
  x.install();const k=await x.allow();x.workspace.workspaceRoot="other"
  await assert.rejects(x.sample(k),/来源/)
})

test("collect is single use and projects only selected channels",async t=>{
  const x=rig(t);x.install()
  const id=await x.allow("listen api queue text")
  for(const opts of [{channels:["audio"]},{channels:["text"]},{tags:true},{native:true}])await assert.rejects(x.sample(id,opts))
  const r=await x.sample(id,{channels:["structure"]})
  assert.equal(x.reads(),1);assert.equal(r.verified,false);assert.equal(r.values.text,undefined)
  assert.equal(r.values.structure.items[0].label,undefined);await assert.rejects(x.sample(id))
  await assert.rejects(x.command("listen api https://invalid.example"))
})

test("cancel and unregister interrupt the actual request; arguments cannot manufacture an API",async t=>{
  const x=rig(t)
  for(const kind of ["stop","unregister"]){
    const started=Promise.withResolvers();let released=false
    const dispose=x.install(async({signal})=>{started.resolve();try{await sleep(1000,null,{signal})}finally{released=true}})
    const id=await x.allow(),pending=assert.rejects(x.sample(id));await started.promise
    if(kind==="stop")x.feeds.revoke(agent);else dispose()
    await pending;assert.ok(released);dispose()
  }
  await assert.rejects(x.senses.invoke({action:"sample",source:"queue",url:"http://example.invalid/"},agent,root,AbortSignal.timeout(500)))
})

test("event notices a same-key state change and rejects unprojected fields",async t=>{
  const x=rig(t)
  const dispose=x.install((_,n)=>({...x.read(),items:[{...x.row,state:n===1?"pending":"ready"}]}))
  const r=await x.sample(await x.allow(),{mode:"event"});assert.equal(r.reason,"event");assert.equal(r.sequence,2)
  dispose();x.install(()=>({...x.read(),items:[{...x.row,arbitraryExtra:true}]}))
  await assert.rejects(x.sample(await x.allow()),/来源/)
})

test("reader names cannot masquerade as optional label or history grants",async t=>{
  const x=rig(t)
  for(const name of ["text","history"]){
    const drop=x.senses.readers.register({name,open:async()=>({binding:x.binding,read:x.read})})
    const r=await x.command("listen api "+name)
    assert.doesNotMatch(r,/可见标签|保存已核验统计/)
    assert.match(await x.command("listen"),/listen dom|浏览器工具/)
    const offered=x.feeds.list(agent,root)[0];assert.ok(offered)
    await assert.rejects(x.command("listen api missing"),/撤销.*listen sources/)
    await assert.rejects(x.sample(offered.source));drop()
  }
})

test("remote time bracket bounds freshness, stale clocks and uncertainty fail closed",async t=>{
  const x=rig(t);let delay=45
  x.install(()=>{const local=performance.now();return {...x.read(),clock:{sentMs:local,receivedMs:local,remoteMs:93000,sampleMs:93000-delay}}})
  const r=await x.sample(await x.allow());assert.ok(r.ageMs>=45);assert.equal(r.time.basis,"bounded-remote")
  delay=390;await assert.rejects(x.sample(await x.allow()))
  delay=-1;await assert.rejects(x.sample(await x.allow()))
})

test("structural comparison distinguishes scrolling from replacement and reordered rows",async t=>{
  const x=rig(t)
  x.install((_,n)=>({...x.read(),items:[{...x.row,instance:"row",box:[20,20*n,40,20*n+18]},
    {...x.row,key:"other",instance:"rev-"+n},{...x.row,key:"local:"+n}]}))
  const r=await x.sample(await x.allow(),{mode:"event"})
  assert.deepEqual(r.changes,{moved:["row1"],replaced:["other"],changed:[],appeared:[],missing:[],verified:false})
})

test("semantic search consumes a text grant, requires two observations, and never approves",async t=>{
  const x=rig(t);x.install(()=>({...x.read(),items:[{...x.row,instance:"row-one",box:[12,34,75,59]}]}))
  const target={role:"row",label:"one"}
  await assert.rejects(x.sample(await x.allow(),{target,mode:"window"}))
  const id=await x.allow("listen api queue text")
  const sample=await x.sample(id,{target,mode:"window",durationMs:270})
  assert.ok(sample.sequence>=2);assert.equal(sample.semantic.status,"candidate");assert.equal(sample.semantic.authorized,false)
  await assert.rejects(x.sample(id,{target,mode:"window"}))
})

// Charge time to a fake monotonic clock, leaving the real cancellation timer armed.
// This avoids relying on millisecond scheduler precision near the end of the window.
function controlledTime(t){
  let now=0
  t.mock.method(performance,"now",()=>now)
  return ms=>{now+=ms}
}

for(const mode of ["window","event"])test(`structured ${mode}: leave a read budget after the last pause`,async t=>{
  const x=rig(t),advance=controlledTime(t)
  x.install((_,n)=>{
    if(n>2)throw Error("third probe would cross the deadline")
    advance(n===1?13:278)
    return {...x.read(),items:[{...x.row,instance:"r",box:[0,0,20,10]}]}
  })
  const id=await x.allow("listen api queue text")
  const value=await x.sample(id,{mode,durationMs:390,target:{role:"row",label:"one"}})
  assert.equal(x.reads(),2);assert.equal(value.sequence,2)
  assert.equal(value.semantic.status,"candidate");assert.equal(value.semantic.authorized,false)
  assert.equal(value.status,mode==="event"?"no-event":"observed")
  await assert.rejects(x.sample(id))
})

test("structured window rechecks time after a late wake and does not invent a second observation",async t=>{
  const x=rig(t),advance=controlledTime(t)
  x.install((_,n)=>{
    if(n!==1)throw Error("cannot read when only 5 ms remain")
    setTimeout(()=>advance(245),10)
    return {...x.read(),items:[{...x.row,instance:"r",box:[0,0,20,10]}]}
  })
  const id=await x.allow("listen api queue text")
  const r=await x.sample(id,{mode:"window",durationMs:250,target:{role:"row",label:"one"}})
  assert.equal(r.sequence,1);assert.equal(r.semantic.reason,"need-second-read")
  assert.equal(r.semantic.authorized,false);assert.equal(x.reads(),1)
})

test("structured window never returns a prior sample on a failed or revoked next read",async t=>{
  for(const fault of ["source","expired","revoked","timeout"]){
    const x=rig(t),pending=Promise.withResolvers();let aborted=false
    const release=x.install(async({signal},n)=>{
      if(n===1)return x.read()
      if(fault==="source")throw Error("unavailable")
      if(fault==="expired"){
        const at=performance.now()
        return {...x.read(),clock:{sentMs:at,receivedMs:at,remoteMs:4000,sampleMs:3500}}
      }
      pending.resolve()
      try{await sleep(1000,null,{signal})}finally{aborted=signal.aborted}
      return x.read()
    })
    const id=await x.allow(),read=assert.rejects(x.sample(id,{mode:"window",durationMs:260}))
    if(fault==="revoked"){await pending.promise;release()}
    await read;assert.equal(x.reads(),2,fault)
    if(fault==="revoked"||fault==="timeout")assert.ok(aborted,fault)
    release();await assert.rejects(x.sample(id))
  }
})

test("late wake cannot return a stale remote observation or a window past its hard limit",async t=>{
  for(const remote of [false,true]){
    const x=rig(t),advance=controlledTime(t)
    x.install(()=>{
      const at=performance.now()
      setTimeout(()=>advance(remote?295:320),10)
      return {...x.read(),...(remote?{clock:{sentMs:at,receivedMs:at,remoteMs:700,sampleMs:600}}:{})}
    })
    const id=await x.allow()
    await assert.rejects(x.sample(id,{mode:"event",durationMs:300}))
    assert.equal(x.reads(),1);t.mock.restoreAll()
  }
})

test("a fresh second reading cannot renew a stale semantic witness",async t=>{
  const x=rig(t),advance=controlledTime(t)
  x.install((_,n)=>{
    if(n===2)advance(300)
    const at=performance.now()
    return {...x.read(),items:[{...x.row,instance:"r",box:[0,0,20,10]}],
      clock:{sentMs:at,receivedMs:at,remoteMs:at+100,sampleMs:n===1?at:at+100}}
  })
  const id=await x.allow("listen api queue text")
  await assert.rejects(x.sample(id,{mode:"window",durationMs:350,target:{role:"row",label:"one"}}),/来源/)
  assert.equal(x.reads(),2)
})

test("stop and reader disposal abort a pause without serving an earlier reading",async t=>{
  for(const action of ["stop","dispose"]){
    const x=rig(t),started=Promise.withResolvers()
    const remove=x.install(()=>{started.resolve();return x.read()})
    const id=await x.allow(),pending=assert.rejects(x.sample(id,{mode:"window",durationMs:390}))
    await started.promise;await sleep(10)
    if(action==="stop")x.feeds.revoke(agent);else remove()
    await pending;assert.equal(x.reads(),1);remove()
  }
})
