import {test} from "node:test"
import assert from "node:assert/strict"
import {sceneRequest} from "../authoring/visual-scene.js"
import {LiveFollow} from "../authoring/live-follow.js"
import {PanelBus} from "../authoring/sense/live.js"
const key="@1234567890abcdef",op=`follow scene 甲=star${key} 乙=leaf${key}`
function fixture(t){
  const bus=new PanelBus(),events=[],life=new AbortController(),agent={id:"test"}
  bus.event({kind:"cut",id:7});bus.event({kind:"state",mode:"window",stage:"preview",binding:{pid:5,birth:"555"}})
  const session={bus,agent,life,app:{send:r=>events.push(r)},cadence:"fixed80",precise:true}
  const follow=new LiveFollow({get:()=>({scopeOf:async id=>({sessionId:id,workspaceRoot:"lab"})})},session)
  t.after(()=>follow.close());return {session,follow,events,signal:AbortSignal.timeout(6000)}
}

test("aligned scenes require an explicit timing option before the duration",()=>{
  assert.equal(sceneRequest(op).even,undefined);const r=sceneRequest(op+" pace=even seconds=4 when=甲与乙持续靠近")
  assert.equal(r.even,true);assert.equal(r.seconds,4);assert.deepEqual(r.condition.pair,[1,2])
  assert.equal(sceneRequest(op+" pace=even seconds=60").seconds,60)
  for(const duration of [61,120,300])assert.equal(sceneRequest(op+" pace=even seconds="+duration).seconds,duration)
  for(const bad of [" seconds=4 pace=even"," pace=even pace=even"," pace=60"," pace=even seconds=301"," seconds=030"," seconds=9999"])assert.throws(()=>sceneRequest(op+bad))
})

test("preparing imports no targets or picture, and a cut expires the idle process",async t=>{
  const {follow,events,signal}=fixture(t);await follow.prepareScene(signal);assert.ok(follow.warm.available)
  assert.deepEqual(events,[]);await assert.rejects(follow.prepareScene(signal));follow.event({kind:"cut",id:8})
  assert.equal(follow.warm,null);await follow.close();assert.equal(follow.children.size,0)
})

test("an expired process, a changed scope and a stop never supply a prepared recognizer",async t=>{
  const {follow,events,signal,session}=fixture(t);session.precise=false;await assert.rejects(follow.prepareScene(signal));session.precise=true
  await follow.prepareScene(signal);assert.equal(follow.takeWarm({root:"other",id:7}),null);assert.equal(follow.warm,null)
  await follow.prepareScene(signal);follow.warm.until=0;assert.equal(follow.takeWarm({root:"lab",id:7}),null)
  await follow.prepareScene(signal);follow.drop();assert.equal(follow.warm,null);assert.deepEqual(events,[])
})

test("summary expiry cannot retire a newer prepared recognizer",async t=>{
  const {follow,signal}=fixture(t)
  const current=follow.current={id:7,pid:5,birth:"555",started:Promise.withResolvers(),processed:1,sent:false,skipped:0}
  current.started.promise.catch(()=>{});follow.finish(current,"end")
  const expire=current.timer._onTimeout;clearTimeout(current.timer)
  await follow.prepareScene(signal);const warm=follow.warm;expire()
  assert.equal(follow.current,null);assert.equal(follow.warm,warm);assert.equal(warm.child.killed,false)
  const child=follow.takeWarm({root:"lab",id:7});assert.equal(child,warm.child);assert.equal(follow.takeWarm({root:"lab",id:7}),null);child.kill()
})
