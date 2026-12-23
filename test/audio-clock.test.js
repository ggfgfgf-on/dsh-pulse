import assert from "node:assert/strict"
import test from "node:test"
import {AudioTrack} from "../authoring/sense/acoustics.js"
import {Timeline,replay} from "../authoring/sense/timeline.js"
import {Observations} from "../authoring/streams.js"

const make=(serial,extra={})=>{
  const at=2000+serial*10
  return {at,sent:at+10.5,received:at+10.7,flags:0,serial,position:serial*480,data:Buffer.alloc(1920),...extra}
}

test("both genuine frame positions and permanently zero loopback positions use a packet clock",()=>{
  for(const supported of [true,false]){
    const track=new AudioTrack()
    for(let i=1;i<=20;i++)track.packet(make(i,{position:supported?(i-1)*480:0}))
    const proof=track.summary(0).clock
    assert.equal(proof.basis,supported?"device":"qpc-only");assert.equal(proof.packets,20)
    assert.equal(proof.frames,9600);assert.equal(proof.maxDriftMs,0)
    track.close()
  }
})

test("a single missing 10ms packet cannot be bridged by silent concatenation",()=>{
  for(const broken of [make(3),make(2,{position:961}),make(2,{serial:1}),make(2,{flags:4}),
                      make(2,{flags:1}),make(2,{at:2010}),make(2,{sent:2015}),make(2,{received:2271})]){
    const track=new AudioTrack();track.packet(make(1))
    const before=track.pcm()
    assert.throws(()=>track.packet(broken))
    assert.deepEqual(track.pcm(),before);assert.equal(track.clock.packets,1);track.close()
  }
  const track=new AudioTrack()
  track.packet(make(1,{position:0}));track.packet(make(2,{position:0}))
  assert.throws(()=>track.packet(make(4,{serial:3,position:0})),/gap/)
})

test("a fresh observation cannot refresh a different stale channel",async()=>{
  const tl=new Timeline({origin:"app",epoch:1,channels:["text","audio"],started:0})
  tl.put("audio",{active:true},10,12);tl.put("text","changed",270,272)
  const report=tl.report(274);assert.equal(report.audioHistory.current,false)
  assert.equal(report.status,"incomplete");assert.deepEqual(report.missing,["audio"]);tl.close()
  const owner={},feeds=new Observations(),options={label:"mixed",fields:"two",leaseMs:3000,maxAgeMs:250,maxGapMs:400}
  const grant=feeds.grant(owner,"A",options,send=>{
    const at=performance.now()
    send({at,expiresAt:at-1,seq:1,observation:7});return ()=>{}
  })
  try{
    const out=await feeds.watch(owner,"A",{source:grant.source,durationMs:1000,limit:1},
      ["x=>({status:'done',value:x,memory:null})"],AbortSignal.timeout(2200),()=>{},project=>project())
    assert.equal(out.reason,"stale");assert.equal(out.value,null)
  }finally{feeds.close()}
})

test("slow classification may describe the clip, but cannot refresh an expired observation",()=>{
  const t=new Timeline({origin:"app",channels:["audio","vision"],epoch:7,started:0})
  t.put("audio",{active:true},60,61);t.put("vision",Array(16).fill(.2),95,96)
  const pre=t.report(100);pre.interpretationScope="clip"
  const result=t.publish(pre,500)
  assert.deepEqual(result.values,{});assert.equal(result.status,"incomplete")
  assert.equal(result.audioHistory.current,false);assert.equal(result.publishedMs,500)
  assert.equal(result.clip.values.audio.active,true);assert.equal(result.clip.ages.audio,40)
  assert.ok(!("sampling" in result));t.close()
})

test("the first matching block wins even when a packet contains later silence",()=>{
  const track=new AudioTrack(),p=make(1,{data:Buffer.alloc(4800*4),sent:2110,received:2111})
  for(let i=0;i<768;i++){const v=Math.round(5000*Math.sin(i*Math.PI/24));p.data.writeInt16LE(v,i*4);p.data.writeInt16LE(v,i*4+2)}
  track.packet(p,block=>block.active)
  assert.equal(track.count,256);assert.equal(track.latest.active,true);assert.equal(track.pcm().length,512)
  assert.equal(track.latest.peakHz,1000);track.close()
})

