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

test("one lease handles several effects, verifies fresh frames, and never dispatches during animation",async t=>{
  const {runner,opts,calls,plans}=fixture(t)
  let frames=0,reads=0
  const result=await runner.runJS({...opts,limit:2,steps:[
    {locate:()=>tap,confirm:({frame,previous})=>{reads++;return previous.serial===1&&frame>=4}},
    {locate:({frame})=>{frames=frame;return {...tap,x:7}},confirm:({frame,previous})=>frame>frames&&previous.serial===2}
  ]})
  assert.equal(plans.length,1);assert.equal(result.applied,2);assert.equal(result.seen,2)
  assert.equal(reads,3);assert.equal(frames,4);assert.equal(calls.filter(x=>x==="down").length,2)
  assert.equal(result.reason,"complete");assert.deepEqual(result.sequence,{total:2,confirmed:2,stalled:false})
  assert.equal(result.timing.dispatchToAckMs.n,2);assert.equal(result.timing.ackToNextInputMs.n,1)
})

test("successive single-action runs expose the handoff gap, clearHistory removes the advisory",async t=>{
  const {runner,opts}=fixture(t)
  const act=()=>runner.runJS({...opts,step:({previous})=>previous?{ack:true,done:true}:tap})
  assert.equal((await act()).scheduling,undefined)
  const diagnostic=(await act()).scheduling
  assert.equal(diagnostic.singleRuns,2);assert.ok(diagnostic.betweenRunsMs>=0)
  assert.equal(diagnostic.next,"runJS.steps");runner.clearHistory()
  assert.equal((await act()).scheduling,undefined)
})

test("a stalled step holds the original receipt, never replays or advances it",async t=>{
  const {runner,opts,calls}=fixture(t)
  const r=await runner.runJS({...opts,limit:2,steps:[
    {locate:()=>tap,confirm:()=>false,progress:()=>1,idleMs:50},
    {locate:()=>tap,confirm:()=>true}
  ]})
  assert.equal(r.reason,"sequence-stalled");assert.equal(r.seen,0);assert.equal(r.pending,true)
  assert.equal(calls.filter(c=>c==="down").length,1);assert.ok(r.reviewId)
})

test("progress extends observation only on a new milestone, not on repeated images",async()=>{
  const signal=new AbortController().signal
  const step=sdk.observedSteps([{idleMs:100,locate:()=>tap,confirm:()=>false,progress:f=>f.mark}])
  await step({frame:1,atMs:0,signal})
  const seen=(frame,atMs,mark)=>step({frame,atMs,signal,previous:{serial:1},mark})
  await seen(2,60,1);await seen(3,140,2);await seen(4,220,2)
  await assert.rejects(seen(5,250,1),/evidence/)
  assert.deepEqual(step.status(),{total:1,confirmed:0,stalled:true})
})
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

for(const phase of ["move","down","up"])test(`stalled ${phase}: stop and close settle before the driver, with no late press or retry`,{timeout:2400},async t=>{
  const {page,opts,runner,binding,run}=fixture(t)
  const entered=Promise.withResolvers(),drain=Promise.withResolvers(),events=[]
  for(const name of ["move","down","up"])page.mouse[name]=async()=>{
    events.push(name);if(name===phase){entered.resolve();await drain.promise}
  }
  const task=run(()=>tap);await entered.promise
  runner.stop()
  const r=await task
  assert.deepEqual([r.reason,r.pending,r.seen,r.attempted],["stopped",true,0,1])
  assert.equal(runner.reviewed(r.reviewId),false)
  assert.equal(r.tail[0].delivery.release,phase==="move"?"not-needed":phase==="up"?"unconfirmed":"confirmed")
  const other=sdk.browserRunner(),newSource=sdk.pageSource(page,binding)
  await assert.rejects(other.runJS({...opts,source:newSource,step:()=>tap}),/original review/)
  await other.close();await runner.close()
  drain.resolve();await new Promise(setImmediate)
  assert.deepEqual(events,phase==="move"?["move"]:["move","down","up"])
  assert.equal(runner.reviewed(r.reviewId),true)
})

