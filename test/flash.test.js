import assert from "node:assert/strict"
import test from "node:test"
import {LiveFollow,followTool} from "../authoring/live-follow.js"
import {parseFlash} from "../authoring/flash.js"
import {PanelBus} from "../authoring/sense/live.js"
import {now} from "../authoring/sense/native.js"

function lab(t){
  const actor={id:"flash"},bus=new PanelBus(),signal=AbortSignal.timeout(8000),sent=[],scope={root:"work"}
  let request,first="absent",age=30
  const panel={agent:actor,bus,life:new AbortController(),cadence:"fixed80",precise:true,app:{send(m){
    sent.push(m);if(m.kind!=="follow-flash-start")return
    const e=live.current
    live.event({kind:"follow-started",source:m.source,id:m.id,origin:now()-age})
    request.resolve(e)
    if(first!==null&&!e.done)push(e,first,false,m.route==="direct"?{screened:false}:{})
  }}}
  const live=panel.follow=new LiveFollow({get:()=>({scopeOf:async sessionId=>({sessionId,workspaceRoot:scope.root})})},panel)
  const emit=m=>{bus.event(m);live.event(m)}
  emit({kind:"cut",id:7});emit({kind:"state",mode:"window",stage:"preview",binding:{pid:12,birth:"888"}})
  const call=(args={},agent=actor)=>followTool(a=>a===actor?panel:null).execute(args,{agent,signal})
  const begin=(raw="flash 红色圆形",baseline="absent",elapsed=30)=>{
    first=baseline;age=elapsed;request=Promise.withResolvers()
    const command=live.arm(raw,signal);return {command,requested:request.promise}
  }
  const start=async(...args)=>{const {command}=begin(...args);await command;return live.current}
  function push(e,state,edge,overrides={}){
    const ordinal=e.received+1,acquired=e.origin+ordinal
    emit({kind:"follow-flash",source:e.source,id:e.id,ordinal,acquired,stamp:acquired,ready:acquired+.1,sent:acquired+.2,state,edge,signals:ordinal,skip:0,...overrides})
  }
  t.after(()=>live.close());return {panel,scope,emit,push,start,begin,call,sent,actor,live}
}

test("flash syntax is opt-in, single-target and bounded",()=>{
  assert.equal(parseFlash("follow fast 蓝色方块"),null)
  assert.deepEqual(parseFlash("flash 红色圆形"),{terms:[{color:"red",shape:"circle"}],seconds:8,flash:"event",again:false})
  for(const route of ["60","auto","event"])assert.equal(parseFlash("flash 蓝色方块 seconds=60 source="+route).flash,route)
  for(const raw of ["flash","flash 红色、蓝色","flash 文字“保存”","flash 红色 seconds=61","flash 红色 seconds=0","flash 蓝色 source=desktop","flash 红色 source=auto source=60","flash 红色 fps=60","flash 绿色 region=2"])assert.throws(()=>parseFlash(raw))
})

test("a flash is a unique onset, never a persistent or ambiguous first image",async t=>{
  const {start,call,push,live,sent}=lab(t),e=await start("flash 红色圆形","present")
  for(const [s,edge] of [["present",false],["ambiguous",false],["present",false],["absent",false],["present",true],["present",false],["absent",false],["present",true]])push(e,s,edge)
  const v=await call();assert.equal(v.appearances,2);assert.equal(v.frames,9);assert.equal(v.ambiguousFrames,1);assert.ok(v.lastAppearanceMs>=0)
  assert.ok(!v.region&&!v.identityVerified&&!v.actionable);assert.doesNotMatch(JSON.stringify(v),/jpeg|birth|pid|coordinates|sample|pixels/)
  assert.equal(sent.filter(m=>m.kind==="follow-flash-info").length,7)
  live.finish(e,"end");assert.equal((await call()).status,"ended");push(e,"absent",false);assert.equal((await call()).frames,9)
})

