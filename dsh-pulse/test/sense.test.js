import test from "node:test"
import assert from "node:assert/strict"
import {AudioTrack,features,bearing} from "../authoring/sense/acoustics.js"
import {AudioRoutes} from "../authoring/sense/classify.js"
import {PanelBus,parseListen} from "../authoring/sense/live.js"
import {Senses} from "../authoring/sense/hub.js"
import {Timeline} from "../authoring/sense/timeline.js"
import {Observations} from "../authoring/streams.js"
import {now} from "../authoring/sense/native.js"

const signal=()=>AbortSignal.timeout(4000)
function setup(t){
  const feeds=new Observations(),sense=new Senses(feeds),agent={id:"agent"},bus=new PanelBus()
  const session={bus,life:new AbortController(),app:{send(){}}}
  const call=(args,owner=agent,dir="local")=>sense.invoke(args,owner,dir,signal())
  const command=raw=>sense.command(raw,session,agent,"local",signal())
  bus.event({kind:"cut",id:2})
  bus.event({kind:"state",mode:"window",stage:"preview",binding:{pid:245,birth:"132456789000000001"}})
  t.after(async()=>{feeds.close();await sense.close()})
  return {call,command,sense,agent,bus,session,feeds}
}
const tone=(ms=96)=>{
  const data=Buffer.alloc(ms*32)
  for(let i=0;i<ms*16;i++)data.writeInt16LE(Math.round(4000*Math.sin(i*Math.PI/8)),2*i)
  return data.toString("base64")
}
const vision=Array(16).fill(.22)

test("labelled replay keeps application playback separate from user instructions",async t=>{
  const {call}=setup(t)
  const result=await call({action:"replay",policy:"duplex",input:{frames:[
    {atMs:0,pcm16:tone(),origin:"app"},{atMs:6,text:"停止"},{atMs:58,vision},{atMs:92,structure:{stage:"working"}}]}})
  assert.equal(result.source,"replay");assert.equal(result.values.text,"停止")
  assert.equal(result.values.audio.role,"evidence");assert.equal(result.values.audio.peakHz,1000)
  assert.equal(result.audioHistory.eventCount,1)
  assert.equal(result.pairs.find(x=>x.channel==="text").order,"uncertain")
  assert.ok(result.sampling.interval>=32&&result.sampling.interval<=128)
  assert.equal(result.values.structure.stage,"working");assert.ok(!JSON.stringify(result).includes("pcm16"))
  const mixed=await call({action:"replay",input:{frames:[{atMs:0,pcm16:tone(),origin:"mix",vision}]}})
  assert.equal(mixed.pairs[0].scope,"time-only")
})

test("future audio cannot change an earlier Duplex sampling decision",async t=>{
  const {call}=setup(t)
  const run=pcm16=>call({action:"replay",policy:"duplex",input:{frames:[{atMs:0,pcm16},{atMs:5,vision}]}})
  assert.deepEqual((await run(tone())).sampling,(await run(Buffer.alloc(96*32).toString("base64"))).sampling)
  await assert.rejects(call({action:"replay",input:{frames:[{atMs:50,text:"a"},{atMs:30,text:"b"}]}}),/backwards/)
  await assert.rejects(call({action:"replay",input:{frames:[{atMs:0,pcm16:tone(),origin:"mic"},{atMs:96,pcm16:tone(),origin:"app"}]}}),/source/)
  const stale=await call({action:"replay",input:{frames:[{atMs:0,text:"old",receivedMs:800}]}})
  assert.equal(stale.status,"incomplete");assert.equal(stale.rejected,1)
})

test("deactivated epoch and a stale source cannot inject fresh evidence",()=>{
  const tl=new Timeline({epoch:3,origin:"mic",started:100,channels:["text"]})
  assert.equal(tl.put("text","bad",120,140,2),false)
  assert.equal(tl.put("text","ok",130,145,3),true)
  assert.equal(tl.put("text","old",120,160,3),false)
  assert.deepEqual(tl.snapshot(400).values,{})
  tl.close();assert.equal(tl.put("text","late",410,415,3),false)
})

test("16ms spectrum, pitch trajectory, bounded PCM and channel calibration",()=>{
  const track=new AudioTrack()
  for(let i=0;i<52000;i++){const x=.3*Math.sin(2*Math.PI*250*i/16000);track.input(x,x,(i+1)/16)}
  assert.equal(track.pcm().length,96000);assert.equal(track.latest.peakHz,250)
  assert.equal(track.summary(0).prosody.pitchRangeHz[0],250)
  assert.equal(features(new Float32Array(256)).vector.length,8)
  const l=Float32Array.from({length:256},(_,i)=>Math.sin(i*i*1.19))
  const r=l.map((_,i)=>l[i-3]??0)
  assert.ok(bearing(l,r,100).degrees<0);assert.ok(bearing(r,l,100).degrees>0)
  assert.equal(bearing(l,null,100),null);assert.equal(bearing(l,r,null),null)
  track.close();assert.equal(track.pcm().length,0);assert.ok(!track.raw.some(Boolean))
})