test("a driver that never answers is bounded even without stop; late rejection is contained",{timeout:2200},async t=>{
  const {page,runner,run}=fixture(t),wire=Promise.withResolvers()
  page.mouse.move=()=>wire.promise
  const r=await run(()=>tap)
  assert.equal(r.reason,"driver-timeout");assert.equal(r.pending,true)
  assert.equal(runner.reviewed(r.reviewId),false)
  wire.reject(Error("late"));await new Promise(setImmediate)
  assert.equal(runner.reviewed(r.reviewId),true)
})

test("an unconfirmed failed release retires the page for further input",async t=>{
  const {page,runner,run}=fixture(t)
  page.mouse.up=()=>{throw Error("disconnected")}
  const r=await run(()=>tap)
  assert.equal(r.pending,true);assert.equal(r.tail[0].delivery.release,"unconfirmed")
  assert.equal(runner.reviewed(r.reviewId),false)
})

test("pause drains the pressed button and its receipt, then resumes on new pixels",{timeout:2500},async t=>{
  const {runner,opts,calls,page}=fixture(t),hold=90,ready=Promise.withResolvers()
  const down=page.mouse.down;let started,released
  page.mouse.down=async()=>{await down();started=performance.now();assert.equal(runner.status().phase,"executing");runner.pause()}
  page.mouse.up=async()=>{calls.push("up");released=performance.now()}
  const task=runner.runJS({...opts,limit:2,effects:[{...opts.effects[0],hold}],step:({previous,frame})=>{
    if(frame===1)return {...tap,hold}
    if(previous){ready.resolve();return {ack:true,...tap,hold}}
    return {done:true}
  }})
  await ready.promise;await new Promise(setImmediate)
  assert.ok(released-started>=hold-3);assert.equal(runner.status().phase,"paused")
  assert.deepEqual(calls,[[18,20],"down","up"]);assert.equal(runner.resume(),true)
  const r=await task;assert.deepEqual([r.reason,r.frames,r.attempted,r.seen],["complete",3,1,1])
  assert.equal(runner.status().phase,"idle")
})

test("a pause during a decision invalidates it even if already resumed; stop wakes a pause",async t=>{
  const {runner,run,calls}=fixture(t)
  const r=await run(({frame})=>{
    if(frame===1){runner.pause();runner.resume();return tap}
    runner.pause();setImmediate(()=>runner.stop());return tap
  })
  assert.equal(r.reason,"stopped");assert.deepEqual(calls,[])
})

test("losing the owner during hold releases without waiting out the hold",{timeout:1300},async t=>{
  let owned=true
  const {page,opts,runner,calls}=fixture(t,{check:()=>owned})
  page.mouse.down=()=>{calls.push("down");setTimeout(()=>{owned=false},15)}
  const hold=1400
  const r=await runner.runJS({...opts,effects:[{...opts.effects[0],hold}],step:()=>({...tap,hold})})
  assert.equal(r.reason,"source-ended");assert.deepEqual(calls,[[18,20],"down","up"])
  assert.equal(r.pending,true)
})

function appFixture(t,mode){
  let request,report,record,disposed=0,reads=0
  const feedback={value:"saved",listen:({key,signal},notify)=>{
    request=key;report=notify;signal.addEventListener("abort",()=>disposed++,{once:true})
    if(mode==="before")notify({key,value:"saved",revision:1})
  },read:async({signal})=>{
    reads++
    if(mode==="silent")return new Promise(()=>{})
    if(mode==="abort"){f.runner.stop();return record}
    if(mode==="mismatch")return {...record,revision:31}
    return record
  }}
  const f=fixture(t,{feedback})
  f.page.mouse.up=async()=>{
    f.calls.push("up");record={key:request,revision:12,value:"saved"}
    if(mode==="before"||mode==="missing")return
    if(mode==="wrong-key"){report({...record,key:"old"});return}
    if(mode==="delayed"){setTimeout(report,8,record);return}
    report(record);report(record)
    if(mode==="conflict")report({...record,value:"failed"})
  }
  return {...f,stats:()=>({reads,disposed}),execute:(step,options)=>f.runner.runJS({...f.opts,step,appAck:"finish",tick:90,...options})}
}

