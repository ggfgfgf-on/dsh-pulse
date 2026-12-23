import {test} from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {makePlanner} from "../planner.js"
import {hintStream,TTL} from "../sensor.js"
import {train,simulate,traces} from "./train-sensor.js"
const model=JSON.parse(readFileSync(new URL("../sensor-model.json",import.meta.url),"utf8"))
test("weights reproduce exactly; runtime and simulator agree on TTL",()=>{
  assert.equal(model.weights.length,97)
  assert.equal(model.weights.every(Number.isFinite),true)
  assert.deepEqual(train(),model)
  const src=readFileSync(new URL("../native/WarmRead.cs",import.meta.url),"utf8")
  assert.ok(src.includes(`FreshMs=${TTL};`))
})
test("frame hints cannot approve or dispatch; every policy has identical committed lines",async()=>{
  for (const mode of ["lab","window"])for (const policy of ["net","rule","off"]){
    const out=[]; const ctx={get:()=>({async *stream(){for(const text of ["p","ress ","1","\npress 2\n"])yield {type:"text-delta",index:0,text}}})}
    const p=makePlanner(ctx,{model:{current:()=>({})}},m=>out.push(m),2000,policy)
    await p.receive({kind:"ask",mode,id:5})
    assert.deepEqual(out.filter(x=>x.kind==="line").map(x=>x.line),["press 1"])
    const hits=out.filter(x=>x.kind==="warm");assert(hits.length<=1)
    if(mode==="lab" || policy==="off")assert.equal(hits.length,0)
    if(mode==="window" && policy==="rule")assert.deepEqual(hits,[{kind:"warm",id:5}])
  }
})
test("no preview if model signal is cut after a hint",async()=>{
  const out=[], gate=Promise.withResolvers(), seen=Promise.withResolvers()
  const ctx={get:()=>({async *stream(){yield {type:"text-delta",text:"press "};seen.resolve();await gate.promise;yield {type:"text-delta",text:"1\n"}}})}
  const p=makePlanner(ctx,{model:{current:()=>({})}},m=>out.push(m),2000,"rule")
  const pending=p.receive({kind:"ask",mode:"window",id:1});await seen.promise;await p.receive({kind:"cut",id:2});gate.resolve();await pending
  assert.deepEqual(out,[{kind:"warm",id:1}])
})
test("read-ahead is bounded to one local hint per request including repeated partial output",()=>{
  let count=0;const add=hintStream("net",model.weights,model.threshold,()=>count++)
  for(let i=0;i<200;i++)add("press 1",1,i*16)
  assert.equal(count,1)
  const results=simulate(traces(811,90),"net",model.weights,model.threshold)
  assert.equal(results.hints,results.used+results.extra)
})

test("statistics use bounded millisecond samples, not raw command content",async()=>{
  const {measurements}=await import("../index.js"); const meter=measurements("rule")
  for(let i=1;i<=135;i++) meter.record({kind:"latency",ms:i,secret:"never-echo"})
  meter.record({kind:"verified",reused:true,ms:29});meter.record({kind:"prefetch-began"})
  assert.match(meter.describe(),/71\/129 ms/);assert.match(meter.describe(),/29\/29 ms/); assert.doesNotMatch(meter.describe(),/never-echo/)
})
