import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {score} from "./score.mjs";

// Run after bench.mjs verify. Mutate only in-memory copies of a complete trial set.
const [folder] = process.argv.slice(2);
assert.ok(folder, "node test-score.mjs <run-directory>");
const load = file => readFileSync(join(folder,file), "utf8").trim().split(/\r?\n/).map(s => JSON.parse(s));
const app = load("fixture.jsonl"), obs = load("observations.jsonl");
const trials = obs.slice(1).map(({trial,seed,arm},i) => {
  const {kind,delay} = app[3*i];
  return {trial,seed,arm,kind,delay,slot:seed & 1};
});
const original = score(trials,app,obs);
assert.deepEqual(original, JSON.parse(readFileSync(join(folder,"summary.json"),"utf8")));
const mutations = [];
function invalid(name, edit, reason) {
  const events = structuredClone(app), frames = structuredClone(obs);
  edit(events,frames);
  assert.throws(() => score(trials,events,frames), reason);
  mutations.push(name);
}
invalid("foreign PID", a => a[1].pid++, /mixed PID/);
invalid("unexpected input", a => a.at(-1).inputs++, /received input/);
invalid("wrong title accepted", (_,o) => o[0].badTitle=false, /negative controls/);
invalid("lost event", a => a.splice(1,1), assert.AssertionError);
invalid("changed final state", a => a[2].rows[0].instance++, /changed after its event/);
invalid("shuffled sample", (_,o) => o[1].frames.reverse(), assert.AssertionError);
invalid("wrong pair seed", (_,o) => o[1].seed++, assert.AssertionError);

function mustFail(kind, name, edit, expectedReason) {
  const i = trials.findIndex(t => t.kind === kind && t.arm === "business" &&
    !original.failures.some(row => row.trial === t.trial));
  assert.ok(i >= 0, "need a positive sample to perturb");
  const o = structuredClone(obs), f = o[i+1].frames;
  edit(f,app[3*i+1],trials[i]);
  const result = score(trials,app,o);
  assert.ok(result.candidateFailed);
  assert.ok(result.failures.find(r => r.trial === i)?.reasons.includes(expectedReason), name);
  assert.equal(result.business.total, original.business.total);
  mutations.push(name);
}
mustFail("reorder", "stale list index", f => f.at(-1).selected=f[0].selected, "falseMatch");
mustFail("replace", "stale runtime alias", (f,e,t) => {
  f.at(-1).rows[t.slot].token=f[0].rows[t.slot].token;
}, "observation");
for (const kind of ["duplicate","reuse"]) {
  mustFail(kind, kind + " false match", (f,e,t) => {
    Object.assign(f.at(-1), {decision:"match", selected:t.slot});
  }, "falseMatch");
}
mustFail("delay", "missing post-event coverage", (f,e) => {
  f.splice(f.findIndex(r => r.begin >= e.at));
}, "coverage");
mustFail("replace", "stale answer straddles layout", (f,e) => {
  const old = structuredClone(f[0]);
  old.begin = e.start-1; old.end = e.at+1;
  f.splice(1, f.length-1, old, ...f.slice(1).filter(r => r.begin > old.end));
}, "lateConflict");
console.log(JSON.stringify({rejected:mutations.length, mutations}));
