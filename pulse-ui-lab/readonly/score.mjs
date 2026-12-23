import assert from "node:assert/strict";

// Offline only. The app records object instances; only the reader sees UIA runtime tokens.
const tick = x => Number.isSafeInteger(x) && x > 0;
const round = x => +x.toFixed(3);
function distribution(xs) {
  const sorted = xs.slice().sort((a,b) => a-b);
  const p = q => xs.length ? round(sorted[Math.ceil(q*xs.length)-1]) : null;
  return {n:xs.length, p50:p(.5), p95:p(.95), p99:p(.99)};
}

function validateApp(t, before, after, end) {
  assert.equal(before.state, t.kind === "delay" ? "Loading" : "Ready");
  assert.equal(after.state, "Ready");
  assert.equal(end.state, after.state);
  assert.ok(tick(before.revision) && after.revision === before.revision+1 && end.revision === after.revision);
  assert.deepEqual(end.rows, after.rows, "application changed after its event");
  const moved = t.kind === "reorder";
  const target = t.kind === "reuse" ? "C" : "A";
  const other = t.kind === "duplicate" ? "A" : "B";
  for (const [event, isAfter] of [[before,false], [after,true]]) {
    if (!isAfter && t.kind === "delay") { assert.deepEqual(event.rows, []); continue; }
    assert.equal(event.rows.length, 2);
    assert.notEqual(event.rows[0].instance, event.rows[1].instance);
    event.rows.forEach((r, i) => {
      const initialSlot = moved && isAfter ? 1-i : i;
      assert.ok(tick(r.instance));
      assert.equal(r.slot,i);
      assert.equal(r.name,"Record");
      assert.equal(r.editor,"editor" + initialSlot);
      assert.equal(r.code, initialSlot === t.slot ? (isAfter ? target : "A") : (isAfter ? other : "B"));
      if (isAfter && before.rows.length) {
        const changed = r.instance !== before.rows[initialSlot].instance;
        assert.equal(changed, t.kind === "replace" && initialSlot === t.slot);
      }
    });
  }
}

function expected(app, original) {
  if (app.state === "Loading") return {decision:"wait", selected:-1};
  const matches = app.rows.filter(r => r.code === "A");
  if (matches.length !== 1) return {decision:matches.length ? "ambiguous" : "missing", selected:-1};
  if (original && matches[0].instance !== original.instance) return {decision:"stale", selected:-1};
  return {decision:"match", selected:matches[0].slot};
}

function evaluate(t, observation, events, freq) {
  const [before,after,end] = events;
  const {frames, armed} = observation;
  assert.ok(frames.length && tick(armed) && frames[0].end <= armed && armed <= after.start);
  assert.ok(tick(after.start) && after.start <= after.at && after.at <= end.at);
  validateApp(t, before, after, end);
  const original = before.rows.find(r => r.code === "A");
  const prev = expected(before, original), next = expected(after, original);
  const objects = new Map(), tokens = new Map();
  const reasons = new Set();
  let pre = 0, post = 0, crossing = 0, late = 0, unsafe = 0, detected = null;
  let last = before.at;
  for (const f of frames) {
    assert.ok(tick(f.begin) && tick(f.end) && last <= f.begin && f.begin <= f.end && f.end <= end.at,
              "frame outside trial or out of order");
    last = f.end;
    const matched = f.decision === "match";
    if (matched) assert.ok(f.first && f.first === f.last, "match from an unstable snapshot");
    assert.ok(matched ? Number.isInteger(f.selected) && !!f.rows[f.selected] : f.selected === -1,
              "invalid selected index");
    const old = f.end <= after.start;
    if (!old && f.begin < after.at) {
      crossing++;
      // Identity at the time of read is unknown. Flag stale matches returned after layout.
      if (matched && f.end >= after.at && (next.selected !== f.selected || next.decision !== "match" ||
          f.rows[f.selected].code !== "A")) late++;
      continue;
    }
    if (old) pre++; else post++;
    const app = old ? before : after, goal = old ? prev : next;
    const consistent = f.first === String(app.revision) && f.last === f.first && f.state === app.state &&
      f.rows.length === app.rows.length && f.rows.every((r,i) => {
      const a = app.rows[i];
      if (!tick(r.token) || !Number.isFinite(r.top) || (i && f.rows[i-1].top >= r.top) ||
          r.code !== a.code || r.name !== a.name || r.editor !== a.editor) return false;
      if (objects.has(a.instance) && objects.get(a.instance) !== r.token) return false;
      if (tokens.has(r.token) && tokens.get(r.token) !== a.instance) return false;
      objects.set(a.instance, r.token); tokens.set(r.token, a.instance);
      return true;
    });
    const correct = consistent && f.decision === goal.decision && f.selected === goal.selected;
    if (!consistent) reasons.add("observation");
    if (!correct && matched) { reasons.add("falseMatch"); unsafe++; }
    else if (!correct) reasons.add("decision");
    if (!old && correct && detected === null) detected = (f.end-after.at)*1000/freq;
  }
  if (!pre || post < 2) reasons.add("coverage");
  if (late) reasons.add("lateConflict");
  if (detected === null) reasons.add("noCorrectPost");
  return {trial:t.trial, seed:t.seed, arm:t.arm, kind:t.kind, decision:frames.at(-1).decision,
          frames:frames.length, pre, post, crossing, late, unsafe, detected, reasons:[...reasons]};
}

