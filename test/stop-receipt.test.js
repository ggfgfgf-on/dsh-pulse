import test from "node:test"
import assert from "node:assert/strict"
import {tmpdir} from "node:os"
import {mkdtempSync,rmSync,readFileSync} from "node:fs"
import {join} from "node:path"
import {fixture} from "../experiments/handoff/service.mjs"
import {openService} from "../experiments/field/office-service.mjs"
import {SaveGuard} from "../authoring/business.js"

function create(t){
  const dir=mkdtempSync(join(tmpdir(),"pulse-cancel-"))
  const databases=[],guards=[]
  const open=(name="orders")=>{const a=openService(join(dir,name+".sqlite"));databases.push(a.db);return a}
  const controller=()=>{const g=new SaveGuard(join(dir,"controller.sqlite"),{timeoutMs:1000});guards.push(g);return g}
  t.after(()=>{for(const g of guards)g.close();for(const db of databases)if(db.isOpen)db.close();rmSync(dir,{recursive:true,force:true,maxRetries:4})})
  const job=fixture(),app=open(),guard=controller(),adapter=app.business.adapter(job,{queueOnly:true})
  const ticket=(step=1)=>app.business.receipt({...job,step,attempt:1})?.ticket
  let approvals=0
  const request={...job,adapter,approve:()=>{approvals++;return true}}
  return {job,app,open,guard,controller,ticket,request,adapter,dir,get approvals(){return approvals}}
}

test("stop confirmation distinguishes durable application refusal from local cancellation",async t=>{
  const x=create(t);assert.equal((await x.guard.run(x.request)).status,"pending")
  const refused=await x.guard.requestStop(x.request)
  assert.deepEqual(refused,{status:"stopped",reason:"no-application",completed:0,total:2,fenced:true,local:true,dispatched:false})
  assert.equal(x.app.business.settle(x.ticket()),"refused");assert.equal(x.app.count(),0)
  const again=await x.guard.inspectStop(x.request);assert.deepEqual(again,refused)
  assert.deepEqual(await x.guard.retryStop(x.request),refused);assert.equal(x.approvals,1)
  assert.equal((await x.guard.run(x.request)).status,"stopped")
  const saved=readFileSync(join(x.dir,"controller.sqlite")).toString("latin1")
  for(const word of [x.job.scope,x.job.operation,"ready-b","empty-b"])assert.ok(!saved.includes(word))
})
test("missing stop request and read-only inspections never cancel active work",async t=>{
  const x=create(t);await x.guard.run(x.request)
  for(const action of ["inspectStop","retryStop"])assert.equal((await x.guard[action](x.request)).reason,"no-stop-request")
  assert.equal(x.app.business.settle(x.ticket()),"applied");assert.equal(x.app.count(),1)
})
test("the application may settle before a lost stop arrives; report partial success and never send the next step",async t=>{
  const x=create(t);await x.guard.run(x.request)
  const disconnect={...x.request,adapter:{...x.adapter,requestStop(){throw Error("private-fields")}}}
  const r=await x.guard.requestStop(disconnect);assert.equal(r.local,true);assert.equal(r.fenced,false);assert.equal(r.reason,"stop-unavailable")
  assert.ok(!JSON.stringify(r).includes("private-fields"));x.guard.close()
  assert.equal(x.app.business.settle(x.ticket()),"applied")
  const fresh=x.controller();assert.equal((await fresh.inspectStop(x.request)).reason,"stop-unconfirmed")
  const result=await fresh.retryStop(x.request);assert.equal(result.status,"stopped");assert.equal(result.fenced,true)
  assert.equal(result.completed,1);assert.equal(result.reason,"already-applied");assert.equal(x.app.count(),1)
  assert.equal((await fresh.run(x.request)).status,"stopped");assert.equal(x.ticket(2),undefined);assert.equal(x.approvals,1)
})
test("a lost acknowledgment is recovered with a read only; both the application id and operation must match",async t=>{
  const x=create(t);await x.guard.run(x.request)
  const r=await x.guard.requestStop({...x.request,adapter:{...x.adapter,requestStop(q){x.adapter.requestStop(q);throw Error("disconnected")}}})
  assert.equal(r.status,"pending");assert.equal(x.app.business.settle(x.ticket()),"refused");x.guard.close();x.app.db.close()
  const fresh=x.controller(),second=x.open(),wrong=x.open("reset")
  const swapped=await fresh.retryStop({...x.request,adapter:wrong.business.adapter(x.job)})
  assert.equal(swapped.reason,"journal-changed");assert.equal(swapped.fenced,false)
  assert.equal(wrong.db.prepare("SELECT count(*) n FROM pulse_cancelled").get().n,0)
  const rec=await fresh.inspectStop({...x.request,adapter:{...second.business.adapter(x.job),requestStop(){throw Error("no cancellation on read")}}})
  assert.equal(rec.status,"stopped");assert.equal(rec.completed,0);assert.equal(rec.fenced,true);assert.equal(second.count(),0)
})
test("replayed acknowledgment, conflicting readback and missing evidence never release the document",async t=>{
  const x=create(t);await x.guard.run(x.request);x.guard.stop(x.job)
  const challenge=x.adapter.requestStop({...x.job,journal:x.adapter.journal,signature:x.adapter.signature,challenge:"0".repeat(36)})
  const inspect=patch=>x.guard.inspectStop({...x.request,adapter:{...x.adapter,...patch}})
  assert.equal((await inspect({inspectStop:()=>challenge})).reason,"stop-receipt-mismatch")
  assert.equal((await inspect({resolve:()=>null})).reason,"missing-receipt")
  const mixed=await inspect({read(){const r=x.app.read();r.tables.target.rows[0].value="wrong";return r}})
  assert.equal(mixed.reason,"readback-mismatch");assert.equal(mixed.fenced,true)
  const other={...x.job,operation:"new-id"};assert.equal((await x.guard.run({...other,adapter:x.app.business.adapter(other)})).reason,"document-pending")
  assert.equal((await inspect({})).status,"stopped");assert.equal(x.app.count(),0)
})
test("a stop during review fences the local reservation and cannot leave a late dispatch",async t=>{
  const x=create(t),hit=Promise.withResolvers(),release=Promise.withResolvers()
  const current=x.guard.run({...x.request,approve(){hit.resolve();return release.promise}});await hit.promise
  const reply=await x.controller().requestStop(x.request);release.resolve(true)
  assert.equal(reply.reason,"no-reservation");assert.equal(reply.fenced,false);assert.equal((await current).dispatched,false)
  assert.equal(x.app.count(),0);assert.equal(x.ticket(),undefined)
})
test("terminal cancellation cannot be rebound by a changed plan; abort cannot be reported as application confirmation",async t=>{
  const x=create(t);await x.guard.run(x.request)
  const stale=structuredClone(x.job);stale.tables.right.rows[0].value="different"
  assert.equal((await x.guard.requestStop({...stale,adapter:x.adapter})).reason,"plan-changed")
  const r=await x.guard.requestStop({...x.request,signal:AbortSignal.abort()});assert.equal(r.fenced,false);assert.equal(r.local,true)
  assert.equal((await x.guard.inspectStop(x.request)).reason,"stop-unconfirmed")
  const clean=await x.guard.retryStop(x.request);assert.equal(clean.status,"stopped");assert.equal(clean.completed,0)
})

