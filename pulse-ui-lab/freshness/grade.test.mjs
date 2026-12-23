import assert from "node:assert/strict"
import test from "node:test"
import {readFileSync} from "node:fs"
import {grade} from "./grade.mjs"

const read=name=>readFileSync(new URL("pilot01/"+name,import.meta.url),"utf8")
const lines=name=>read(name).trim().split(/\r?\n/).map(s=>JSON.parse(s))
const data={manifest:JSON.parse(read("manifest.json")),app:lines("app.jsonl"),trace:lines("trace.jsonl")}
const first=(d,scene,policy)=>d.trace.find(r=>r.scene===scene && r.policy===policy)
const change=fn=>{const d=structuredClone(data);fn(d);return grade(d)}

test("rendered time is conserved; success is not inferred from showing no boxes",()=>{
  const n=grade(data)
  for(const p of ["direct","verify","refresh"]){
    const a=n.all[p]
    assert.ok(Math.abs(a.bad+a.good+a.empty-a.visible)<.003)
    assert.equal(a.unknown,0)
  }
  const missing=change(d=>{first(d,"idle","direct").samples.splice(1)})
  assert.equal(missing.scenes.idle.direct.pass,0)
  const removed=change(d=>{const s=first(d,"idle","direct").samples[0];s.attempts[0]={status:"lost",box:null,done:s.attempts[0].done};
    s.reason="lost";s.marker=null;first(d,"idle","direct").samples.splice(1)})
  assert.equal(removed.scenes.idle.direct.emptyPct,100)
  assert.equal(removed.scenes.idle.direct.goodPct,0)
  assert.equal(removed.scenes.idle.direct.pass,0)
})

test("a stale recheck, forged marker or extra attempt cannot pass",()=>{
  assert.throws(()=>change(d=>first(d,"idle","verify").samples[0].attempts[0].stable=false),/unverified/)
  assert.throws(()=>change(d=>{first(d,"idle","verify").samples[0].marker[0]++}),/invented/)
  assert.throws(()=>change(d=>{const s=first(d,"idle","refresh").samples[0];s.captures[1]=s.captures[0]}),/clock|old confirmation/)
  assert.throws(()=>change(d=>{const s=first(d,"idle","refresh").samples[0];s.captures.push(...s.captures)}),/capture budget/)
  assert.throws(()=>change(d=>first(d,"flow","refresh").samples[0].clears.push(1)),/clock/)
  const moved=change(d=>{const s=first(d,"flow","direct").samples[0];s.marker=s.attempts[0].box=[0,0,40,40]})
  assert.equal(moved.scenes.flow.direct.wrong,1)
})

test("journal corruption, stop races and action leakage fail closed",()=>{
  assert.throws(()=>change(d=>d.trace.pop()),/lost trial/)
  assert.throws(()=>change(d=>d.app[0].inputs++),/unexpected input/)
  assert.throws(()=>change(d=>d.app[0].children++),/unexpected input/)
  assert.throws(()=>change(d=>{const s=first(d,"stop","refresh").samples.at(-1);s.marker=[26,23,28,28]}),/stale marker/)
  assert.throws(()=>change(d=>{first(d,"lag","refresh").expired=null}),/missing expiry/)
  assert.throws(()=>change(d=>{const t=first(d,"cover","refresh");t.samples.push(t.samples.at(-1))}),/resumed/)
  const bad=change(d=>{first(d,"idle","verify").samples[0].captures[0].revision="wrong"})
  assert.equal(bad.scenes.idle.verify.unknown,1)
  assert.equal(bad.scenes.idle.verify.pass,0)
})
