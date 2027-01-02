import test from "node:test"
import assert from "node:assert/strict"
import {EventEmitter} from "node:events"
import {crc32,deflateSync} from "node:zlib"
import {setTimeout as sleep} from "node:timers/promises"
import {pageSource,taskSession,verifiedTap,windowSession} from "dsh-pulse/sdk"

function picture(red){
  function chunk(type,data){
    const b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);b.write(type,4);data.copy(b,8)
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b
  }
  const hdr=Buffer.alloc(13);hdr.writeUInt32BE(40);hdr.writeUInt32BE(24,4);hdr[8]=8;hdr[9]=2
  const rgb=Buffer.alloc(121*24);rgb.set([red,22,33],1)
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",hdr),chunk("IDAT",deflateSync(rgb)),chunk("IEND",Buffer.alloc(0))])
}

const region=[0,0,500,500],point={x:6,y:5}
const effects=[{action:"move",region},{action:"tap",region}]
function fixture(t,kind){
  const life=new AbortController(),signal=life.signal,received=[]
  let color=10,reads=0
  const page=Object.assign(new EventEmitter(),{isClosed:()=>false,viewportSize:()=>({width:40,height:24}),
    screenshot:async()=>{reads++;return picture(color)},mouse:{
      async move(){received.push("move");color=kind==="moved"?65:kind==="popup"?55:45},
      async down(){received.push("down")},
      async up(){received.push("up");if(kind==="success")color=90}
    }})
  const source=pageSource(page,{clip:{x:0,y:0,width:40,height:24},limit:6,signal,check:()=>true,
    gestures:["move","tap"],approve:p=>p.limit===2})
  const run=taskSession({source,signal})
  t.after(async()=>{await run.close();source.close();life.abort()})
  const options={locate:()=>point,ready:f=>f.pixels[2]===45,confirm:f=>f.pixels[2]===90,idleMs:110}
  const start=(custom={},stage={})=>run.runStage({steps:verifiedTap({...options,...custom}),effects,
    name:"controlled receipt",ms:1400,tick:10,maxAgeMs:180,verifyOutcome:f=>f.pixels[2]===90,...stage})
  return {run,start,received,reads:()=>reads}
}

for(const kind of ["moved","popup","hover-only","ignored","success"])test("freshly located tap: "+kind,async t=>{
  const x=fixture(t,kind)
  const r=await x.start(kind==="hover-only"?{confirm:f=>f.pixels[2]!==10}:{})
  if(kind==="success"){
    assert.equal(r.level,"effect-confirmed");assert.equal(r.effectConfirmed,true)
    assert.equal(r.businessConfirmed,false);assert.equal(r.seen,2)
    assert.ok(r.tail[0].ackFrame>r.tail[0].frame);assert.ok(r.tail[1].frame>r.tail[0].frame)
    assert.ok(r.timing.firstPressMs>=r.timing.firstDispatchMs)
  }else{
    assert.equal(r.level,"unresolved");assert.equal(r.pending,true);assert.equal(r.effectConfirmed,false)
    await assert.rejects(x.start(),/review/)
  }
  assert.equal(x.received.filter(z=>z==="down").length,["ignored","success"].includes(kind)?1:0)
  assert.equal(x.received.filter(z=>z==="down").length,x.received.filter(z=>z==="up").length)
})

test("a loose step ack cannot bypass the requested terminal evidence",async t=>{
  const x=fixture(t,"ignored")
  const r=await x.start({confirm:(_f,_p,phase)=>phase==="after"})
  assert.equal(r.observedComplete,false);assert.equal(r.effectConfirmed,false)
  assert.deepEqual(x.received,["move","move","down","up"])
  assert.equal(r.pending,true);assert.equal(r.sequence.confirmed,1)
})

test("late preparation takes a fresh measurement before any send",async t=>{
  const x=fixture(t,"success");let n=0
  const r=await x.start({locate:async()=>{if(!n++)await sleep(65);return point}},{maxAgeMs:130,reserveMs:85})
  assert.ok(n>=2);assert.ok(r.timing.refreshed>0);assert.equal(r.effectConfirmed,true)
  assert.equal(x.received.filter(z=>z==="down").length,1)
})

test("window entry rejects invalid binding before starting a worker",async()=>{
  const signal=new AbortController().signal
  await assert.rejects(windowSession({hwnd:0,pid:0,width:40,height:40,limit:0,signal,check:()=>true}),/binding/)
  await assert.rejects(windowSession({hwnd:1,pid:1,width:40,height:40,limit:1,signal,check:()=>true}),/approval/)
})
