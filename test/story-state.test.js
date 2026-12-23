import {test} from "node:test"
import {randomUUID} from "node:crypto"
import {StorySession,storyTool} from "../authoring/story.js"
import {PanelBus} from "../authoring/sense/live.js"
import {now} from "../authoring/sense/native.js"
import assert from "node:assert/strict"
import {historyOf,describeAt,verifyAt} from "../authoring/story-state.js"

const geometry={width:480,height:270}
const box=(x,y=400)=>[x,y,x+80,y+140]
function track(fn,n=40,reason="end",start=1){
  const times=Array.from({length:n+Number(reason!=="end")},(_,i)=>i*16+1)
  const boxes=Array.from({length:n},(_,i)=>fn(i))
  return historyOf(geometry,start,times,times.map(t=>t+7),{reason,boxes})
}

test("an object state is a copy of a completed observation; later labels are opt-in",()=>{
  const h=track(i=>box(100+i*3))
  const state=describeAt(h,324,80)
  assert.equal(state.observed.sample,20);assert.equal(state.observed.readyMs,312)
  assert.equal(state.forecast.status,"estimated");assert.equal(state.forecast.targetMs,404)
  assert.equal(state.identityVerified,false);assert.ok(!("verification" in state))
  const check=verifyAt(h,state.forecast);assert.equal(check.atMs,417);assert.equal(check.offsetMs,13)
  state.observed.region[0]=0;assert.notEqual(h.rows[19].region[0],0)
  assert.deepEqual(describeAt(h,324,80),JSON.parse(JSON.stringify(describeAt(h,324,80))))
})

test("future reversal, disappearance and end of clip cannot alter a prefix",()=>{
  const normal=track(i=>box(120+4*i))
  const reverse=track(i=>box(120+4*Math.min(i,40-i)))
  const gone=track(i=>box(120+4*i),21,"ambiguous")
  const early=describeAt(normal,328,80)
  assert.deepEqual(early,describeAt(reverse,328,80))
  assert.deepEqual(early,describeAt(gone,328,80))
  assert.equal(verifyAt(gone,early.forecast).reason,"interrupted")
  assert.equal(describeAt(gone,342,80).status,"observed")
  const later=describeAt(gone,344,80)
  assert.equal(later.status,"interrupted");assert.ok(!later.observed&&!later.forecast)
  assert.equal(later.reason,"ambiguous");assert.equal(later.lastSeenMs,321)
  assert.equal(describeAt(normal,2000,80).status,"stale")
})

test("abstain on too little history, motion change, boundary crossing or an unavailable label",()=>{
  const motion=track(i=>box(20+12*i))
  assert.equal(describeAt(motion,6,48).status,"not-yet-observed")
  assert.equal(describeAt(motion,41,48).forecast.reason,"insufficient-history")
  assert.equal(describeAt(track(i=>box(230+4*Math.min(i,36-i))),376,80).forecast.reason,"changing-motion")
  const near=track(i=>box(600+8*i))
  assert.equal(describeAt(near,616,160).forecast.reason,"edge")
  assert.equal(verifyAt(motion,describeAt(motion,616,160).forecast).reason,"no-sample")
  const full=track(i=>box(150),125)
  assert.equal(describeAt(full,2000,48).forecast.reason,"outside-clip")
  assert.equal(describeAt(full,856,80).forecast.method,"still")
  assert.throws(()=>describeAt(full,1000,79))
})

test("original timing and scope do not survive an absent or corrupt frame completion clock",()=>{
  const sample={reason:"end",boxes:[box(50),box(70)]}
  assert.equal(historyOf(geometry,1,[1,17],[undefined,undefined],sample),null)
  for(const ready of [[2,undefined],[18,33],[7,15],[2,NaN]])
    assert.throws(()=>historyOf(geometry,1,[1,17],ready,sample))
  assert.equal(historyOf(geometry,10,[1,17],[7,26],sample).rows[0].sample,10)
})