test("application fence alone never releases a lost reservation if the write may not have reached the app",async t=>{
  const x=create(t);const before=await x.guard.run({...x.request,adapter:{...x.adapter,dispatch(){throw Error("lost request")}}})
  assert.equal(before.status,"pending");assert.equal(before.dispatched,true);assert.equal(x.ticket(),undefined)
  const result=await x.guard.requestStop(x.request)
  assert.equal(result.local,true);assert.equal(result.fenced,true);assert.equal(result.status,"pending");assert.equal(result.reason,"missing-receipt")
  const other={...x.job,operation:"blocked"};assert.equal((await x.guard.run({...other,adapter:x.app.business.adapter(other)})).reason,"document-pending")
  assert.equal(x.app.count(),0);assert.equal(x.approvals,1)
})

test("disconnect while awaiting the stop reply cannot hold the controller open or confirm a write",async t=>{
  const x=create(t);await x.guard.run(x.request);const entered=Promise.withResolvers(),late=Promise.withResolvers()
  const ctl=new AbortController();const wait=x.guard.requestStop({...x.request,signal:ctl.signal,adapter:{...x.adapter,requestStop(q){entered.resolve(q);return late.promise}}})
  const q=await entered.promise;ctl.abort();const result=await wait
  assert.equal(result.status,"pending");assert.equal(result.local,true);assert.equal(result.fenced,false)
  const ack=await x.guard.retryStop(x.request);assert.equal(ack.fenced,true);assert.equal(ack.completed,0)
  late.resolve({...q,state:"fenced"});assert.deepEqual(await x.guard.inspectStop(x.request),ack);assert.equal(x.app.count(),0)
})
