import test from "node:test"
import assert from "node:assert/strict"
import {EventEmitter} from "node:events"
import {deflateSync,crc32} from "node:zlib"
import {setTimeout as delay} from "node:timers/promises"
import * as sdk from "dsh-pulse/sdk"
import {mountAuthoring} from "../authoring/tool.js"

test("the installed tool discovers its own SDK, not a workspace script",async t=>{
  const tools=new Map(),cleanups=[]
  const scope={tools:{register(def){tools.set(def.name,def);return ()=>tools.delete(def.name)}},
    workspaceFiles:{async scopeOf(sessionId){return {sessionId,workspaceRoot:"unrelated"}}},
    storageDomain:{open(){throw Error("must not open storage")}},get(){},on(){},provide(){},effect:f=>cleanups.push(f())}
  mountAuthoring({inject:(_,init)=>init(scope)})
  t.after(async()=>{while(cleanups.length)await cleanups.pop()()})
  const tool=tools.get("pulse_program"),env={agent:{id:"one"},signal:new AbortController().signal}
  assert.ok(tool.parameters.properties.action.enum.includes("sdk"))
  const info=await tool.execute({action:"sdk"},env)
  assert.equal(info.authorized,false);assert.equal(info.dispatched,false)
  assert.equal(await import(info.moduleUrl),sdk)
  for(const key of ["opaquePixels","VisualTracks","RecoveryTracks","checkPrograms","pageSource","browserRunner","launchEdge"])assert.equal(typeof sdk[key],"function")
  await assert.rejects(tool.execute({action:"sdk",source:"run()"},env))
  assert.equal((await tool.execute({action:"sources"},env)).pages.length,0)
})

function picture(red){
  function chunk(type,data){
    const b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);b.write(type,4);data.copy(b,8)
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b
  }
  const hdr=Buffer.alloc(13);hdr.writeUInt32BE(40);hdr.writeUInt32BE(24,4);hdr[8]=8;hdr[9]=2
  const rgb=Buffer.alloc(121*24);rgb.set([red,22,33],1)
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",hdr),chunk("IDAT",deflateSync(rgb)),chunk("IEND",Buffer.alloc(0))])
}

function fixture(t,overrides={}){
  const owner=new AbortController(),runner=sdk.browserRunner(),calls=[],plans=[]
  const page=Object.assign(new EventEmitter(),{viewportSize:()=>({width:160,height:120}),isClosed:()=>false,
    screenshot:async()=>picture(calls.length?77:11),mouse:{move:async(x,y)=>calls.push([x,y]),
      down:async()=>calls.push("down"),up:async()=>calls.push("up")}})
  const binding={clip:{x:12,y:15,width:40,height:24},signal:owner.signal,gestures:["tap","move"],limit:4,
    check:()=>true,approve:async plan=>{plans.push(plan);return plan.kind==="javascript"},...overrides}
  const source=sdk.pageSource(page,binding)
  const opts={source,name:"local check",ms:1500,tick:8,signal:owner.signal,limit:1,effects:[{action:"tap",region:[0,0,500,500]}]}
  t.after(async()=>{owner.abort();await runner.close()})
  return {calls,plans,runner,page,owner,opts,source,binding,run:step=>runner.runJS({...opts,step})}
}
const tap={action:"tap",x:6,y:5}

test("JS gets fresh BGRX, clip-local coordinates and a copy of the previous receipt",async t=>{
  const {run,calls,plans}=fixture(t)
  const r=await run(({pixels,previous,frame})=>{
    assert.deepEqual([...pixels.subarray(0,4)],[33,22,frame===1?11:77,255])
    if(!previous)return tap
    assert.equal(previous.applied,true);previous.serial=-1
    return {ack:true,done:true}
  })
  assert.equal(r.reason,"complete");assert.equal(r.businessConfirmed,false)
  assert.deepEqual([r.frames,r.applied,r.seen,r.pending],[2,1,1,false]);assert.equal(r.tail[0].serial,1)
  assert.equal(r.tail[0].ackFrame,2);assert.equal(plans.length,1);assert.equal(plans[0].limit,1)
  assert.deepEqual(calls,[[18,20],"down","up"])
})