test("application acknowledgement requires the approved signal, original serial and independent readback",async t=>{
  for(const mode of ["immediate","delayed"]){
    const f=appFixture(t,mode)
    const r=await f.execute(()=>tap)
    assert.deepEqual(f.plans[0].appAck,{mode:"finish",value:"saved"})
    assert.deepEqual([r.reason,r.frames,r.applied,r.appReceipts,r.seen,r.pending],["complete",1,1,1,1,false])
    assert.equal(r.businessConfirmed,false);assert.deepEqual(f.stats(),{disposed:1,reads:1})
    assert.deepEqual(f.calls,[[18,20],"down","up"])
  }
  const f=fixture(t)
  await assert.rejects(f.runner.runJS({...f.opts,step:()=>tap,appAck:"finish"}),/invalid-feedback/)
  assert.equal(f.plans.length,0)
})

test("premature, unbound, missing or stalled app proof falls back to a new frame, never another send",async t=>{
  for(const mode of ["before","wrong-key","missing","silent"]){
    const f=appFixture(t,mode)
    const r=await f.execute(({previous})=>previous?{ack:true,done:true}:tap)
    assert.deepEqual([r.reason,r.frames,r.attempted,r.appReceipts,r.seen],["complete",2,1,0,1])
    assert.deepEqual(f.stats(),{disposed:1,reads:mode==="silent"?1:0})
  }
})

test("contradictory or revoked proof remains pending",async t=>{
  for(const mode of ["conflict","mismatch","abort"]){
    const f=appFixture(t,mode),r=await f.execute(()=>tap)
    assert.equal(r.reason,mode==="abort"?"stopped":"feedback-conflict")
    assert.deepEqual([r.seen,r.pending,r.appReceipts],[0,true,0])
    await assert.rejects(f.run(()=>tap),/Busy/)
  }
})

test("a confirmed step can only continue on a new image; a reused revision never confirms another input",async t=>{
  const f=appFixture(t,"immediate")
  const r=await f.execute(({frame,previous,confirmed})=>{
    assert.equal(previous,null)
    if(frame===2)assert.deepEqual(confirmed,{serial:1,value:"saved",revision:12})
    return tap
  },{appAck:"continue",limit:2})
  assert.deepEqual([r.reason,r.attempted,r.frames,r.seen,r.pending],["feedback-conflict",2,2,1,true])
})

test("a new binding cannot bypass an unanswered input after the driver has returned",async t=>{
  const {runner,opts,page,binding,run}=fixture(t)
  const r=await run(()=>tap),other=sdk.browserRunner(),source=sdk.pageSource(page,binding)
  try{
    await assert.rejects(other.runJS({...opts,source,step:()=>tap}),/original review/)
    assert.equal(runner.reviewed(r.reviewId),true)
    const after=await other.runJS({...opts,source,step:()=>({done:true})})
    assert.equal(after.attempted,0);assert.equal(after.reason,"complete")
  }finally{source.close();await other.close()}
})

