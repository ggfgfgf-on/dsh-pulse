import {reviewReceipt} from "./receipt.mjs"
import {readFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {mkdtemp,rm} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {open} from "../authoring/host.mjs"

const sample=JSON.parse(await readFile("receipt.json"))
assert.equal(sample.source,reviewReceipt.toString())
const dir=await mkdtemp(join(tmpdir(),"pulse-generic-"));let host
try{
  host=await open(dir,"demo:recheck")
  const empty=await host.call({action:"list"});assert.equal(empty.total,0)
  const normal=await host.call(sample);assert.equal(normal.value.reported,"applied")
  assert.equal(normal.verified,false);assert.deepEqual(normal.trace.map(s=>s.atMs),[0,50,70])
  const request=(change,settings={})=>{
    const copy=structuredClone(sample);Object.assign(copy.stream,settings)
    change(copy.stream.frames);return host.call(copy)
  }
  for(const [reason,edit] of [
    ["identity",f=>f.at(-1).observation.receipt.request="wrong"],
    ["identity",f=>f.at(-1).observation.target="different"],
    ["conflict",f=>f.at(-1).observation.receipt.result="refused"],
    ["stale",f=>f.at(-1).observation.sequence=1],
    ["unknown",f=>f.at(-1).observation.receipt=null],
    ["unavailable",f=>f.at(-1).observation.readback="unreliable"]
  ]){
    const res=await request(edit);assert.deepEqual([res.status,res.reason,res.value],["handoff",reason,null])
  }
  const final=await request(f=>{f[0].observation.receipt={...f.at(-1).observation.receipt,result:"refused"}})
  assert.equal(final.value.reported,"refused");assert.equal(final.checks,1)
  assert.equal((await host.call({action:"list"})).total,0)
  console.log("Receipt demo passed: binding, no response, refusal, conflict, stale and missing evidence")
}finally{if(host)await host.close();await rm(dir,{recursive:true,force:true,maxRetries:4})}
