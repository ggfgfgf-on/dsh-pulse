import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {Reservoir,Cadence,MODES,SAFE,MIN,MAX,clockLink} from "../servo.js"
import {tape,evaluate,fitServo} from "./run-servo.js"
const weights=JSON.parse(readFileSync(new URL("../servo-model.json",import.meta.url),"utf8"))
const frame=(ms,delta=.08)=>({ms,delta,pending:false,workMs:6})

test("temporal response differs with dt and with variable conductance",()=>{
  const step=(v,dt)=>new Reservoir(v).step(.6,1,.4,dt)[4]
  assert.notEqual(step(true,24),step(false,24))
  assert.notEqual(step(true,54),step(true,24))
  const r=new Reservoir();for(let i=1;i<=500;i++)r.step(i%2,1,.02,i%490+1)
  assert([...r.state].every(v=>Number.isFinite(v)&&Math.abs(v)<=1));r.reset();assert(r.state.every(v=>v===0))
})
test("a gap resets state; invalid frame and duplicate time return safe period",()=>{
  for(const mode of MODES){
    const c=new Cadence(mode,weights[mode]);const a=c.observe(frame(10))
    c.observe(frame(32,1));assert.equal(c.observe(frame(1032)),a)
    assert.equal(c.observe(frame(1032)),SAFE);assert.equal(c.observe(frame(1099,NaN)),SAFE)
    assert.equal(c.observe({...frame(1200),workMs:400}),SAFE)
    for(let i=0;i<600;i++){const out=c.observe(frame(i*47,i%15===0?1:.001));assert(Number.isInteger(out)&&out>=MIN&&out<=MAX)}
  }
  assert.throws(()=>new Cadence("liquid",[NaN]))
})
test("cadence response has no authority; generation and sequence discard stale observations",()=>{
  const sent=[];const link=clockLink("liquid",weights.liquid,x=>sent.push(x))
  const msg={kind:"observe",id:6,seq:1,...frame(100)}
  link.receive(msg); link.receive(msg); link.receive({kind:"cut",id:7});link.receive({...msg,seq:2})
  link.receive({kind:"line",id:7,seq:5,line:"press 1"});link.receive({...msg,id:7,seq:3})
  assert.deepEqual(sent.map(x=>x.kind),["period","period"])
  for(const m of sent)assert.deepEqual(Object.keys(m).sort(),["id","interval","kind","seq"])
})
test("training weights reproduce from independent seeds",()=>{assert.deepEqual(fitServo(),weights)})
test("shared tapes, no hidden targets or rewards influence scheduler, pooled observations obey budget",()=>{
  const scenes=[tape(951,"shifted"),tape(300,"standard")]
  const start=JSON.stringify(scenes);const counts=new Set()
  for(const mode of MODES){
    const r=evaluate(scenes,mode,weights);counts.add(r.events+"/"+r.decoys)
    assert.equal(JSON.stringify(scenes),start);assert(r.captures<=2*(3+Math.floor(950*16/80)));assert(r.events>0 && r.decoys>0)
    assert.equal(r.falseAlarms,0);assert(r.p95>=r.p50)
  }
  assert.equal(counts.size,1)
})
test("miss and decoy counted separately, late read is a miss",()=>{
  const frames=[{ms:0,content:1,phase:0,pending:false,workMs:24,lost:false,event:0}]
  const events=[{at:0,until:12,kind:"signal",id:0},{at:20,until:50,kind:"decoy",id:1}]
  const report=evaluate([{frames,events}],"liquid",weights)
  assert.equal(report.missed,1);assert.equal(report.events,1);assert.equal(report.late,1);assert.equal(report.decoys,1);assert.equal(report.falseAlarms,0)
})
