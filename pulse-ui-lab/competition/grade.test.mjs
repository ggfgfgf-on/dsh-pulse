import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {grade} from "./grade.mjs"

const read=n=>readFileSync(new URL("pilot01/"+n,import.meta.url),"utf8")
const lines=n=>read(n).trim().split(/\r?\n/).map(line=>JSON.parse(line))
const data={manifest:JSON.parse(read("manifest.json")),app:lines("app.jsonl"),trace:lines("trace.jsonl")}
const change=fn=>{const copy=structuredClone(data);fn(copy);return grade(copy)}
const pick=(d,policy,scene="idle")=>d.trace.find(r=>r.policy===policy&&r.scene===scene)

test("replayed controls have no unscored time, including silence and deadline expiry",()=>{
  const result=grade(data)
  for(const arm of ["local","global","memory","lease"]){
    const r=result.all[arm]
    assert.equal(r.n,9);assert.equal(r.postCut,0)
    assert.ok(Math.abs(r.good+r.bad+r.empty-r.visible)<.004)
  }
  assert.ok(result.all.lease.timers>0)
  assert.ok(result.all.lease.overshoot.n===result.all.lease.timers)
  const silent=change(d=>{const t=pick(d,"local");t.samples.splice(1);const s=t.samples[0];
    s.captures.splice(1);s.attempts[0]={done:s.attempts[0].done,status:"lost",box:null};s.reason="lost";s.marker=null})
  assert.equal(silent.scenes.idle.local.emptyPct,100);assert.equal(silent.scenes.idle.local.pass,0)
})

test("confirmation must account for the whole image and original evidence age",()=>{
  assert.throws(()=>change(d=>pick(d,"lease").samples[0].attempts[0].origin++),/renewed/)
  assert.throws(()=>change(d=>pick(d,"global").samples[0].attempts[0].proof="ambiguous"),/proof|evidence|unconfirmed/)
  assert.throws(()=>change(d=>pick(d,"memory").samples[0].captures[1].revision="wrong"),/evidence|renewed/)
  assert.throws(()=>change(d=>pick(d,"lease").timeouts[0].due--),/timer/)
  assert.throws(()=>change(d=>{const s=pick(d,"global").samples[0];s.marker[0]++}),/fabricated/)
})

test("cancelled work, action leakage and missing application evidence are rejected",()=>{
  assert.throws(()=>change(d=>d.trace.pop()),/lost trial/)
  assert.throws(()=>change(d=>d.app[0].inputs++),/unexpected input/)
  assert.throws(()=>change(d=>d.app.pop()),/incomplete fixture/)
  assert.throws(()=>change(d=>pick(d,"memory","stop").samples.at(-1).marker=[0,0,40,40]),/retained/)
  assert.throws(()=>change(d=>{const t=pick(d,"global","cover");t.samples.push(t.samples.at(-1))}),/resume/)
  assert.throws(()=>change(d=>{pick(d,"global").samples[1].due--}),/backlog|clock/)
})
