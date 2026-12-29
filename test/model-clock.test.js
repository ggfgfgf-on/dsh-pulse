import test from "node:test"
import assert from "node:assert/strict"
import {setTimeout as delay} from "node:timers/promises"
import {mkdtemp,rm,writeFile} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {installPulse} from "../index.js"
import {ModelClock,routes} from "../authoring/runtime/clock.js"
import {inspectPack,manage} from "../authoring/runtime/pack.mjs"

function fixture(t,options={}){
  const x={now:100,out:[],started:[],inputs:[],closed:0,reset:0}
  x.respond=()=>({interval:64,reason:"ok",ms:1,rss:360,gpu:0,depth:1})
  x.start=async(route,{device,signal})=>{
    x.started.push([route,device])
    if(x.load)await x.load(route,device,signal)
    const ended=Promise.withResolvers();let done=false
    const finish=()=>{if(!done){done=true;x.closed++;ended.resolve(true)}return ended.promise}
    return {startupMs:1,finished:ended.promise,close:finish,reset(){x.reset++},
      async infer(pkt){x.inputs.push(pkt);return x.respond(pkt)}}
  }
  const clock=x.clock=new ModelClock(m=>x.out.push(m),{start:x.start,clock:()=>x.now,...options})
  x.frame=(seq,extra={})=>{x.now=seq*80+100;return {kind:"observe",id:1,seq,acquired:x.now-3,sent:x.now-1,
    grid:Array(16).fill(.4),workMs:3,label:"never-include",...extra}}
  x.open=async(route="gru",device="cpu")=>{clock.select(route,device);clock.bind(1);await clock.settled()}
  t.after(()=>clock.close());return x
}

test("all routes start lazily; switching clears the previous model and only uses the selected input",async t=>{
  const x=fixture(t);x.clock.select("ltc");assert.equal(x.started.length,0)
  let i=0
  for(const name of routes){
    await x.open(name);assert.equal(x.closed,i)
    const rgb=Buffer.alloc(4608).toString("base64")
    const reply=await x.clock.receive(x.frame(++i),rgb)
    assert.ok(reply.chosen);assert.equal(x.inputs.at(-1).label,undefined);assert.equal("rgb" in x.inputs.at(-1),["vision","world","filter","hybrid"].includes(name))
  }
  await x.clock.off();assert.equal(x.closed,13);assert.equal(x.clock.snapshot().loaded,false)
  assert.equal(x.clock.receive(x.frame(14)).interval,80);assert.equal(x.inputs.length,13)
})

test("old frames, stale evidence, unsupported grids and discontinuities stay at fixed cadence",async t=>{
  const x=fixture(t);await x.open()
  assert.equal(x.clock.receive(x.frame(1,{acquired:2})).reason,"timing")
  assert.equal(x.clock.receive(x.frame(2,{grid:[.1]})).reason,"invalid")
  assert.equal(x.clock.receive(x.frame(4)).reason,"timing")
  assert.equal(x.clock.receive(x.frame(4)),undefined);assert.equal(x.inputs.length,0)
  assert.equal((await x.clock.receive(x.frame(5))).interval,64)
  assert.equal(x.clock.receive(x.frame(6,{id:0})),undefined)
  assert.ok(x.reset>=3)
})

test("a weak model never accelerates and high acquisition cost limits predictions",async t=>{
  const x=fixture(t);await x.open();x.respond=()=>({interval:32,reason:"weak",ms:1})
  assert.equal((await x.clock.receive(x.frame(1))).interval,80)
  x.respond=()=>({interval:32,reason:"ok",ms:1})
  assert.equal((await x.clock.receive(x.frame(2,{workMs:39}))).interval,78)
  assert.equal(x.clock.snapshot().used,1)
})

test("timeout releases a stuck child and does not accept its late suggestion",async t=>{
  const x=fixture(t,{budgetMs:6}),slow=Promise.withResolvers();await x.open();x.respond=()=>slow.promise
  const result=await x.clock.receive(x.frame(1));assert.equal(result.reason,"late");assert.equal(result.interval,80)
  await x.clock.settled();assert.equal(x.closed,1);slow.resolve({interval:32,reason:"ok",ms:1});await delay(1)
  assert.equal(x.out.filter(m=>m.kind==="period").length,1);assert.equal(x.clock.snapshot().used,0)
})