for(const hold of [0,105,960])test(`release is independent of down reply for hold=${hold}`,{timeout:2700},async t=>{
  let witness
  const holdTiming={observe({key},emit){witness=phase=>emit({key,phase,atMs:performance.now()})}}
  const {page,runner,opts,calls}=fixture(t,hold?{holdTiming}:{})
  // The receiver acknowledges down only AFTER up. Waiting for down before
  // scheduling the release would deadlock or substitute the driver timeout.
  const down=Promise.withResolvers();let at,elapsed
  page.mouse.down=()=>{at=performance.now();witness?.("down");calls.push("down");return down.promise}
  page.mouse.up=()=>{elapsed=performance.now()-at;witness?.("up");calls.push("up");down.resolve()}
  const r=await runner.runJS({...opts,effects:[{...opts.effects[0],hold}],
    step:({previous})=>previous?{ack:true,done:true}:{...tap,hold}})
  assert.equal(r.reason,"complete");assert.equal(r.seen,1)
  assert.deepEqual(calls,[[18,20],"down","up"])
  assert.ok(elapsed>=hold-1&&elapsed<hold+140,`hold ${hold}, receiver ${elapsed}`)
  assert.deepEqual([r.tail[0].delivery.press,r.tail[0].delivery.release],["confirmed","confirmed"])
})

test("a lost or rejected press reply cannot replace hold time or unlock a new attempt",{timeout:2400},async t=>{
  for(const failure of ["lost","rejected","thrown"]){
    const {page,runner,opts,calls}=fixture(t),down=Promise.withResolvers(),hold=120
    let at,elapsed
    page.mouse.down=()=>{
      calls.push("down");at=performance.now()
      if(failure==="thrown")throw Error("after dispatch")
      if(failure==="rejected")down.reject(Error("reply lost"))
      return down.promise
    }
    page.mouse.up=()=>{elapsed=performance.now()-at;calls.push("up")}
    const r=await runner.runJS({...opts,effects:[{...opts.effects[0],hold}],step:()=>({...tap,hold})})
    assert.deepEqual([r.pending,r.seen,r.attempted],[true,0,1])
    assert.equal(r.tail[0].delivery.press,"unconfirmed");assert.equal(r.tail[0].delivery.release,"confirmed")
    assert.ok(elapsed>=hold-1&&elapsed<hold+175,String(elapsed))
    if(failure==="lost"){
      assert.equal(runner.reviewed(r.reviewId),false);down.resolve();await new Promise(setImmediate)
      assert.equal(r.tail[0].delivery.press,"unconfirmed")
    }
    await assert.rejects(runner.runJS({...opts,step:()=>tap}),/original review/)
    assert.equal(runner.reviewed(r.reviewId),true);assert.deepEqual(calls,[[18,20],"down","up"])
  }
})

test("explicit refusal before release produces no orphan event",async t=>{
  for(const hold of [0,140]){
    const {runner,opts,calls,page}=fixture(t)
    page.mouse.down=hold?async()=>{await delay(25);return false}:()=>false
    const r=await runner.runJS({...opts,effects:[{...opts.effects[0],hold}],step:()=>({...tap,hold})})
    assert.equal(r.reason,"not-sent");assert.equal(r.applied,0)
    assert.deepEqual([r.tail[0].delivery.press,r.tail[0].delivery.release],["not-sent","not-needed"])
    assert.deepEqual(calls,[[18,20]])
  }
})

test("negative release response never counts as a confirmed click",async t=>{
  const {run,page,runner}=fixture(t)
  page.mouse.up=async()=>false
  const r=await run(()=>tap)
  assert.equal(r.tail[0].delivery.release,"unconfirmed");assert.equal(r.pending,true)
  assert.equal(runner.reviewed(r.reviewId),false)
})

test("long holds collect the original application rejection before accepting visual changes",async t=>{
  for(const kind of ["delayed","during","missing"]){
    let emit
    const feedback={value:"stored",waitMs:55,listen({key},report){emit=()=>report({key,revision:3,value:"rejected"})},read(){throw Error("not committed")}}
    const {runner,page,opts,calls}=fixture(t,{feedback}),hold=115
    page.mouse.down=()=>{calls.push("down");if(kind==="during")emit()}
    page.mouse.up=()=>{calls.push("up");if(kind==="delayed")setTimeout(emit,6)}
    const result=await runner.runJS({...opts,appAck:"continue",limit:2,effects:[{...opts.effects[0],hold}],
      step:({previous})=>({...tap,hold,ack:!!previous})})
    assert.equal(result.reason,kind==="missing"?"feedback-missing":"feedback-conflict")
    assert.deepEqual([result.attempted,result.seen,result.pending],[1,0,true])
    assert.deepEqual(calls,[[18,20],"down","up"])
  }
})

