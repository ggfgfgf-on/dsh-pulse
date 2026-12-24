import {test} from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,readFileSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {setTimeout as sleep} from "node:timers/promises"
import {HandoffLedger} from "../authoring/handoff-ledger.js"
import {FixtureApp,fixture} from "../experiments/handoff/service.mjs"

function rig(t,options={}){
  const temp=mkdtempSync(join(tmpdir(),"pulse-ledger-")),file=join(temp,"host.sqlite")
  const app=new FixtureApp(join(temp,"service.sqlite")),state={app,file,now:1000,confirms:0,calls:0}
  const connections=[]
  state.open=()=>{
    const db=new HandoffLedger(file,{now:()=>state.now,...options})
    connections.push(db);return db
  }
  state.ledger=state.open()
  state.adapter={read:()=>app.read(),resolve:q=>app.resolve(q),dispatch:i=>{state.calls++;app.dispatch(i)}}
  state.run=(overrides={},ledger=state.ledger)=>ledger.run({...fixture(),adapter:state.adapter,approve:()=>{state.confirms++;return true},...overrides})
  t.after(()=>{for(const c of connections)c.close();app.close();rmSync(temp,{force:true,recursive:true})})
  return state
}

test("per-step approval, full committed prefix, version increments and no duplicate after restart",async t=>{
  const x=rig(t)
  assert.equal((await x.run({approve:undefined})).status,"ready")
  assert.equal((await x.run({approve:()=>1})).status,"stopped")
  assert.equal(x.calls,0)
  const first=await x.run({approve:intent=>{intent.wanted="private-injection";return true}})
  assert.deepEqual(first,{status:"advanced",reason:"verified",completed:1,total:2,dispatched:true})
  x.ledger.close();x.ledger=x.open()
  assert.equal((await x.run({approve:undefined})).status,"ready")
  assert.equal((await x.run()).status,"done")
  assert.equal((await x.run()).dispatched,false)
  assert.equal(x.app.read().tables.target.revision,12);assert.equal(x.calls,2);assert.equal(x.confirms,1)
  const disk=readFileSync(x.file)
  for(const secret of ["fixture-workspace","fixture-handoff","left-book","record-","ready-b","old-d","preserve"])
    assert.equal(disk.includes(secret),false)
})

test("no-op and oversize plans never prompt or dispatch; owner and revision bounds must be safe",async t=>{
  const x=rig(t),{tables}=fixture()
  tables.target.rows=structuredClone(tables.right.rows)
  x.adapter.read=()=>({owner:5,tables})
  assert.deepEqual(await x.run({tables}),{status:"done",reason:"no-differences",completed:0,total:0,dispatched:false})
  const large=fixture().tables
  for(const [name,view]of Object.entries(large))view.rows=Array.from({length:33},(_,index)=>({key:`k${index}`,instance:`r${index}`,value:name}))
  assert.equal((await x.run({tables:large})).reason,"plan-limit")
  const overflow=fixture().tables;overflow.target.revision=Number.MAX_SAFE_INTEGER
  assert.equal((await x.run({tables:overflow})).reason,"plan-limit")
  assert.equal((await x.run({owner:-1})).status,"blocked");assert.equal(x.confirms+x.calls,0)
})

test("an intervening stop before a prompt aborts the whole branch, including on reopen",async t=>{
  const x=rig(t),peer=x.open()
  const read=x.adapter.read
  x.adapter.read=()=>{peer.stop(fixture());return read()}
  assert.equal((await x.run()).status,"stopped");assert.equal(x.confirms+x.calls,0)
  x.ledger.close();x.ledger=x.open()
  assert.equal((await x.run()).status,"stopped");assert.equal(x.confirms+x.calls,0)
})

test("post-write second read observes target changes; no action after shutdown",async t=>{
  const x=rig(t);let n=0
  x.adapter.read=()=>{
    const sample=x.app.read()
    if(x.calls&&++n===2)sample.tables.target.rows.find(r=>r.key==="B").value="changed"
    return sample
  }
  const result=await x.run();assert.equal(result.status,"pending");assert.equal(result.reason,"readback-mismatch")
  assert.equal((await x.run()).status,"advanced");assert.equal(x.calls,1)
  const y=rig(t);const wait=Promise.withResolvers(),started=Promise.withResolvers()
  const reply=y.run({approve:()=>{started.resolve();return wait.promise}})
  await started.promise;y.ledger.close();wait.resolve(true)
  assert.equal((await reply).status,"stopped");assert.equal(y.calls,0)
})