test("one unanswered inference emits one timeout notice, switches RGB off, and counts only that request",async t=>{
  for(const route of ["gru","vision"]){
    const x=fixture(t,{budgetMs:8});await x.open(route);x.respond=()=>new Promise(()=>{})
    await x.clock.receive(x.frame(1),Buffer.alloc(4608).toString("base64"));await x.clock.settled()
    x.clock.receive(x.frame(2))
    const notices=x.out.filter(v=>v.kind==="model-pacing"&&v.text.includes("推理超时"))
    assert.equal(notices.length,1);assert.equal(notices[0].rgb,false)
    assert.equal(x.clock.snapshot().timeouts,1);assert.equal(x.inputs.length,1);assert.equal(x.closed,1)
    assert.deepEqual(x.out.filter(v=>v.kind==="period").map(v=>[v.seq,v.timeouts,v.model]),[[1,1,false],[2,1,false]])
  }
})

test("per-frame totals distinguish consecutive late replies even when the status text is unchanged",async t=>{
  const x=fixture(t);await x.open();x.respond=()=>({interval:48,reason:"ok",ms:90})
  for(const seq of [1,2,3])assert.equal((await x.clock.receive(x.frame(seq))).reason,"late")
  await x.clock.settled();assert.equal(x.closed,1)
  assert.deepEqual(x.out.filter(v=>v.kind==="period").map(v=>v.timeouts),[1,2,3])
  x.clock.cut(2);x.clock.bind(2);await x.clock.settled();x.respond=()=>({interval:48,reason:"ok",ms:1})
  await x.clock.receive(x.frame(1,{id:2}));assert.equal(x.out.filter(v=>v.kind==="period").at(-1).timeouts,0)
})

test("cut and stop invalidate outstanding inference without a stale period or new startup",async t=>{
  const x=fixture(t);await x.open();const slow=Promise.withResolvers();x.respond=()=>slow.promise
  const a=x.clock.receive(x.frame(1));x.clock.receive({kind:"cut",id:2});await a
  slow.resolve({interval:32,reason:"ok",ms:2});await x.clock.settled()
  assert.equal(x.out.filter(x=>x.kind==="period").length,0)
  x.clock.bind(1);assert.equal(x.started.length,1);await x.clock.off();x.clock.bind(2);assert.equal(x.started.length,1)
})

test("no outstanding queue or late old-frame publication on overrun",async t=>{
  const x=fixture(t),slow=Promise.withResolvers();await x.open();x.respond=()=>slow.promise
  const a=x.clock.receive(x.frame(1));assert.equal(x.clock.receive(x.frame(2)).reason,"busy")
  slow.resolve({interval:32,reason:"ok",ms:1});await a
  assert.equal(x.inputs.length,1);assert.deepEqual(x.out.filter(v=>v.kind==="period").map(v=>v.seq),[2])
})

test("missing CUDA tries CPU once; integrity failure never starts another backend",async t=>{
  const x=fixture(t);x.load=(_,device)=>{if(device==="cuda")throw Object.assign(Error("private"),{code:"gpu-unavailable"})}
  await x.open("value","cuda");assert.equal(x.clock.snapshot().device,"cpu");assert.equal(x.started.length,2)
  x.load=()=>{throw Object.assign(Error("private"),{code:"integrity"})};await x.open("value","cuda")
  assert.equal(x.started.length,3);assert.equal(x.clock.receive(x.frame(1)).interval,80)
  assert.equal(x.clock.snapshot().state,"integrity");assert.doesNotMatch(x.clock.describe(),/private/)
})

test("idle expiry unloads and clears state; the next active preview may start anew",async t=>{
  const x=fixture(t,{idleMs:12});await x.open();await delay(30);await x.clock.settled()
  assert.equal(x.closed,1);assert.equal(x.clock.snapshot().state,"inactive")
  assert.equal(x.clock.receive(x.frame(1)).reason,"loading");await x.clock.settled();assert.equal(x.started.length,2)
})

