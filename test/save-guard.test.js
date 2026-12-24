import test from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,readFileSync,rmSync} from "node:fs"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {SaveGuard} from "../authoring/save-guard.js"
import {HandoffLedger} from "../authoring/handoff-ledger.js"

function setup(t){
  const dir=mkdtempSync(join(tmpdir(),"pulse-guard-")),file=join(dir,"guard.sqlite")
  const guards=[]
  const open=()=>{const g=new SaveGuard(file);guards.push(g);return g}
  t.after(()=>{for(const g of guards)g.close();rmSync(dir,{recursive:true,force:true})})
  const sheet=(instance,v)=>({binding:{instance,version:"v1",context:"queue"},revision:3,rows:[
    {key:"secret-key",instance:"secret-row",value:v},{key:"other",instance:"r2",value:"unchanged"}]})
  const tables={left:sheet("before","old"),right:sheet("approved","secret-state"),target:sheet("secret-destination","old")}
  const live=structuredClone(tables),x={live,tables,open,file,owner:7,approvals:0,writes:0,receipts:0,proof:null}
  const adapter={
    read:()=>({owner:x.owner,tables:live}),
    async dispatch(intent){
      x.writes++;x.intent=intent
      if(!x.hold){live.target.rows[0].value=intent.wanted;live.target.revision++}
    },
    resolve({challenge}){x.receipts++;return x.proof?{...x.proof,challenge}:null}
  }
  x.job={scope:"workspace",operation:"secret-operation",owner:7,tables,adapter,approve(){x.approvals++;return true}}
  x.prove=()=>{x.proof={...x.intent,state:"applied",changes:1,observed:x.intent.wanted,afterRevision:4}}
  return x
}

test("a new operation cannot mistake an unreceipted same-value document for a finished one",async t=>{
  const x=setup(t),g=x.open();assert.equal((await g.run(x.job)).status,"pending");g.close()
  const again=x.open()
  for(const candidate of [x.tables,x.live]){
    const result=await again.run({...x.job,operation:"another",tables:candidate})
    assert.equal(result.reason,"document-pending");assert.equal(result.dispatched,false)
  }
  for(let n=0;n<3;n++)assert.equal((await again.recover(x.job)).status,"pending")
  x.prove();assert.equal((await again.recover(x.job)).status,"done")
  assert.equal((await again.recover({...x.job,operation:"new",tables:x.live})).reason,"no-intent")
  assert.deepEqual([x.writes,x.approvals],[1,1])
  again.close();assert.ok(!readFileSync(x.file).includes("secret-"))
})

test("fresh ids and versions cannot bypass pending work after a takeover or a persistent stop",async t=>{
  const x=setup(t),g=x.open();await g.run(x.job);g.stop(x.job);g.close()
  const h=x.open();x.owner++;x.prove()
  assert.equal((await h.recover(x.job)).reason,"owner-changed")
  const fresh=structuredClone(x.live);fresh.target.binding.version="v2";fresh.target.binding.context="new"
  assert.equal((await h.run({...x.job,operation:"new",owner:x.owner,tables:fresh})).reason,"document-pending")
  x.owner--;assert.equal((await h.recover(x.job)).reason,"reconciled-after-stop")
  assert.equal((await h.run(x.job)).status,"stopped");assert.equal(x.writes,1)
})

test("late mismatched proof or side drift cannot release the target; only an exact receipt can",async t=>{
  const x=setup(t),g=x.open();await g.run(x.job);x.prove();x.proof.operation="forged"
  assert.equal((await g.recover(x.job)).reason,"receipt-mismatch")
  x.prove();x.live.target.rows[1].value="drift"
  assert.equal((await g.recover(x.job)).reason,"readback-mismatch")
  assert.equal((await g.run({...x.job,operation:"retry"})).reason,"document-pending")
  x.live.target.rows[1].value="unchanged";assert.equal((await g.recover(x.job)).status,"done")
  assert.equal(x.approvals,1)
})

test("concurrent approvals from two coordinators do not reserve two writes",async t=>{
  const x=setup(t),a=x.open(),b=x.open();x.hold=true
  const prompt=Promise.withResolvers();let count=0
  const approve=async()=>{if(++count===2)prompt.resolve(true);return prompt.promise}
  const replies=await Promise.all([a.run({...x.job,approve}),b.run({...x.job,operation:"retry",approve})])
  assert.equal(x.writes,1);assert.equal(replies.filter(r=>r.dispatched).length,1)
  assert.equal(replies.find(r=>!r.dispatched).reason,"document-pending")
})

test("pending document does not lock unrelated destinations or an independent workspace",async t=>{
  const x=setup(t),g=x.open();x.hold=true;await g.run(x.job)
  const elsewhere=structuredClone(x.tables);elsewhere.target.binding.instance="elsewhere"
  const read=()=>({owner:7,tables:elsewhere})
  assert.equal((await g.recover({...x.job,operation:"other",tables:elsewhere,adapter:{...x.job.adapter,read}})).reason,"no-intent")
  assert.equal((await g.recover({...x.job,scope:"another"})).reason,"no-intent")
  assert.equal((await g.recover({...x.job,tables:elsewhere})).reason,"document-changed")
  assert.equal(x.approvals,1)
})

test("legacy unbound intents fail closed; pre-cancel and missing approvals never write",async t=>{
  const x=setup(t),old=new HandoffLedger(x.file);x.hold=true
  await old.run(x.job);old.close();const g=x.open()
  assert.equal((await g.run({...x.job,operation:"other"})).reason,"unknown-intent")
  assert.equal((await g.run({...x.job,signal:AbortSignal.abort()})).reason,"cancelled")
  assert.equal(x.writes,1)
})

test("recovery-only path refuses an injected approval before any intent exists",async t=>{
  const x=setup(t),g=x.open();assert.equal((await g.recover(x.job)).reason,"no-intent")
  assert.equal(x.approvals+x.writes,0);g.close();assert.equal((await g.run(x.job)).reason,"closed")
})

test("a cleared database cannot recover an operation just because the visible value matches",async t=>{
  const x=setup(t);x.live.target.rows[0].value="secret-state"
  const guarded=x.open(),result=await guarded.recover({...x.job,tables:x.live})
  assert.equal(result.status,"blocked");assert.equal(result.reason,"no-intent")
  assert.equal(x.approvals+x.writes+x.receipts,0)
})

test("a failed writer leaves the document fenced, but a verified refusal releases it",async t=>{
  const x=setup(t),g=x.open();x.hold=true
  const dispatch=x.job.adapter.dispatch
  x.job.adapter.dispatch=async intent=>{await dispatch(intent);throw Error("lost ack")}
  assert.equal((await g.run(x.job)).status,"pending")
  assert.equal((await g.run({...x.job,operation:"replace"})).reason,"document-pending")
  x.proof={...x.intent,state:"refused",changes:0,observed:x.intent.before,afterRevision:3}
  assert.equal((await g.recover(x.job)).status,"refused")
  const fresh=await g.run({...x.job,operation:"replace",approve:undefined})
  assert.equal(fresh.status,"ready");assert.equal(x.writes,1)
})
