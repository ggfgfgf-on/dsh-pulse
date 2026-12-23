import assert from "node:assert/strict"
import test from "node:test"
import {estimate,Experience} from "./experience.mjs"

const form={app:"form",workspace:"A",version:1,operation:"fill",schema:1}
const queue={...form,app:"queue",operation:"archive"}
const input=(scope,round=0)=>({scope,round,request:"request-a",target:"row-1",notification:null,symbols:["absent","beforeIdle","beforeBusy","beforeIdle"]})
const receipt=(o,extra={})=>({scope:o.scope,round:o.round,request:o.request,target:o.target,verdict:"applied",attempts:1,available:o.round+1,writes:1,...extra})
const prior=Array(8).fill(.5)
function run(bank,o){
  return estimate({prior,batches:[{round:o.round,scope:o.scope,profile:bank.profile(o.scope),rows:[o]}]}).results[0][0]
}

test("an audit cannot teach another app, object, operation or workspace; repeats are inert",()=>{
  const bank=new Experience();bank.begin(0,[form,queue])
  const q=input(queue),f=input(form);bank.register(f,run(bank,f));bank.register(q,run(bank,q))
  assert.equal(bank.accept(f,receipt(f)),"timing")
  bank.begin(1,[form,queue])
  for(const wrong of [queue,{...form,workspace:"B"},{...form,operation:"archive"},{...form,version:2},{...form,schema:2}])
    assert.equal(bank.accept(f,receipt(f,{scope:wrong})),"identity")
  assert.equal(bank.accept(f,receipt(f,{target:"another"})),"identity")
  for(const change of [{attempts:2},{writes:2},{verdict:"refused"}])assert.equal(bank.accept(f,receipt(f,change)),"conflict")
  assert.equal(bank.accept(f,receipt(f)),"accepted");assert.equal(bank.accept(f,receipt(f)),"unbound")
  assert.equal(run(bank,input(form,1)).weight,1);assert.equal(run(bank,input(queue,1)).weight,0)
  assert.equal(bank.accept(q,receipt(q,{verdict:"unknown",writes:0})),"unresolved")
  assert.equal(run(bank,input(queue,1)).probability,.5)
})

test("upgrade retires delayed evidence, cannot bring back a superseded profile",()=>{
  const next={...form,version:2},bank=new Experience();bank.begin(0,[form])
  const f=input(form);bank.register(f,run(bank,f));bank.begin(1,[form]);bank.accept(f,receipt(f))
  const other=input(form,1);bank.register(other,run(bank,other));bank.begin(2,[next])
  assert.equal(bank.accept(other,receipt(other)),"retired")
  assert.equal(run(bank,input(next,2)).weight,0);assert.throws(()=>bank.begin(3,[form]),/retired/)
  assert.throws(()=>bank.profile(form),/scope/)
})

test("fresh feedback halves after four rounds; idle counts expire and snapshots do not carry permissions",()=>{
  const bank=new Experience();const f=input(form);bank.begin(0,[form]);bank.register(f,run(bank,f))
  bank.begin(1,[form]);bank.accept(f,receipt(f));bank.begin(5,[form])
  const result=run(bank,input(form,5));assert.equal(result.weight,.5);assert.equal(result.status,"unresolved")
  const view=bank.snapshot();assert.ok(!/row-1|request-a|symbols|receipt|permission/.test(JSON.stringify(view)))
  view.profiles[0].bins[4][1]=1000;assert.equal(run(bank,input(form,5)).weight,.5)
  bank.begin(10,[form]);assert.equal(run(bank,input(form,10)).weight,0)
})

test("a receipt is not a training label, invalid clocks and scope mismatches do not give a forecast",()=>{
  const bank=new Experience();bank.begin(0,[form]);const f=input(form)
  const observed={...f,notification:"applied"};const r=run(bank,observed)
  assert.equal(r.status,"reported");assert.equal(r.verified,false);assert.throws(()=>bank.register(observed,r))
  const p=bank.profile(form)
  for(const modified of [{...p,scope:queue},{...p,latest:0},{...p,round:1}]){
    const invalid=estimate({prior,batches:[{scope:form,round:0,profile:modified,rows:[f]}]}).results[0]
    assert.equal(invalid.status,"handoff");assert.ok(!Object.hasOwn(invalid,"probability"))
  }
  assert.equal(run(bank,{...f,answer:true}).status,"handoff")
})
