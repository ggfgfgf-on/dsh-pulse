import test from "node:test"
import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {belief} from "./belief.mjs"
import {binding} from "./binding.mjs"

const model=JSON.parse(await readFile("model.json"))
const id=binding("first",2,3),other=binding("first",5,3)
const init={...id,model}
const input=(seq,symbol="absent")=>({...id,at:80+100*(seq-1),seq,symbol,receipt:null})
const evidence=(result="applied")=>({result,request:id.request,target:id.target})
const run=(o,m=init,seq=o.seq,left=4-seq)=>belief({observation:o,memory:m,meta:{seq,elapsedMs:80+(seq-1)*100,remainingMs:500,checksLeft:left}})

test("the same first three observations do not reveal whether a notification is going to be delivered",()=>{
  let m=init
  for(const seq of [1,2,3]){const r=run(input(seq,"after"),m);assert.equal(r.status,"again");m=r.memory}
  const before=structuredClone(m)
  const a=run({...input(4),receipt:evidence()},m),b=run(input(4),m)
  assert.deepEqual(a.value.history,b.value.history.slice(0,3));assert.deepEqual(m,before)
  assert.equal(a.value.status,"reported");assert.equal(b.value.status,"unresolved")
  assert.equal(a.value.verified,false);assert.equal(b.value.verified,false)
  assert.equal(b.value.needsAudit,true);assert.ok(!b.value.reported)
})

test("past evidence changes later probabilities, but never completes the work",()=>{
  const histories=["after","beforeIdle"].map(s=>run(input(1,s)).memory)
  const outcomes=histories.map(m=>run(input(2),m,2,0).value)
  assert.notDeepEqual(outcomes[0].history[1].p,outcomes[1].history[1].p)
  for(const y of outcomes){
    assert.equal(y.status,"unresolved");assert.equal(y.verified,false)
    assert.ok(!("retry" in y || "execute" in y || "reported" in y))
    assert.ok(Math.abs(y.history[1].p.reduce((a,b)=>a+b,0)-1)<.000001)
  }
})

test("wrong request, row, generation, clock, future labels and forged state are rejected",()=>{
  const o=input(1)
  for(const bad of [{request:other.request},{target:"other"},{generation:other.generation},{at:180},{seq:3},
    {truth:"verified"},{symbol:"unknown-signal"},{receipt:{...evidence(),request:other.request}},
    {receipt:{...evidence(),target:"next"}},{receipt:evidence("maybe")}]){
    const r=run({...o,...bad},init,1);assert.equal(r.status,"handoff");assert.ok(!r.value)
  }
  assert.equal(run(o,{...init,matched:true}).status,"handoff")
  assert.equal(run({...input(2),generation:id.generation+1},run(o).memory).status,"handoff")
})

test("a strong visual hint is not a receipt; a malformed calibration table cannot give a verdict",()=>{
  const broken=structuredClone(init);broken.model.grid[0]=[0,1,1,1]
  assert.equal(run(input(1),broken).status,"handoff")
  const confident=structuredClone(init);confident.model.grid[0]=[0,0,1,0]
  const r=run(input(1),confident,1,0);assert.equal(r.value.status,"unresolved")
  assert.equal(r.value.verified,false);assert.ok(!r.value.reported)
})
