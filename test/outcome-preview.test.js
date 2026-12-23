import {test} from "node:test"
import assert from "node:assert/strict"
import {inspectOutcome} from "../authoring/outcome-preview.js"
import {mountRules} from "../authoring/rules.js"
const example=()=>({"action":"outcomeProbe","sample":{"context":{"workspace":"demo","session":"s2","subject":"rowA","frame":"v2","revision":1},"kind":"set","before":"old","wanted":"ready","application":"ready","file":"ready","binding":"same","others":"same","dispatch":"uncertain","signal":"run"}})
const run=(input,reason)=>{const v=inspectOutcome(input);assert.equal(v.reason,reason);assert.ok(v.simulation&&!v.actionable&&!v.canResend);assert.equal(v.attribution,"unproven");return v}
const change=(fields,reason)=>{const q=example();Object.assign(q.sample,fields);return run(q,reason)}
const accept=()=>{const q=example();q.sample.decision={...q.sample.context,choice:"adopt",observed:q.sample.file};return q}

test("an identical value cannot establish who wrote it",()=>{
  assert.ok(run(example(),"ambiguous").canAdopt);assert.equal(change({dispatch:"returned"},"returned").result,"satisfied")
  assert.equal(change({application:"old",file:"old"},"unchanged").result,"unknown");change({application:"other",file:"other"},"drift")
})

test("unknown sources, mixed evidence and duplicate keys do not advance",()=>{
  for(const binding of ["duplicate","changed"])change({binding},"binding")
  for(const field of ["application","file"])change({[field]:null},"missing")
  change({application:"old"},"disagreement");change({others:"changed"},"other_fields");change({binding:"unknown"},"missing")
})

test("adoption needs a matching subject, observation and decision session",()=>{
  assert.equal(run(accept(),"adopted").result,"adopted")
  for(const k of [...Object.keys(example().sample.context),"observed"]){const q=accept();q.sample.decision[k]=k==="revision"?2:"different";assert.equal(run(q,"expired").result,"review")}
  const q=accept();q.sample.decision.choice="stop";run(q,"declined")
})

test("an uncertain increment never becomes a confirmed event",()=>{
  const q=accept();q.sample.kind="increment";assert.equal(run(q,"irreversible").canAdopt,false)
  q.sample.before=q.sample.wanted;q.sample.dispatch="returned";run(q,"irreversible")
})

test("stop, retargeting and a stale read invalidate the proposed continuation",()=>{
  for(const [signal,reason]of [["stop","stopped"],["change","changed_goal"]]){const q=accept();q.sample.signal=signal;assert.equal(run(q,reason).result,"stopped")}
  const q=accept();q.sample.file="old";run(q,"disagreement")
})

test("not dispatched and previously satisfied are separate cases",()=>{
  assert.equal(change({dispatch:"none",application:"old",file:"old"},"fresh_required").result,"confirm")
  change({dispatch:"none",before:"ready"},"preexisting");change({dispatch:"none"},"arrived")
})

test("synthetic probe never opens the workspace or a rule store",async()=>{
  const cleanup=[];let tool;const scope={tools:{register(v){tool=v;return ()=>{}}},storageDomain:{open(){throw Error("no storage")}},workspaceFiles:{scopeOf(){throw Error("no files")}},effect(fn){cleanup.push(fn())}}
  mountRules({inject:(_,fn)=>fn(scope)})
  const call=q=>tool.execute(q,{agent:{id:"demo"},signal:AbortSignal.timeout(2500)})
  try{assert.equal((await call(example())).result,"review");await assert.rejects(call({...example(),live:true}))
    const v=accept();v.sample.decision.grant=true;await assert.rejects(call(v));const other=example();other.sample.file="c:/temp";await assert.rejects(call(other))
  }finally{for(const f of cleanup.reverse())if(f)await f()}
})

test("a normal return and the expected counter value are not proof of an increment",()=>{
  const q=change({kind:"increment",before:"10",wanted:"11",application:"11",file:"11",dispatch:"returned"},"irreversible")
  assert.equal(q.result,"review");assert.equal(q.value,"target");assert.equal(q.canAdopt,false)
})

test("an explicit refusal remains visible even with disagreeing readbacks",()=>{
  const q=accept();q.sample.decision.choice="stop";q.sample.file="old";const r=run(q,"disagreement")
  assert.equal(r.decision,"stop");assert.equal(r.canAdopt,false);assert.match(r.notice,/演练.*拒绝.*不一致/)
})

test("an externally satisfied goal is not reported as a third value",()=>{
  const r=change({dispatch:"none"},"arrived");assert.equal(r.value,"target");assert.equal(r.result,"review");assert.match(r.notice,/尚未派发.*目标值/)
})