test("no redraw does not imply a stale active position, and cancellation drops late reports",async t=>{
  const {call,start,push,emit,scope,live,actor}=lab(t),e=await start();push(e,"absent",false)
  for(const payload of [{action:"start"},{source:"event"},{seconds:60}])await assert.rejects(call(payload))
  assert.equal((await call({},{...actor})).status,"inactive");await assert.rejects(start("follow fast 红色圆形"))
  e.origin-=800;assert.equal((await call()).status,"watching");assert.equal((await call()).region,null)
  emit({kind:"cut",id:8});push(e,"present",true);assert.equal((await call()).status,"inactive")
  emit({kind:"state",mode:"window",stage:"preview",binding:{pid:12,birth:"888"}});const other=await start()
  push(e,"present",true);assert.equal((await call()).appearances,0);scope.root="other";assert.equal((await call()).status,"inactive");assert.equal(live.current,null)
})

test("malformed, stale and invented events or mixed capture modes are stopped",async t=>{
  const {start,call,push,live}=lab(t)
  for(const patch of [{edge:false},{ordinal:9},{jpeg:"x"},{stamp:now()+99},{kind:"follow-colors"},{ready:Infinity},{state:"following"}]){
    const e=await start();push(e,"present",true,patch);assert.equal((await call()).reason,"protocol");live.drop()
  }
  const e=await start();e.origin=e.last=now()-130;e.sourceTime=e.last;push(e,"absent",false);assert.equal((await call()).reason,"stale")
})

test("a missing event provider must not silently enable polling",async t=>{
  const {start,emit,call,sent}=lab(t);const e=await start()
  emit({kind:"follow-error",source:e.source,id:e.id,reason:"captureEvent"});assert.equal((await call()).reason,"captureEvent")
  assert.equal(sent.filter(m=>m.kind==="follow-flash-start").length,1);assert.equal(sent[0].route,"event")
})

test("the total frame budget has a separate reason and cannot continue after the last report",async t=>{
  const {start,push,call,live}=lab(t);const e=await start("flash 红色圆形 source=60 seconds=4")
  assert.equal(e.limit,240);e.limit=2;push(e,"present",true)
  const last=await call();assert.equal(last.endedBy,"budget");assert.equal(last.appearances,1);assert.ok(last.elapsedMs>=0);assert.equal(last.region,null)
  assert.match(live.summary(),/预算用完/);push(e,"present",false);assert.equal((await call()).frames,2)
})

test("frame time is checked against the observation and an event cannot be replayed",async t=>{
  const {start,call,push,live}=lab(t);const e=await start()
  push(e,"absent",false);push(e,"present",true,{stamp:e.origin+1});assert.equal((await call()).reason,"protocol");live.drop()
  const n=await start();push(n,"absent",false,{acquired:n.origin-1});assert.equal((await call()).reason,"protocol")
})

test("direct readback requires explicit scope and a valid nonempty client rectangle",()=>{
  const v=parseFlash("flash 红色圆形 area=110,210,800,975 seconds=60 source=direct")
  assert.equal(v.flash,"direct");assert.deepEqual(v.area,[110,210,800,975]);assert.equal(v.seconds,60)
  assert.equal(parseFlash("flash 蓝色方块 source=direct").area,undefined)
  for(const opt of ["source=event area=0,0,500,500","area=0,0,999,999","source=auto area=0,0,500,500","source=60 area=0,0,900,1000",
    "source=direct area=0,0,0,4","source=direct area=1,45,80,20","source=direct area=0,5,900,1001",
    "source=direct area=0,0,500,500 area=0,0,1000,1000","source=direct area=1,2,3","source=direct area=-1,0,90,99"])
    assert.throws(()=>parseFlash("flash 绿色圆形 "+opt))
})

