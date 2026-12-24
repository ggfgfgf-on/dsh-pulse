import test from "node:test"
import assert from "node:assert/strict"
import {propose,SemanticPair,GrantClock} from "../authoring/field.js"
import {Senses} from "../authoring/sense/hub.js"
import {Observations} from "../authoring/streams.js"

const readState=(state,revision=1)=>({role:"order",instance:"v3",key:"r2",state,revision})
function traces(){
  const seq=(n,layout)=>[["open","check","checked"],["checked","save","stored"],["open","refer","review"],["review","file","stored"]].map(([a,action,b],i)=>({
    run:"run"+n,layout,action,prior:readState(a,i),after:readState(b,i+1),outcome:"applied",ticket:`op-${n}-${i}`,observer:"journal"}))
  return {action:"plan",input:{current:readState("open"),goal:"stored",training:[...seq(1,"cards"),...seq(2,"list")],holdout:seq(3,"other")}}
}

test("learn from consistent transitions and return a new proposal only on fresh state",async t=>{
  const s=new Senses(new Observations());t.after(()=>s.close())
  const spec=traces(),first=await s.invoke(spec,{id:"case"},"scope",AbortSignal.timeout(800))
  assert.equal(first.steps.length,2);assert.equal(first.steps[1].predicted,"stored");assert.equal(first.authorized,false)
  const next=structuredClone(spec);const {role,...old}=next.input.current;next.input.previous=old
  assert.equal(propose(next).reason,"stale-or-replaced")
  next.input.current=readState("open",2);next.input.blocked=[first.steps[0].action]
  const other=propose(next);assert.equal(other.replanned,true);assert.notEqual(other.fingerprint,first.fingerprint)
  assert.equal(other.requiresFreshReview,true);assert.notEqual(other.steps[0].action,first.steps[0].action)
  next.input.current.instance="new";assert.equal(propose(next).status,"abstain")
  await assert.rejects(s.invoke({...spec,approval:true},{id:"case"},"scope",AbortSignal.timeout(800)))
})
test("conflicting outcome, overlapping holdout, replayed evidence, no independent trial all abstain",()=>{
  const x=traces();x.input.holdout[0].outcome="unknown";x.input.holdout[2].after.instance="replaced"
  assert.equal(propose(x).status,"abstain")
  const y=traces();y.input.holdout[1].layout="cards";assert.equal(propose(y).reason,"overlap")
  const z=traces();z.input.training[0].ticket=z.input.holdout[2].ticket;assert.equal(propose(z).reason,"duplicate-proof")
  const w=traces();w.input.training=w.input.training.slice(0,4);assert.equal(propose(w).status,"abstain")
})

const selector={role:"button",label:"检查"},obj={key:"inspect",role:"button",state:"visible",instance:"first",box:[2,4,17,49]}
const frame=(...items)=>({values:{structure:{items,sourceId:"app",revision:8},text:items.map(i=>({key:i.key,label:"检查"}))}})
test("ambiguity, anonymous keys and replacement even after a lost frame suppress the target",()=>{
  const s=new SemanticPair(selector)
  assert.equal(s.read(frame({...obj,key:"local:1"})).reason,"unstable")
  assert.equal(s.read(frame(obj,{...obj,key:"k"})).reason,"ambiguous")
  assert.equal(s.read(frame(obj)).reason,"need-second-read")
  const result=s.read(frame({...obj,box:[5,6,25,65]}));assert.equal(result.status,"candidate");assert.equal(result.authorized,false)
  assert.equal(s.read(frame()).reason,"missing");assert.equal(s.read(frame({...obj,instance:"new"})).reason,"replaced")
  assert.equal(s.read(frame(obj)).reason,"replaced")
})
test("grant clock allows bounded drift, but not resets, backward samples, drift jumps or silent domain changes",()=>{
  const mark=(k,off=35)=>({sentMs:k,receivedMs:k+2,remoteMs:k+off,sampleMs:k+off-1})
  for(const invalid of [c=>c.read(mark(90),90,95,1),c=>c.read(mark(165),165,168,2),c=>c.read(null,200,205,1),c=>c.read(mark(180,60),180,182,1),c=>c.read(mark(1700),1700,1703,1)]){
    const c=new GrantClock();c.read(mark(0),0,4,1);c.read(mark(100,35.01),100,105,1);assert.throws(()=>invalid(c))
    assert.throws(()=>c.read(mark(250),250,253,1))
  }
})