test("an interrupted read is not silence; partial spectral padding never extends the clip",()=>{
  const track=new AudioTrack()
  for(let i=1;i<=8;i++)track.packet(make(i))
  const p=make(9)
  for(let i=0;i<480;i++){const v=Math.round(5000*Math.sin(i*Math.PI/24));p.data.writeInt16LE(v,i*4);p.data.writeInt16LE(v,i*4+2)}
  track.packet(p)
  assert.equal(track.events.length,0);assert.equal(track.coverage(2010,2100).pendingSamples,160)
  const length=track.pcm().length
  track.flush();track.flush()
  assert.equal(track.events.length,1);assert.equal(track.latest.samples,160)
  assert.equal(track.pcm().length,length);assert.equal(track.coverage(2010,2100).complete,true)
  assert.equal(track.coverage(2010,2200).complete,false);assert.equal(track.events[0].end,2100)
  track.close()
})

test("a short tone before the visual sample remains distinct from a silent window",()=>{
  const t=new Timeline({origin:"app",channels:["audio","vision"],epoch:2,started:0})
  for(let i=0;i<1280;i++){
    const v=i<256 ? .2*Math.sin(i*Math.PI/8):0
    t.track.input(v,v,(i+1)/16,b=>t.put("audio",b,b.at,b.at+1))
  }
  t.put("vision",Array(16).fill(.12),80,82)
  const report=t.report(83)
  assert.equal(report.values.audio.active,false);assert.equal(report.audioHistory.eventCount,1)
  assert.equal(report.pairs[0].afterSoundMs,80)
  t.close()
})

test("a 10ms tone in the last partial block is an event on both live and replay paths",async()=>{
  const t=new Timeline({origin:"app",channels:["audio"],epoch:1,started:2010})
  const pcm=Buffer.alloc(1440*2)
  for(let j=1;j<=9;j++){
    const p=make(j)
    if(j===9){
      for(let i=0;i<480;i++){const v=Math.round(5000*Math.sin(i*Math.PI/24));p.data.writeInt16LE(v,i*4);p.data.writeInt16LE(v,i*4+2)}
      for(let i=0;i<160;i++)pcm.writeInt16LE(Math.round(5000*Math.sin(i*Math.PI/8)),(1280+i)*2)
    }
    t.track.packet(p,b=>{t.put("audio",b,b.at,p.received)})
  }
  const result=t.endWindow("event","limit",2010,2101,2102)
  assert.equal(result.reason,"event");assert.equal(result.status,"observed")
  const synthetic=await replay({input:{frames:[{atMs:0,pcm16:pcm.toString("base64")}]}},AbortSignal.timeout(500))
  for(const out of [result,synthetic]){
    assert.equal(out.audioHistory.eventCount,1);assert.equal(out.values.audio.samples,160)
    assert.equal(out.values.audio.active,true);assert.equal(out.audioHistory.events[0].endMs,90)
  }
  t.close()
})

test("no-event requires continuous data; pre-visual sound is not mistaken for silence",()=>{
  for(const mode of ["gap","early","quiet"]){
    const t=new Timeline({origin:"app",channels:["audio","vision"],epoch:1,started:2010})
    for(let j=1;j<=10;j++){
      const p=make(j)
      if(mode==="early" && j===1)for(let i=0;i<480;i++)p.data.writeInt16LE(Math.round(5000*Math.sin(i*Math.PI/24)),i*4)
      t.track.packet(p,b=>{t.put("audio",b,b.at,p.received)})
    }
    t.put("vision",Array(16).fill(.25),2110,2111)
    const end=mode==="gap"?2200:2112
    const final=t.publish(t.endWindow("event","limit",2010,end,end),end+1)
    assert.equal(final.status,{gap:"incomplete",early:"unpaired-event",quiet:"no-event"}[mode])
    t.close()
  }
})