test("no authority from a callback, new script, fabricated ack, or out-of-scope target",async t=>{
  const {runner,opts,calls,run,plans}=fixture(t)
  await assert.rejects(runner.runJS({...opts,step:"not source code"}))
  await assert.rejects(runner.runJS({...opts,source:{...opts.source},step:()=>tap}))
  assert.equal((await runner.runJS({...opts,limit:0,effects:[],step:()=>tap})).reason,"limit")
  assert.equal(plans.length,0)
  assert.equal((await run(()=>({...tap,ack:true}))).reason,"unexpected-ack")
  assert.equal((await run(()=>({...tap,x:20}))).reason,"out-of-zone")
  assert.equal((await run(()=>({...tap,hold:40}))).reason,"out-of-zone")
  assert.equal((await run(()=>({...tap,action:"move"}))).reason,"out-of-zone")
  assert.deepEqual(calls,[])
  const denied=fixture(t,{approve:()=>false});assert.equal((await denied.run(()=>tap)).reason,"declined")
  assert.deepEqual(denied.calls,[])
})

test("unobserved input blocks re-dispatch and both runner APIs until original review",async t=>{
  const {runner,opts,calls,run}=fixture(t)
  const r=await run(()=>tap)
  assert.equal(r.reason,"missing-ack");assert.equal(r.pending,true);assert.equal(r.applied,1)
  assert.equal(runner.reviewed("foreign"),false)
  await assert.rejects(run(()=>tap),/Busy/)
  await assert.rejects(runner.run({signal:opts.signal}),/Busy/)
  assert.equal(runner.reviewed(r.reviewId),true)
  const limited=await run(({previous})=>({...tap,ack:!!previous}))
  assert.equal(limited.reason,"limit");assert.equal(limited.applied,1);assert.equal(limited.seen,1)
  assert.equal(calls.length,6)
})

test("late result, owner replacement and revocation cannot dispatch",async t=>{
  const stale=fixture(t)
  const r=await stale.runner.runJS({...stale.opts,maxAgeMs:10,step:async()=>{await delay(25);return tap}})
  assert.equal(r.reason,"stale");assert.equal(stale.calls.length,0)
  let ok=true
  const changed=fixture(t,{check:()=>ok})
  assert.equal((await changed.run(()=>{ok=false;return tap})).reason,"source-ended")
  assert.equal(changed.calls.length,0)
  const s=fixture(t),step=Promise.withResolvers(),ready=Promise.withResolvers()
  const job=s.run(()=>{ready.resolve();return step.promise});await ready.promise
  const other=sdk.browserRunner(),port=sdk.pageSource(s.page,s.binding)
  await assert.rejects(other.runJS({...s.opts,source:port,step:()=>tap}),/already in use/)
  await other.close();port.close();s.runner.stop()
  assert.equal((await job).reason,"stopped");step.resolve(tap);await Promise.resolve()
  assert.equal(s.calls.length,0)
})

test("late taps use their approved time to finish the hold and verify a fresh frame",async t=>{
  const {runner,opts,page,plans,calls}=fixture(t)
  const hold=180,effects=[{...opts.effects[0],hold}],starts=[]
  page.mouse.down=async()=>{calls.push("down");starts.push(performance.now())}
  page.mouse.up=async()=>{calls.push("up");starts.push(performance.now())}
  const r=await runner.runJS({...opts,ms:100,limit:2,effects,step:({previous,remaining})=>{
    if(!previous)return {...tap,hold}
    assert.equal(remaining,0)
    return {ack:true,done:true}
  }})
  assert.equal(plans[0].triggerMs,100);assert.ok(plans[0].ms>=100+hold)
  assert.deepEqual([r.reason,r.applied,r.seen,r.pending],["complete",1,1,false])
  assert.ok(starts[1]-starts[0]>=hold-2);assert.deepEqual(calls,[[18,20],"down","up"])
})

test("an issued ordinary tap gets its receipt when the trigger window ends during travel",async t=>{
  const {runner,opts,page,calls,plans}=fixture(t)
  let now=0;t.mock.method(performance,"now",()=>now)
  page.mouse.move=async()=>{calls.push("move");now+=35}
  const r=await runner.runJS({...opts,ms:100,maxAgeMs:200,step:({previous,remaining})=>{
    if(previous){assert.equal(remaining,0);return {ack:true,done:true}}
    now=82;return tap
  }})
  assert.deepEqual([r.reason,r.seen,r.pending],["complete",1,false])
  assert.deepEqual(calls,["move","down","up"])
  assert.equal(plans[0].triggerMs,100);assert.ok(plans[0].ms>100)
})