test("after an explicit refusal, the second attempt needs one new decision before proceeding",async t=>{
  const x=rig(t);let refused=false
  x.adapter.dispatch=i=>{x.app.enqueue(i);x.app.settle(i.step,i.attempt,!refused);refused=true}
  assert.equal((await x.run()).status,"refused");x.now+=250
  assert.equal((await x.run()).status,"advanced");assert.equal((await x.run()).status,"done")
  assert.equal(x.confirms,3);assert.deepEqual(x.app.counts(),{attempts:3,writes:2,queued:0,refused:1})
})

test("the journal cannot be opened as a disposable SQLite database",()=>{
  for(const name of ["",":memory:","file::memory:?cache=shared","file:host?mode=memory"])
    assert.throws(()=>new HandoffLedger(name),/persistent/)
})

test("a pending or lost reply only permits an independent query, even with a new confirmation",async t=>{
  const x=rig(t);let calls=0
  x.adapter.dispatch=i=>{calls++;x.app.enqueue(i);throw Error("private")}
  const first=await x.run();assert.equal(first.status,"pending");assert.equal(first.dispatched,true)
  for(let i=0;i<3;i++){
    const retry=await x.run();assert.equal(retry.reason,"missing-receipt");assert.equal(retry.dispatched,false)
  }
  assert.equal(x.app.settle(1),true);assert.equal(x.app.settle(1),false)
  const done=await x.run();assert.equal(done.status,"advanced");assert.equal(done.dispatched,false)
  assert.equal(calls,1);assert.equal(x.confirms,1)
})

test("a late receipt cannot certify a changed, unselected, or skipped field",async t=>{
  for(const alter of [r=>r.left.revision++,r=>r.right.rows.reverse()&&r.right.rows.pop(),
    r=>r.target.rows.find(v=>v.key==="A").value="different",r=>r.target.rows.find(v=>v.key==="C").value="different",
    r=>r.target.rows[0].instance="replaced",r=>r.target.revision++,r=>r.target.binding.version="new"]){
    const x=rig(t)
    x.adapter.read=()=>{const result=x.app.read();if(x.calls)alter(result.tables);return result}
    const reply=await x.run();assert.equal(reply.status,"pending");assert.equal(reply.completed,0)
    assert.equal((await x.run()).dispatched,false);assert.equal(x.calls,1)
  }
})

test("wrong proof, stale challenge, owner, receipt identity, count and value never settle an intent",async t=>{
  for(const edit of [{step:2},{owner:9},{scope:"elsewhere"},{attempt:2},{operation:"another"},
    {key:"C"},{instance:"record-3"},{changes:0},{afterRevision:17},{observed:"private"},
    {challenge:"stale"},{binding:{}},{extra:"private"},{state:"refused"}]){
    const x=rig(t);x.adapter.resolve=q=>({...x.app.resolve(q),...edit})
    const res=await x.run();assert.equal(res.reason,"receipt-mismatch");assert.equal(res.status,"pending")
    assert.ok(!JSON.stringify(res).includes("private"));assert.equal((await x.run()).dispatched,false)
    x.adapter.resolve=q=>x.app.resolve(q);assert.equal((await x.run()).status,"advanced");assert.equal(x.calls,1)
  }
})

test("a confirmed prefix is queried anew; a replay cannot skip its lost proof",async t=>{
  const x=rig(t);await x.run();x.adapter.resolve=()=>null
  const res=await x.run();assert.equal(res.reason,"history-mismatch");assert.equal(x.calls,1)
  const {tables}=fixture();tables.left.rows[0].value="private"
  assert.equal((await x.run({tables})).reason,"plan-changed")
  assert.equal((await x.run({owner:99})).reason,"plan-changed");assert.equal(x.calls,1)
})

test("a late edit during confirmation and stale branch of parallel approvals cannot dispatch",async t=>{
  const x=rig(t),entered=Promise.withResolvers(),wait=Promise.withResolvers()
  const first=x.run({approve:()=>{entered.resolve();return wait.promise}})
  await entered.promise;const second=await x.run({},x.open());wait.resolve(true)
  assert.equal(second.status,"advanced");assert.equal((await first).status,"blocked");assert.equal(x.calls,1)
  const y=rig(t);await y.run({approve:()=>{y.app.takeover();return true}});assert.equal(y.calls,0)
})

