import test from "node:test"
import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {estimate} from "./simple.mjs"

const model=JSON.parse(await readFile("model.json"))
const state={status:"ready",x:160,v:150},key="first"
const frame=(atMs,x)=>({atMs,readyMs:atMs+5,x,key})
const ack=(value,receivedMs)=>({value,receivedMs,key})
const q={action:"brake",key,atMs:200,state,frames:[],receipt:null}
const run=change=>estimate({model,domain:model.domain,cases:[{...q,...change}]}).results[0]

test("a completely absent receipt cannot become either a refusal or a completion",()=>{
  for(const x of [170,187]){
    const seen=run({frames:[frame(180,x)]})
    assert.equal(seen.status,x===170?"motion-change":"no-change-yet")
    assert.equal(seen.receipt,null);assert.ok(!("executed" in seen || "retry" in seen))
    assert.ok(seen.priorEffect && seen.priorCoast)
  }
  assert.equal(run({}).status,"pending")
})

test("never use a delayed receipt or unfinished frame at an earlier cutoff",()=>{
  const same={atMs:100,frames:[frame(80,171)]}
  const hidden={...same,receipt:ack("refused",101),frames:[...same.frames,frame(97,165)]}
  assert.deepEqual(run(hidden),run(same))
  const late=run({atMs:200,receipt:ack("applied",183),frames:[frame(175,186)]})
  assert.equal(late.status,"reported-effect");assert.equal(late.estimateX,187.45)
  assert.equal(run({action:"wait100",atMs:100,frames:[frame(72,171)]}).status,"pending")
})

test("incompatible channels, stale frames, wrong keys and invalid input cannot predict",()=>{
  for(const args of [
    {frames:[frame(180,171)],receipt:ack("refused",40)},
    {frames:[frame(180,187)],receipt:ack("applied",55)},
    {frames:[frame(80,170)]},{frames:[{...frame(180,170),key:"other"}]},
    {frames:[frame(185,170),frame(169,170)]},{frames:[frame(170,240)]},
    {receipt:{...ack("applied",42),key:"other"}},{action:"wait100",receipt:ack("applied",12)},
    {state:{...state,status:"unavailable"}},{state:{...state,v:NaN}},{oracle:true},{goal:200}
  ]){const result=run(args);assert.equal(result.status,"abstain");assert.ok(!("estimateX" in result))}
})

test("one response delay accounts for braking, reversal and waiting in both directions",()=>{
  for(const v of [150,-150]){
    const get=action=>run({action,state:{...state,v},atMs:0}).estimateX
    assert.ok(Math.abs((get("wait100")-get("brake"))-.1*v)<.002)
    assert.ok(Math.abs((get("reverse")+get("coast"))/2-get("brake"))<.002)
    assert.equal(run({state:{...state,v},receipt:ack("refused",25)}).estimateX,get("coast"))
  }
})

test("a stale frame cannot suppress a bound response or become a position observation",()=>{
  for(const value of ["applied","refused"]){
    const receipt=ack(value,155)
    const old=run({frames:[frame(80,172)],receipt})
    assert.deepEqual(old,run({receipt}));assert.equal(old.observedAt,null)
    assert.equal(old.receipt,value)
  }
  const wrong={...ack("refused",140),key:"another"}
  assert.equal(run({receipt:wrong,frames:[frame(75,171)]}).status,"abstain")
})
