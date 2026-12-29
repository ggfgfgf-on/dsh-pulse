import assert from "node:assert/strict"
import {test} from "node:test"
import {parseListen} from "../authoring/sense/live.js"
import {FrontEvidence,restrictClip} from "../authoring/sense/front-evidence.js"
import {Senses} from "../authoring/sense/hub.js"
import {Observations} from "../authoring/streams.js"

const block=Float32Array.from({length:256},(_,i)=>.3*Math.sin(1.1*i*i))
const delayed=block.map((_,i)=>block[(i+253)%256]),facing=block.map(v=>v*.93)
function read(items,quality="usable"){const q=new FrontEvidence(100,20);for(const b of items)q.observe(block,b);return q.report(quality)}
const times=(v,n=6)=>Array(n).fill(v)

test("front is opt-in, limited to an explicitly spaced microphone pair",()=>{
  assert.equal(parseListen("mic pair=100").frontDegrees,null);assert.equal(parseListen("mic front=20 pair=100").frontDegrees,20)
  for(const input of ["mix front=20","mic front=20","mic front=10 pair=70","mic front=46 pair=120","mic pair=100 front=20 front=22","app pair=100 front=15"])assert.throws(()=>parseListen(input))
})

test("do not infer direction from copied mono, short audio or clipped signals",()=>{
  assert.equal(read(times(block)).status,"duplicated");assert.equal(read(times(facing,3)).status,"insufficient");assert.equal(read(times(facing),"clipped").status,"insufficient")
  assert.equal(read(times(new Float32Array(256))).status,"uncertain");assert.equal(read(times(facing)).status,"front")
  assert.equal(read(times(delayed)).status,"off-axis");assert.equal(read([...times(facing),...times(delayed)]).status,"mixed")
  const candidate=read(times(facing));assert.equal(candidate.command,false);assert.equal(candidate.speakerVerified,false)
})

test("ambiguous, missing and stale clips cannot request interpretation",()=>{
  const sample=(input,extra={})=>({status:"observed",audioHistory:{current:true,coverage:{complete:true},front:read(input),...extra}})
  for(const report of [sample(times(block)),sample(times(delayed)),sample(times(facing),{current:false}),sample(times(facing),{coverage:{complete:false}})]){restrictClip(report);assert.match(report.interpretationWithheld,/^front-/)}
  const valid=sample(times(facing));restrictClip(valid);assert.equal(valid.interpretationWithheld,undefined)
  const before={audioHistory:{current:true}};restrictClip(before);assert.deepEqual(before,{audioHistory:{current:true}})
})

test("same samples give the same summary across replay packets; no PCM leaves the tool",async t=>{
  const feeds=new Observations(),s=new Senses(feeds);t.after(async()=>{await s.close();feeds.close()})
  const clip=Buffer.alloc(8*1024);for(let i=0;i<2048;i++){clip.writeInt16LE(Math.round(block[i%256]*32000),4*i);clip.writeInt16LE(Math.round(delayed[i%256]*32000),4*i+2)}
  const frame=(a,b)=>({origin:"mic",stereo:true,atMs:a/64,pcm16:clip.subarray(a,b).toString("base64")})
  const call=(frames,params={})=>s.invoke({action:"replay",input:{frames,spacingMm:100,frontDegrees:20,...params}},{id:"test"},"unit",AbortSignal.timeout(1000))
  const a=await call([frame(0)]),b=await call([frame(0,1632),frame(1632)]);assert.deepEqual(a.audioHistory.front,b.audioHistory.front)
  assert.equal(a.audioHistory.front.status,"off-axis");assert.ok(!JSON.stringify(a).includes(clip.toString("base64").slice(0,48)))
  for(const patch of [{stereo:false},{origin:"mix"},{origin:"app"}])await assert.rejects(call([{...frame(0),...patch}]))
  await assert.rejects(call([frame(0)],{spacingMm:62}));await assert.rejects(call([frame(0)],{frontDegrees:50}))
  assert.equal((await call([frame(0)],{frontDegrees:undefined})).audioHistory.front,undefined)
})

test("zero-delay stereo bearings survive a lossless JSON round trip",async t=>{
  const feeds=new Observations(),s=new Senses(feeds);t.after(async()=>{await s.close();feeds.close()})
  const pcm=Buffer.alloc(6*1024)
  for(let i=0;i<1536;i++){const v=Math.round(24000*block[i%256]);pcm.writeInt16LE(v,4*i);pcm.writeInt16LE(v,4*i+2)}
  const frames=[{atMs:0,origin:"mic",stereo:true,pcm16:pcm.toString("base64")}]
  for(const option of [{},{frontDegrees:20}]){
    const r=await s.invoke({action:"replay",input:{frames,spacingMm:100,...option}},{id:"demo"},"unit",AbortSignal.timeout(1000))
    assert.deepEqual(r,JSON.parse(JSON.stringify(r)))
    assert.equal(r.values.audio.direction.degrees,0);assert.equal(r.audioHistory.direction.degrees,0)
    if(option.frontDegrees)assert.equal(r.interpretationWithheld,"front-duplicated")
  }
})

test("reversing the microphone lag is mixed evidence, not a speaker identity",()=>{
  const f=new FrontEvidence(100,20)
  for(let i=0;i<6;i++)f.observe(block,delayed)
  for(let i=0;i<6;i++)f.observe(delayed,block)
  const r=f.report("usable");assert.equal(r.status,"mixed");assert.equal(r.directionChanges,1)
  assert.equal(r.negativeLagBlocks,6);assert.equal(r.positiveLagBlocks,6)
  assert.equal(r.speakerCount,null);assert.equal(r.speakerVerified,false);assert.equal(r.command,false)
  f.reset();assert.equal(f.report("usable").directionChanges,0)
})

test("alternating short side bursts with no stable run still withhold interpretation",()=>{
  const q=new FrontEvidence(100,20)
  for(let i=0;i<4;i++){q.observe(block,delayed);q.observe(delayed,block)}
  const r=q.report("usable");assert.equal(r.directionChanges,0);assert.equal(r.status,"mixed")
  assert.equal(r.mixedDirection,true);assert.equal(r.speakerCount,null);assert.equal(r.command,false)
  const clip={audioHistory:{front:r,current:true,coverage:{complete:true}}};restrictClip(clip)
  assert.equal(clip.interpretationWithheld,"front-mixed");q.reset()
  for(let i=0;i<5;i++)q.observe(block,delayed)
  const side=q.report("usable");assert.equal(side.mixedDirection,false);assert.equal(side.status,"off-axis")
})