test("two coordinators checking the same unchanged snapshot cannot both reserve",async t=>{
  const x=rig(t);const entered=Promise.withResolvers(),wait=Promise.withResolvers()
  const one=x.run({approve:()=>{entered.resolve();return wait.promise}})
  await entered.promise;x.adapter.dispatch=intent=>x.app.enqueue(intent)
  assert.equal((await x.run({},x.open())).status,"pending");wait.resolve(true)
  const stale=await one;assert.equal(stale.reason,"concurrent-change");assert.equal(stale.dispatched,false)
  assert.equal(x.app.counts().attempts,1)
})

test("durable stop allows reconciliation only; owner change fences a delayed write",async t=>{
  for(const takeover of [false,true]){
    const x=rig(t);x.adapter.dispatch=i=>x.app.enqueue(i)
    assert.equal((await x.run()).status,"pending")
    x.ledger.stop(fixture());x.ledger.close();x.ledger=x.open()
    if(takeover)x.app.takeover()
    assert.equal(x.app.settle(1),!takeover)
    const reply=await x.run();assert.equal(reply.status,takeover?"pending":"stopped")
    assert.equal(reply.completed,takeover?0:1);assert.equal(reply.dispatched,false)
    assert.equal((await x.run()).dispatched,false);assert.equal(x.app.counts().attempts,1)
  }
})

test("only explicit refusal with backoff and fresh approval permits attempt two",async t=>{
  const x=rig(t);x.adapter.dispatch=i=>{x.app.enqueue(i);x.app.settle(i.step,i.attempt,true)}
  assert.equal((await x.run()).status,"refused")
  x.ledger.close();x.ledger=x.open();x.now+=249
  assert.equal((await x.run()).reason,"backoff");x.now++
  assert.equal((await x.run({approve:undefined})).status,"ready")
  assert.equal((await x.run()).status,"refused");x.now+=300
  assert.equal((await x.run()).reason,"attempt-budget");assert.equal(x.confirms,2)
  assert.deepEqual(x.app.counts(),{attempts:2,writes:0,queued:0,refused:2})
})

test("elapsed budget survives restart; backwards clocks or approval expiry halt",async t=>{
  const x=rig(t);await x.run();x.ledger.close();x.ledger=x.open()
  x.now--;assert.equal((await x.run()).reason,"clock-stale");x.now++
  const res=await x.run({approve:()=>{x.now+=120000;return true}})
  assert.equal(res.reason,"elapsed-budget");assert.equal(x.app.counts().writes,1)
})

test("pre-abort, in-flight cancellation, adapter errors and timeouts are private",async t=>{
  const x=rig(t);const controller=new AbortController()
  assert.equal((await x.run({signal:AbortSignal.abort(Error("private"))})).status,"stopped")
  x.adapter.dispatch=i=>{x.app.dispatch(i);controller.abort(Error("private"))}
  const reply=await x.run({signal:controller.signal});assert.equal(reply.status,"pending");assert.equal(reply.reason,"cancelled")
  assert.equal((await x.run()).status,"advanced");assert.equal(x.app.counts().writes,1)
  const y=rig(t,{timeoutMs:20});y.adapter.dispatch=()=>sleep(45)
  assert.equal((await y.run()).reason,"deadline");assert.equal((await y.run()).dispatched,false)
  y.adapter.read=()=>{throw Error("private")}
  assert.equal((await y.run()).reason,"unavailable")
})

test("a missing independent reader, journal, or dispatcher cannot authorize a write",async t=>{
  for(const missing of ["read","resolve","dispatch"]){
    const x=rig(t);delete x.adapter[missing]
    const res=await x.run();assert.equal(res.status,"blocked");assert.equal(res.reason,"adapter-unavailable")
    assert.equal(x.confirms,0);assert.equal(x.calls,0)
  }
  const y=rig(t);y.adapter.dispatch=i=>y.app.enqueue(i);await y.run()
  y.app.settle(1);delete y.adapter.dispatch
  assert.equal((await y.run({approve:undefined})).status,"advanced")
})