test("model cannot activate devices, switch application, or request native audio implicitly",async t=>{
  const {agent,call,command,session,bus}=setup(t)
  await assert.rejects(call({action:"listen",source:"mic"}),/Invalid/)
  await assert.rejects(command("listen app native"),/原生音频/)
  assert.throws(()=>parseListen("mix pair=60"))
  await command("listen view state")
  const [grant]=(await call({action:"list"})).sources
  assert.deepEqual((await call({action:"list"},{id:agent.id})).sources,[])
  assert.deepEqual((await call({action:"list"},agent,"other")).sources,[])
  await assert.rejects(call({action:"sample",source:grant.source,channels:["audio"]}),/outside/)
  assert.equal((await call({action:"list"})).sources.length,1)
  const waiting=call({action:"sample",source:grant.source})
  const rejected=assert.rejects(waiting,/cancel|abort/i)
  bus.event({kind:"cut",id:3});await rejected
  assert.equal(session.bus.listeners.size,0)
  assert.deepEqual((await call({action:"list"})).sources,[])
})

test("no data, unavailable labels, and a changed label are distinguishable",async t=>{
  const {call,command,session,bus}=setup(t)
  const sample=async()=>{
    await command("listen text");const [g]=(await call({action:"list"})).sources
    return call({action:"sample",mode:"event",durationMs:350,source:g.source})
  }
  assert.equal((await sample()).status,"incomplete")
  session.app.send=m=>{if(m.kind==="sample-labels")bus.event({...m,unavailable:true})}
  await assert.rejects(sample(),/unavailable/)
  let count=0
  session.app.send=m=>{if(m.kind==="sample-labels")bus.event({...m,acquired:now(),labels:[count++?"next":"first"]})}
  const result=await sample();assert.equal(result.reason,"event");assert.equal(result.values.text,"next")
})

test("cancel, ask, preview and speak use the latest generation and explicit acknowledgement",async t=>{
  const {call,command,session,bus}=setup(t)
  await command("voice");bus.event({kind:"cut",id:3});bus.event({kind:"ask",id:4})
  await assert.rejects(call({action:"speak",text:"old"}),/voice/)
  session.app.send=msg=>{assert.equal(msg.id,4);bus.event({kind:"speech-ack",id:4,nonce:msg.nonce,started:true})}
  await command("voice");const result=await call({action:"speak",text:"ready"})
  assert.equal(result.status,"started")
  await assert.rejects(call({action:"speak",text:"again"}),/voice/)
})

test("a trusted native route must match both model and provider, and receives a temporary clip",async()=>{
  let model="one",retained
  const routes=new AudioRoutes(),agent={model:{current:()=>({provider:"local",model})}}
  const remove=routes.register({provider:"local",model,interpret:async p=>{retained=p.pcm16le;return "audio"}})
  const route=routes.current(agent),track={pcm:()=>Buffer.from([1,2])}
  assert.deepEqual(await routes.run(route,agent,track,signal()),{role:"evidence",text:"audio"})
  assert.deepEqual([...retained],[0,0])
  model="two";await assert.rejects(routes.run(route,agent,track,signal()),/changed/)
  remove();model="one";assert.equal(routes.current(agent),null)
})

test("a 16ms change followed immediately by a neutral frame returns the triggering values",async t=>{
  const {call,command,bus}=setup(t)
  await command("listen view")
  const [grant]=(await call({action:"list"})).sources
  const pending=call({action:"sample",source:grant.source,mode:"event",durationMs:450})
  const frame=(seq,v)=>{const stamp=now();bus.event({kind:"observe",id:2,seq,acquired:stamp,sent:stamp,
    workMs:0,grid:Array(16).fill(v),pending:false,requestedPeriod:80})}
  frame(1,.12)
  await new Promise(resolve=>setTimeout(resolve,16))
  frame(2,.78);frame(3,.12)
  const result=await pending
  assert.equal(result.reason,"event");assert.equal(result.sequence,2)
  assert.deepEqual(result.values.vision.grid,Array(16).fill(.78))
})

test("an unsuccessful source change revokes the prior unused offer",async t=>{
  const {command,call}=setup(t)
  await command("listen text")
  const [old]=(await call({action:"list"})).sources
  await assert.rejects(command("listen app native"),/原生音频/)
  await assert.rejects(call({action:"sample",source:old.source}),/expired source/)
  assert.deepEqual((await call({action:"list"})).sources,[])
})

test("a rejected late label cannot trigger a phantom change",async t=>{
  const {call,command,session,bus}=setup(t)
  session.app.send=m=>{
    if(m.kind!=="sample-labels")return
    bus.event({...m,acquired:now(),labels:["same"]})
    bus.event({...m,acquired:now()-6,labels:["ignored"]})
    bus.event({...m,acquired:now(),labels:["same"]})
  }
  await command("listen text")
  const [g]=(await call({action:"list"})).sources
  const result=await call({action:"sample",mode:"event",source:g.source,durationMs:230})
  assert.equal(result.status,"no-event");assert.ok(result.rejected>0)
})