test("a final acknowledgement cannot use finishing time to issue another tap",async t=>{
  const {runner,opts,page,calls}=fixture(t)
  let now=0;t.mock.method(performance,"now",()=>now)
  const hold=40,effects=[{...opts.effects[0],hold}]
  page.mouse.move=async()=>{now+=30;calls.push("move")}
  page.mouse.up=async()=>{now+=hold;calls.push("up")}
  const r=await runner.runJS({...opts,ms:100,limit:2,effects,step:({previous})=>{
    if(!previous)now=75
    return {...tap,hold,ack:!!previous}
  }})
  assert.deepEqual(calls,["move","down","up"])
  assert.deepEqual([r.reason,r.applied,r.seen,r.pending],["timeout",1,1,false])
})

test("an expiring page lease blocks a hold but not a normal tap",async t=>{
  let now=0;t.mock.method(performance,"now",()=>now)
  const hold=50
  for(const duration of [hold,0]){
    const {runner,opts,calls,page}=fixture(t,{leaseMs:1000,approve:()=>{now+=950;return true}})
    page.mouse.up=async()=>{now+=10;calls.push("up")}
    const effects=[{...opts.effects[0],hold:duration}]
    const r=await runner.runJS({...opts,effects,step:({previous})=>previous?{ack:true,done:true}:{...tap,hold:duration}})
    if(duration)assert.deepEqual([r.reason,r.attempted,r.pending,calls],["hold-budget",0,false,[]])
    else assert.deepEqual([r.reason,r.applied,calls],["complete",1,[[18,20],"down","up"]])
  }
})

test("movement can consume the hold budget without pressing the button",async t=>{
  let now=0
  t.mock.method(performance,"now",()=>now)
  const {runner,opts,page,calls}=fixture(t,{leaseMs:100})
  page.mouse.move=async()=>{calls.push("move");now+=75}
  const hold=50,effects=[{...opts.effects[0],hold}]
  const r=await runner.runJS({...opts,effects,step:()=>({...tap,hold})})
  assert.deepEqual(calls,["move"])
  assert.equal(r.reason,"hold-budget");assert.equal(r.applied,0)
  assert.equal(r.pending,true);assert.equal(runner.reviewed(r.reviewId),true)
})

test("a fresh decision may hold longer than the frame freshness window",async t=>{
  const {runner,opts,calls}=fixture(t)
  const hold=80,effects=[{...opts.effects[0],hold}]
  const r=await runner.runJS({...opts,maxAgeMs:40,effects,step:({previous})=>previous?{ack:true,done:true}:{...tap,hold}})
  assert.deepEqual([r.reason,r.applied,r.seen],["complete",1,1])
  assert.deepEqual(calls,[[18,20],"down","up"])
})

test("synchronous stop followed by throwIfAborted does not leak a rejected promise",async t=>{
  const {runner,run,calls}=fixture(t)
  const r=await run(({signal})=>{runner.stop();signal.throwIfAborted()})
  await new Promise(setImmediate)
  assert.equal(r.reason,"stopped");assert.deepEqual(calls,[])
  assert.equal((await run(()=>{throw Error("failed decision")})).reason,"step-error")
})

test("abort during a press releases the button before returning an uncertain receipt",async t=>{
  const {runner,opts,page,calls,owner}=fixture(t)
  page.mouse.down=async()=>{calls.push("down");owner.abort()}
  const r=await runner.runJS({...opts,effects:[{...opts.effects[0],hold:1000}],step:()=>({...tap,hold:1000})})
  assert.deepEqual(calls,[[18,20],"down","up"]);assert.equal(r.pending,true)
  assert.equal(r.attempted,1);assert.equal(r.seen,0);assert.equal(r.reason,"stopped")
})

test("cold start drops an old capture before decision without retrying an input",async t=>{
  const {page,runner,opts,calls}=fixture(t)
  const shot=page.screenshot;let reads=0
  page.screenshot=async()=>{if(++reads===1)await delay(70);return shot()}
  const tick=150;let firstDecision
  const r=await runner.runJS({...opts,tick,maxAgeMs:40,step:({previous,atMs})=>{
    firstDecision??=atMs;return previous?{ack:true,done:true}:tap
  }})
  assert.ok(firstDecision>=tick,`stale retry at ${firstDecision} ms, tick ${tick} ms`)
  assert.ok(r.dropped>=1);assert.equal(r.frames,2);assert.equal(r.applied,1)
  assert.equal(r.reason,"complete");assert.deepEqual(calls,[[18,20],"down","up"])
})