test("the direct filter reports only unique onsets and never projects raw pixels or area coordinates",async t=>{
  const {start,push,call,sent,live}=lab(t),e=await start("flash 蓝色方块 source=direct area=0,0,700,1000")
  assert.equal(e.limit,960);assert.deepEqual(sent[0].area,[0,0,700,1000]);assert.equal(sent[0].route,"direct")
  push(e,"absent",false,{screened:true});push(e,"ambiguous",false,{screened:false});push(e,"present",false,{screened:false})
  assert.equal((await call()).appearances,0);push(e,"absent",false,{screened:false});push(e,"present",true,{screened:false})
  const q=await call();assert.equal(q.appearances,1);assert.equal(q.screenedFrames,1);assert.equal(q.scope,"area");assert.ok(!q.region&&!q.actionable&&!q.uia)
  assert.doesNotMatch(JSON.stringify(q),/0,0,700|pixels|rowPitch|jpeg|hwnd/);live.drop();push(e,"present",true,{screened:false});assert.equal((await call()).status,"inactive")
})

test("invalid direct reports and unsupported providers cannot silently widen the observed area",async t=>{
  const {start,emit,push,call,live,sent}=lab(t)
  for(const patch of [{},{screened:true},{screened:false,stamp:now()+120},{screened:false,pixels:[] }]){
    const e=await start("flash 蓝色方块 source=direct area=0,0,400,300");push(e,"present",false,patch)
    assert.equal((await call()).reason,"protocol");live.drop()
  }
  const count=sent.filter(m=>m.kind==="follow-flash-start").length
  const e=await start("flash 蓝色方块 source=direct area=0,0,400,300");emit({kind:"follow-error",id:e.id,source:e.source,reason:"captureDirect"})
  const requests=sent.filter(m=>m.kind==="follow-flash-start");assert.equal(requests.length,count+1)
  for(const m of requests)assert.deepEqual(m.area,[0,0,400,300])
  assert.equal((await call()).reason,"captureDirect");assert.equal(sent.filter(m=>m.kind==="follow-flash-start"&&m.route!=="direct").length,0)
  const v=await start("flash 蓝色方块 source=event");push(v,"absent",false,{screened:true});assert.equal((await call()).reason,"protocol")
})

test("a start notice is not readiness; a validated first frame can arrive between 500 and 1200 ms",async t=>{
  const {begin,push,call}=lab(t);const {command,requested}=begin("flash 红色圆形 source=direct",null,700)
  const e=await requested;let ready=false;command.then(()=>{ready=true})
  assert.equal((await call()).status,"waiting");assert.equal(ready,false)
  const at=now()-1;push(e,"present",false,{screened:false,acquired:at,stamp:at,ready:at+.1,sent:at+.2})
  assert.match(await command,/已就绪/);const q=await call();assert.equal(q.frames,1);assert.equal(q.appearances,0)
})

test("stop while waiting for the baseline rejects the command and discards the late frame",async t=>{
  const {begin,push,call,live}=lab(t),{command,requested}=begin("flash 红色圆形",null)
  const e=await requested;live.drop();await assert.rejects(command,/撤销/);push(e,"absent",false)
  assert.equal((await call()).status,"inactive")
})

test("a missing or expired first frame never advertises readiness",async t=>{
  const {begin,call}=lab(t),{command}=begin("flash 绿色圆形",null,1210)
  await assert.rejects(command,/未收到首帧/);assert.equal((await call()).status,"inactive")
})

test("a cropped boundary is distinct from multiple matches and must clear before counting again",async t=>{
  const {start,push,call,live}=lab(t),e=await start("flash 红色圆形 source=direct area=100,50,900,800")
  push(e,"boundary",false,{screened:false});assert.match(live.summary(),/图案触边/);assert.doesNotMatch(live.summary(),/多个匹配/)
  push(e,"present",false,{screened:false});assert.equal((await call()).appearances,0)
  push(e,"absent",false,{screened:true});push(e,"present",true,{screened:false})
  const v=await call();assert.equal(v.appearances,1);assert.equal(v.boundaryFrames,1);assert.equal(v.ambiguousFrames,0)
  live.drop();const full=await start("flash 红色圆形 source=direct");push(full,"boundary",false,{screened:false});assert.equal((await call()).reason,"protocol")
})
