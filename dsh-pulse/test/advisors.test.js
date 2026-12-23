import test from "node:test"
import assert from "node:assert/strict"
import {previewAdvisor,optionalClock} from "../authoring/sense/advisors.js"
import {Dual2,EventDual} from "../authoring/sense/duplex.js"
import {replay} from "../authoring/sense/timeline.js"

const blank=()=>Array(16).fill(.122)
function bar(n){
  const grid=blank()
  for(let j=0;j<4;j++)grid[j]+=.227*Math.max(0,Math.min(1,n*4-j))
  return grid
}

test("progress needs a wrap and consistent intervals; flat, stale or mismatched grids reset it",()=>{
  const p=optionalClock("periodic")
  for(let i=0;i<10;i++)assert.equal(p.observe(bar(.6),2,i*80).fallback,true)
  p.reset();const pass=[.22,.62,.02,.42,.82].map((x,j)=>p.observe(bar(x),4,j*80,j*80+6))
  assert.ok(pass.slice(0,3).every(v=>v.fallback));assert.equal(pass.at(-1).reason,"locked")
  assert.equal(p.observe(bar(.22),2,400,500).reason,"timing")
  assert.equal(p.observe(bar(.62),2,480).fallback,true)
  const inverted=bar(.5);inverted[3]=.34;assert.equal(p.observe(inverted,4,560).reason,"layout")
  assert.equal(p.observe(bar(.2),1,640).reason,"acquiring")
})

test("a discontinuity cannot publish an old schedule or leak another generation’s motion",()=>{
  for(const mode of ["periodic","event"]){
    const packets=[];let t=500
    const c=previewAdvisor(mode,m=>packets.push(m),()=>t)
    const emit=(seq,id=1,age=5)=>c.receive({kind:"observe",id,seq,workMs:3,acquired:t-age,sent:t,grid:bar(.5)})
    emit(1);emit(1);emit(2,0);assert.equal(packets.length,1)
    t+=80;assert.equal(emit(4).reason,"gap");t+=80;assert.equal(emit(5,1,200).reason,"timing")
    c.receive({kind:"cut",id:2});t+=80;emit(6);assert.equal(packets.length,3)
    emit(1,2);assert.equal(packets.at(-1).id,2)
    for(const p of packets){assert.equal(p.kind,"period");assert.ok(Number.isInteger(p.interval)&&p.interval>=32&&p.interval<=160)}
  }
})

test("event refresh is bounded, preserves normal path when quiet and isolates its state",()=>{
  const model=new EventDual(.54),legacy=new Dual2(),x=new Float32Array(44)
  x[34]=.5
  for(let j=0;j<12;j++){x[38]=j/12;x[39]=j/12;assert.deepEqual(model.forward(x).q,legacy.forward(x).q)}
  assert.equal(model.updates,6);model.reset()
  for(let j=0;j<12;j++){x[36]=.92;model.forward(x)}
  assert.equal(model.updates,9);assert.equal(model.extra,3);model.reset();assert.equal(model.updates,0)
  assert.equal(model.previous,null)
})

test("delayed text never changes the earlier event clock and replay never requests devices",async()=>{
  const frames=[{atMs:0,vision:blank()},{atMs:16,receivedMs:110,text:"press"},{atMs:80,vision:blank()}]
  const run=rows=>replay({policy:"event",channels:["vision","text"],input:{frames:rows}},AbortSignal.timeout(1000))
  const late=await run(frames),silent=await run([frames[0],frames[2]])
  assert.deepEqual(late.sampling,silent.sampling);assert.equal(late.source,"replay")
  const onTime=await run([frames[0],{...frames[1],atMs:80,receivedMs:80},frames[2]])
  assert.equal(onTime.sampling.boost,true)
  const delayedFrame=await run([frames[0],{...frames[2],receivedMs:168}])
  assert.equal(delayedFrame.sampling.reason,"timing");assert.equal(delayedFrame.sampling.fallback,true)
})
