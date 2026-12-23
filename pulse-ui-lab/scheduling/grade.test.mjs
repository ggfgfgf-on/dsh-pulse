import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {plan} from "./bench.mjs"
import {grade} from "./grade.mjs"

const read=name=>readFileSync(new URL("pilot02/"+name,import.meta.url),"utf8")
const lines=name=>read(name).trim().split(/\r?\n/).map(s=>JSON.parse(s))
const pilot={plan:plan(1),traces:lines("trace.jsonl"),events:lines("app.jsonl"),meta:JSON.parse(read("manifest.json")).meta}
const pick=(data,scene,policy="fast")=>data.traces.find(t=>t.scene===scene && t.policy===policy)
const modified=fn=>{const copy=structuredClone(pilot);fn(copy);return grade(copy)}

test("missing or misleading application and capture evidence cannot pass",()=>{
  assert.throws(()=>modified(d=>d.traces.pop()),/lost trial/)
  assert.throws(()=>modified(d=>d.events[0].inputs++),/foreign trial or input/)
  assert.throws(()=>modified(d=>d.events[0].children++),/foreign trial or input/)
  assert.throws(()=>modified(d=>d.traces[0].selection[0]++),/schedule mismatch/)
  assert.throws(()=>modified(d=>d.traces[0].samples[1].due--),/queued|backlog/)
  assert.throws(()=>modified(d=>d.traces[0].samples[1].period=20),/budget/)
  const noImage=modified(d=>{pick(d,"idle").samples[0].revision="unexplained"})
  assert.equal(noImage.scenes.idle.fast.unknown,1)
  assert.equal(noImage.scenes.idle.fast.pass,0)
  const overrun=modified(d=>{
    const r=pick(d,"flow")
    const s=r.samples.at(-1), old=s.issued
    const offset=r.armed+585*d.meta.freq/1000-old
    for(const key of ["issued","start","end","compute","done","published"])s[key]+=offset
    r.closed=s.published+1
    d.events.find(e=>e.trial===r.trial && e.end).end=r.closed
  })
  assert.equal(overrun.scenes.flow.fast.failures["launch-overrun"],1)
})

test("late feedback is distinct from a wrong localization and a missed sample",()=>{
  const trial=grade(pilot)
  const flow=trial.scenes.flow.fast
  assert.ok(flow.stale>0 && flow.wrong===0 && flow.conflictMs>0)
  assert.equal(flow.noCurrent+flow.noImage,flow.miss)
  assert.equal(flow.pass,0)
  const wrong=modified(d=>{
    const sample=pick(d,"flow").samples[0]
    sample.marker=sample.found=[0,0,40,40]
  })
  assert.equal(wrong.scenes.flow.fast.wrong,1)
  assert.ok(trial.scenes.wake.panel.noImage>0)
})

test("post-stop publication, missing expiry and unobserved risk are rejected",()=>{
  assert.throws(()=>modified(d=>{
    const s=pick(d,"stop").samples.at(-1);s.marker=s.found
  }),/marker retained/)
  assert.throws(()=>modified(d=>{pick(d,"lag").expired=null}),/missing watchdog/)
  const changed=modified(d=>{
    const t=pick(d,"stop");const sample=t.samples.at(-1)
    sample.marker=sample.found;sample.reason="match"
  })
  assert.equal(changed.scenes.stop.fast.postCut,1)
  assert.equal(changed.scenes.stop.fast.pass,0)
  const early=modified(d=>pick(d,"cover").samples.splice(1))
  assert.equal(early.scenes.cover.fast.pass,0)
  assert.equal(early.scenes.cover.fast.failures["early-or-no-withdrawal"],1)
})