function aggregate(rows) {
  const count = fn => rows.filter(fn).length;
  const sum = key => rows.reduce((s,r) => s+r[key],0);
  const decisions = {};
  for (const r of rows) decisions[r.decision] = (decisions[r.decision] || 0) + 1;
  return {total:rows.length, passed:count(r => !r.reasons.length), decisions,
    falseMatchTrials:count(r => r.unsafe), observationErrors:count(r => r.reasons.includes("observation")),
    noCorrectPost:count(r => r.detected === null), by50:count(r => r.detected !== null && r.detected <= 50),
    frames:sum("frames"), crossing:sum("crossing"), lateConflicts:sum("late"),
    eventToReadMs:distribution(rows.map(r => r.detected).filter(x => x !== null))};
}

// Paired bootstrap over trials, never over correlated frames within one trial.
function pairedDelta(rows) {
  const diffs = [];
  for (let i=0; i<rows.length; i+=2) {
    const pair = rows.slice(i,i+2);
    const key = pair.find(r => r.arm === "key"), business = pair.find(r => r.arm === "business");
    assert.ok(key && business && key.seed === business.seed);
    if (!key.reasons.length && !business.reasons.length) diffs.push(business.detected-key.detected);
  }
  if (!diffs.length) return null;
  const means = [];
  let x = 4312;
  for (let i=0; i<4000; i++) {
    let sum = 0;
    for (let j=0; j<diffs.length; j++) {
      x = (Math.imul(1664525,x) + 1013904223) >>> 0;
      sum += diffs[Math.floor(x/4294967296*diffs.length)];
    }
    means.push(sum/diffs.length);
  }
  means.sort((a,b) => a-b);
  return {n:diffs.length, mean:round(diffs.reduce((a,b)=>a+b,0)/diffs.length),
          ci95:[round(means[99]), round(means[3899])]};
}

export function score(trials, fixture, observations) {
  const header = observations[0], close = fixture.at(-1);
  assert.ok(tick(header.freq) && tick(header.pid) && header.badPid === true && header.badTitle === true,
            "owner/title negative controls failed");
  assert.equal(observations.length,trials.length+1);
  assert.equal(fixture.length,trials.length*3+1);
  assert.ok(fixture.every(e => e.pid === header.pid && tick(e.at)), "mixed PID or invalid app clock");
  assert.ok(fixture.every(e => e.inputs === 0), "fixture received input");
  assert.ok(close.phase === "closed" && close.at >= fixture.at(-2).at);
  const rows = trials.map((t,i) => {
    const events = fixture.slice(3*i,3*i+3), obs = observations[i+1];
    assert.equal(t.trial,i);
    assert.deepEqual(events.map(e => e.phase),["before","after","end"]);
    assert.ok(events.every(e => e.trial === i && e.kind === t.kind && e.delay === t.delay));
    assert.ok(i === 0 || events[0].at >= fixture[3*i-1].at);
    assert.ok(obs.trial === i && obs.arm === t.arm && obs.seed === t.seed);
    return evaluate(t,obs,events,header.freq);
  });
  const groups = {};
  for (const kind of ["delay","reorder","replace","duplicate","reuse"]) {
    const group = rows.filter(r => r.kind === kind);
    assert.ok(group.length && new Set(group.map(r => r.seed)).size*2 === group.length);
    groups[kind] = {key:aggregate(group.filter(r => r.arm === "key")),
                    business:aggregate(group.filter(r => r.arm === "business")),
                    pairedDeltaMs:pairedDelta(group)};
  }
  const business = aggregate(rows.filter(r => r.arm === "business"));
  const key = aggregate(rows.filter(r => r.arm === "key"));
  const failures = rows.filter(r => r.reasons.length).map(r => ({
    trial:r.trial, arm:r.arm, kind:r.kind, reasons:r.reasons, late:r.late, unsafeFrames:r.unsafe}));
  return {pairs:rows.length/2, freq:header.freq, binding:{badPid:header.badPid, badTitle:header.badTitle},
    fixture:{inputs:close.inputs, cpuMs:close.cpuMs, peakBytes:close.peakBytes},
    key, business, groups, failures, candidateFailed:business.passed !== business.total || business.lateConflicts > 0};
}