test("stationary axes stay lossless under capture jitter",()=>{
  for(let k=0;k<60;k++){
    const times=Array.from({length:24},(_,i)=>Math.round((i*16+((k+i)*13%37)/10)*100)/100)
    const h=historyOf(geometry,1,times,times.map(t=>t+4),{boxes:times.map((_,i)=>box(50+5*i)),reason:"end"})
    const result=describeAt(h,340,80)
    assert.deepEqual(result,JSON.parse(JSON.stringify(result)))
    assert.equal(result.motion.velocityPerSecond[1],0)
  }
})

async function setup(t){
  const actor={id:"agent"},bus=new PanelBus(),life=new AbortController()
  const address={sessionId:actor.id,workspaceRoot:"temporary-fixture"}
  const sent=[]
  const ctx={get:key=>key==="attachments"?{}:{scopeOf:async()=>address}}
  const session={agent:actor,bus,life,feed:{},app:{send:m=>sent.push(m)}}
  const story=session.story=new StorySession(ctx,session)
  const tool=storyTool(a=>a===actor?session:null)
  const call=(params,user=actor)=>tool.execute(params,{agent:user,signal:AbortSignal.timeout(3000)})
  const emit=m=>{bus.event(m);story.event(m)}
  emit({kind:"cut",id:9});emit({kind:"state",mode:"window",stage:"preview",binding:{pid:42,birth:"3"}})
  t.after(()=>story.close())
  const armed=story.arm(AbortSignal.timeout(1000),["track"])
  await new Promise(setImmediate)
  const {source}=sent[0];emit({kind:"story-started",id:9,source,origin:now()});await armed
  const ticket=story.current
  emit({kind:"story-ready",source,id:9,count:40,previews:6,width:480,height:270,trimmed:false,lastMs:625,maxGapMs:17,expires:now()+52000,
    cells:[{sample:1,cell:1,atMs:1,readyMs:8,role:"context"},{sample:40,cell:2,atMs:625,readyMs:632,role:"context"}]})
  const objectId=randomUUID(),key="track:1:0,0,100,100"
  ticket.traces.set(key,{history:track(i=>box(40+i*4)),track:{objectId,fromCell:1}})
  const args={action:"state",source,objectId,atMs:350,horizonMs:80}
  return {call,emit,actor,story,address,args,ticket,key,sent}
}

test("a new object is discoverable only after delivery of its own authorized track",async t=>{
  const {call,actor,args,ticket,key,sent,address}=await setup(t)
  assert.deepEqual((await call({action:"list"})).sources[0].objects,[])
  await assert.rejects(call(args),/objectId/)
  ticket.saved.set(key,{})
  assert.deepEqual((await call({action:"list"})).sources[0].objects,[{objectId:args.objectId,fromCell:1}])
  const s=await call(args);assert.equal(s.kind,"state");assert.ok(!s.attachment&&!s.cells&&!s.path&&!s.verification)
  const {verification,...same}=await call({...args,verify:true})
  assert.deepEqual(s,same);assert.equal(verification.status,"compared")
  assert.throws(()=>call({...args,region:[0,0,1,1]}))
  assert.throws(()=>call({...args,horizonMs:81}))
  assert.throws(()=>call({...args,atMs:2001}))
  assert.throws(()=>call(args,{...actor}),/分镜/)
  await assert.rejects(call({...args,objectId:randomUUID()}),/objectId/)
  await assert.rejects(call({...args,source:randomUUID()}),/分镜/)
  assert.equal(sent.length,1)
  address.workspaceRoot="changed";await assert.rejects(call(args),/分镜/)
  assert.equal(ticket.traces.size,0)
})

test("reselection is not an identity join and a cut removes both object histories",async t=>{
  const {call,args,ticket,key,emit}=await setup(t)
  const other=randomUUID();ticket.saved.set(key,{});ticket.saved.set("other",{})
  ticket.traces.set("other",{history:track(i=>box(600-i*4)),track:{objectId:other,fromCell:2}})
  const first=await call(args),second=await call({...args,objectId:other})
  assert.ok(first.motion.velocityPerSecond[0]>0&&second.motion.velocityPerSecond[0]<0)
  assert.equal(first.identityVerified,false);assert.equal(second.identityVerified,false)
  emit({kind:"cut",id:10});assert.equal(ticket.traces.size,0);assert.equal(ticket.saved.size,0)
  await assert.rejects(call(args),/分镜/);await assert.rejects(call({...args,objectId:other}),/分镜/)
})