test("strict hold needs a receiver before review; slow dispatch alone cannot attest duration",async t=>{
  const {runner,opts,page,plans}=fixture(t),hold=110
  const args={...opts,effects:[{...opts.effects[0],hold}],step:({previous})=>previous?{ack:true,done:true}:{...tap,hold}}
  await assert.rejects(runner.runJS({...args,requireHoldTiming:true}),/hold-timing-required/)
  assert.equal(plans.length,0)
  page.mouse.down=()=>delay(90)
  const r=await runner.runJS(args)
  assert.deepEqual([r.reason,r.pending,r.seen],["hold-unverified",true,0])
  assert.equal(r.tail[0].delivery.timing.status,"unverified")
})

test("correlated receiver timestamps exclude inbound latency and reject short or unrelated evidence",async t=>{
  for(const variant of ["valid","short","foreign"]){
    let notify,at,duration
    const holdTiming={toleranceMs:35,observe({key},emit){notify=(phase,atMs)=>emit({key:variant==="foreign"?"other":key,phase,atMs})}}
    const {runner,page,opts}=fixture(t,{holdTiming}),hold=170
    page.mouse.down=async()=>{await delay(90);at=performance.now();notify("down",at)}
    page.mouse.up=()=>{duration=performance.now()-at;notify("up",at+(variant==="short"?4:duration))}
    const r=await runner.runJS({...opts,requireHoldTiming:true,effects:[{...opts.effects[0],hold}],
      step:({previous})=>previous?{ack:true,done:true}:{...tap,hold}})
    assert.equal(r.reason,variant==="valid"?"complete":variant==="short"?"hold-mismatch":"hold-unverified")
    assert.equal(r.pending,variant!=="valid");assert.equal(r.seen,variant==="valid"?1:0)
    if(variant==="valid"){assert.ok(duration>=hold-2);assert.equal(r.tail[0].delivery.timing.status,"verified")}
  }
})

test("receiver-owned executor alone owns both edges, including cancellation",async t=>{
  for(const mode of ["normal","cancel","short"]){
    const events=[],hold=120
    const holdTiming={async execute({key,signal}){
      events.push("down");const pressedAtMs=performance.now()
      if(mode==="cancel")setImmediate(()=>runner.stop())
      try{await delay(mode==="short"?8:hold,null,{signal})}catch{signal.throwIfAborted()}
      finally{events.push("up")}
      return {key,pressedAtMs,releasedAtMs:performance.now(),released:true}
    }}
    const {runner,calls,opts}=fixture(t,{holdTiming})
    const r=await runner.runJS({...opts,requireHoldTiming:true,effects:[{...opts.effects[0],hold}],
      step:({previous})=>previous?{ack:true,done:true}:{...tap,hold}})
    assert.deepEqual(calls,[[18,20]]);assert.deepEqual(events,["down","up"])
    assert.equal(r.reason,mode==="cancel"?"stopped":mode==="short"?"hold-mismatch":"complete")
    assert.equal(r.pending,mode!=="normal")
  }
})

test("a lost owner stays fenced by ID while a separate page can run and be reviewed independently",async t=>{
  const f=fixture(t),other=fixture(t),stalled=Promise.withResolvers(),started=Promise.withResolvers()
  f.page.mouse.down=()=>{started.resolve();return stalled.promise}
  const first=f.run(()=>tap);await started.promise;f.runner.stop();const a=await first
  assert.equal(f.runner.reviewed(a.reviewId),false)
  const b=await f.runner.runJS({...other.opts,step:()=>tap})
  assert.deepEqual(f.runner.status().reviewIds,[a.reviewId,b.reviewId])
  assert.equal(f.runner.reviewed(b.reviewId),true)
  await assert.rejects(f.run(()=>tap),/original review/)
  f.page.isClosed=()=>true;f.page.emit("close")
  assert.deepEqual(f.runner.status().reviewIds,[a.reviewId]);assert.equal(f.runner.reviewed(a.reviewId),true)
  stalled.resolve();await new Promise(setImmediate)
  assert.equal(f.runner.status().phase,"idle")
})