test("no extra pixel field leaves the opt-in panel path; a new command can change route without reopening",async t=>{
  const x=fixture(t),agent={id:"fixture"},commands=[],effects=[],tools=[],sent=[],end=Promise.withResolvers()
  let panel,opens=0
  const ctx={on(){},inject(){},commands:{register(c){commands.push(c);return ()=>{}}},
    tools:{register(v){tools.push(v);return ()=>{}}},effect(fn){effects.push(fn())}}
  installPulse(ctx,async(mode,on,signal)=>{opens++;panel=on;signal.addEventListener("abort",end.resolve)
    return {finished:end.promise,send:m=>sent.push(m),close:end.resolve}},{start:x.start,clock:()=>x.now})
  t.after(async()=>{end.resolve();while(effects.length)await effects.pop()?.()})
  const call=(rawInput,user=agent)=>commands.find(c=>c.name==="pulse").handler({agent:user,rawInput,signal:AbortSignal.timeout(1200)})
  assert.match((await call("models")).text,/hybrid/);assert.equal((await call("model other")).kind,"error");assert.equal(opens,0)
  assert.equal((await call("model gru")).kind,"success");assert.equal(x.started.length,0)
  panel({kind:"cut",id:1});panel({kind:"state",mode:"window",stage:"preview",binding:{pid:2,birth:10}})
  await delay(1);assert.equal(x.started.length,1)
  assert.equal((await call("model vision",{id:"other"})).kind,"error")
  assert.equal((await call("model vision")).kind,"success");await delay(2)
  const frame=x.frame(1,{modelRgb:Buffer.alloc(4608).toString("base64")});panel(frame);await delay(2)
  assert.equal(frame.modelRgb,undefined);assert.equal(opens,1);assert.equal(x.closed,1)
  assert.ok(sent.some(v=>v.kind==="period"));assert.equal(sent.some(v=>Object.hasOwn(v,"modelRgb")),false)
  assert.match((await call("stats")).text,/Vision/);await call("model off");assert.equal(x.closed,2)
  await call("close")
})

test("component verification rejects corrupt or absent inputs and never activates malformed bytes",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"pulse-model-check-")),p=join(dir,"bad.zip")
  t.after(()=>rm(dir,{recursive:true,force:true}));assert.equal(await inspectPack(p),"missing")
  await writeFile(p,Buffer.from("not a model"));assert.equal(await inspectPack(p),"integrity")
  await assert.rejects(manage("install",p,dir));assert.equal((await manage("status",null,dir)).state,"missing")
})

test("a control read pauses the model, a new preview resets counters, and off survives rebinding",async t=>{
  const x=fixture(t);await x.open("world")
  const rgb=Buffer.alloc(4608).toString("base64")
  await x.clock.receive(x.frame(1),rgb);assert.equal(x.clock.snapshot().used,1)
  x.clock.cut(2);await x.clock.settled();assert.equal(x.clock.snapshot().frames,0)
  assert.equal(x.clock.snapshot().loaded,false);assert.equal(x.clock.snapshot().route,"world")
  assert.equal(x.clock.receive(x.frame(2,{id:2}),rgb),undefined)
  x.clock.bind(2);await x.clock.settled();assert.equal(x.clock.snapshot().loaded,true)
  await x.clock.reset();assert.equal(x.clock.snapshot().route,"world");assert.equal(x.clock.snapshot().state,"paused")
  await x.clock.off();x.clock.bind(3);await x.clock.settled()
  assert.equal(x.clock.snapshot().route,null);assert.equal(x.started.length,2)
})

test("cancelling a pending model load waits for cleanup and never switches the new choice back",async t=>{
  const x=fixture(t),old=Promise.withResolvers(),loading=Promise.withResolvers()
  x.load=async name=>{if(name==="gru"){loading.resolve();await old.promise}}
  x.clock.select("gru");x.clock.bind(1);await loading.promise
  x.clock.select("cfc");assert.equal(x.started.length,1);old.resolve();await x.clock.settled()
  assert.equal(x.closed,1);assert.equal(x.clock.snapshot().route,"cfc");assert.equal(x.clock.snapshot().loaded,true)
})

test("ordinary fixed and servo previews still load their original weights without starting Python",async t=>{
  for(const policy of ["uniform precise","servo","liquid"]){
    const commands=[],effects=[],f=Promise.withResolvers(),agent={id:"fixed"}
    let starts=0,loads=0
    const ctx={on(){},inject(){},commands:{register(c){commands.push(c);return ()=>{}}},
      tools:{register(){return ()=>{}}},effect(fn){effects.push(fn())}}
    installPulse(ctx,async(mode,on,signal)=>{
      starts++;assert.equal(mode,policy==="uniform precise"?"--dsh-precise":"--dsh-clock")
      signal.addEventListener("abort",()=>f.resolve(0))
      return {send(){},finished:f.promise,close:()=>f.resolve(0)}
    },{start:()=>{loads++;throw Error("must not load")}})
    try{
      const call=rawInput=>commands.find(c=>c.name==="pulse").handler({agent,rawInput,signal:AbortSignal.timeout(3000)})
      const result=await call(policy);assert.equal(result.kind,"success",result.text)
      assert.equal(starts,1);assert.equal(loads,0);await call("close")
    }finally{f.resolve(0);while(effects.length)await effects.pop()?.()}
  }
})
