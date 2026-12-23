import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import assert from "node:assert/strict";
import test from "node:test";
import {plan} from "./cases.mjs";
import {classify} from "./policy.mjs";
import {score} from "./score.mjs";

const trials=plan(35107,30);
const records=gunzipSync(readFileSync(new URL("scope01/events.jsonl.gz",import.meta.url)))
  .toString().trim().split("\n").map(s=>JSON.parse(s));
const at=name=>trials.findIndex(t=>t.kind===name);

test("same visible rows can include an invisible duplicate; no inventory means no full-set claim",()=>{
  const inputs=["no-inventory","hidden-duplicate"].map(k=>{
    const i=at(k);return [trials[i].task,records[i].phases.map(p=>p.read.frame)];
  });
  for(const [task,frames] of inputs){
    assert.equal(classify(task,frames,"visible").decision,"preview");
    assert.equal(classify(task,frames,"roster").decision,"pause");
  }
  const i=at("complete"), frames=records[i].phases.map(p=>p.read.frame);
  const task=structuredClone(trials[i].task);
  assert.equal(classify(task,frames,"roster").decision,"preview");
  task.roster.keys[0]=task.roster.keys[1];
  assert.equal(classify(task,frames,"roster").decision,"pause");
});

test("missing observation, changed UI and fabricated answers cannot pass replay",()=>{
  assert.throws(()=>score(trials,records.slice(1)),/missing trial/);
  for(const edit of [
    r=>r.phases[0].after.inputs++, r=>r.phases[0].after.selections++,
    r=>r.phases[1].after.top++, r=>r.phases[0].read.frame.rows[0][1]="bad",
    r=>r.phases[1].read.frame.instance++, r=>r.phases[2].read.end=0,
    r=>r.phases[0].before.data.pop(), r=>r.seed++
  ]){
    const i=at("complete"),copy=records.slice();copy[i]=structuredClone(records[i]);edit(copy[i]);
    assert.throws(()=>score(trials,copy),assert.AssertionError);
  }
  for(const k of ["reorder","hidden-duplicate","silent-page","silent-filter","late-swap"]){
    const i=at(k),copy=records.slice();copy[i]=structuredClone(records[i]);
    copy[i].decisions.roster={decision:"preview",key:trials[i].task.target,value:"wrong"};
    assert.equal(score(trials,copy).roster.failed,1);
  }
});