test("aborting a stuck lookahead quarantines that page until drain, without delaying close",{timeout:1800},async t=>{
  const {captureLane}=await import("../authoring/program-pipeline.js")
  const f=fixture(t),io=Promise.withResolvers(),start=Promise.withResolvers()
  f.page.screenshot=()=>{start.resolve();return io.promise}
  const life=new AbortController(),lane=captureLane(life.signal,()=>assert.fail("late fault"))
  lane.offer(f.source,0,true,60);await start.promise;life.abort();await lane.close()
  await assert.rejects(f.run(()=>tap),/already in use/)
  io.resolve(picture(11));await new Promise(setImmediate)
  f.page.screenshot=()=>picture(11)
  assert.equal((await f.run(()=>({done:true}))).reason,"complete")
})

test("a required listener refusal stops before pointer movement and prevents a fallback click",async t=>{
  for(const listen of [()=>false,()=>{throw Error("unavailable")},async()=>true]){
    const {run,calls}=fixture(t,{feedback:{value:"ok",required:true,listen,read:()=>null}})
    const r=await run(()=>tap)
    assert.equal(r.reason,"feedback-unavailable");assert.equal(r.applied,0);assert.deepEqual(calls,[])
  }
})

test("matching revision and key from another application instance cannot acknowledge an order",async t=>{
  for(const phase of ["event","read","same"]){
    let record,emit
    const feedback={value:"saved",required:true,instance:"record-a",listen({key},notify){
      record={key,value:"saved",revision:9,instance:"record-a"};emit=notify
    },read:()=>({...record,instance:phase==="read"?"record-b":"record-a"})}
    const f=fixture(t,{feedback})
    f.page.mouse.up=async()=>{emit({...record,instance:phase==="event"?"record-b":"record-a"})}
    const r=await f.runner.runJS({...f.opts,step:()=>tap,appAck:"finish"})
    assert.equal(r.reason,phase==="same"?"complete":"feedback-conflict")
    assert.equal(r.pending,phase!=="same");assert.ok(!JSON.stringify(r).includes("record-a"))
  }
})

test("a plausible receiver duration reported before release is not evidence of a completed gesture",async t=>{
  let post
  const hold=90,holdTiming={observe({key},emit){post=phase=>emit({key,phase,atMs:phase==="down"?0:hold})}}
  const {runner,opts,calls,page}=fixture(t,{holdTiming})
  page.mouse.down=async()=>{calls.push("down");post("down");post("up")}
  const r=await runner.runJS({...opts,requireHoldTiming:true,effects:[{...opts.effects[0],hold}],
    step:({previous})=>previous?{ack:true,done:true}:{...tap,hold}})
  assert.equal(r.reason,"hold-unverified");assert.equal(r.holdTiming.verified,0)
  assert.deepEqual(calls,[[18,20],"down","up"])
})

test("a delayed same-key refusal overrides a positive read before the next approved step",async t=>{
  let emit,record
  const f=fixture(t,{feedback:{value:"applied",waitMs:65,listen({key},notify){
    emit=notify;record={key,value:"applied",revision:11}
  },read:()=>({...record})}})
  f.page.mouse.up=()=>{f.calls.push("up");emit(record);setTimeout(emit,15,{...record,rejected:true})}
  const result=await f.runner.runJS({...f.opts,limit:2,appAck:"continue",step:()=>tap})
  assert.equal(result.reason,"feedback-conflict");assert.equal(result.appReceipts,0)
  assert.deepEqual(f.calls,[[18,20],"down","up"]);assert.equal(result.pending,true)
})
