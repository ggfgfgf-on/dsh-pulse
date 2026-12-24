import test from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,rmSync} from "node:fs"
import {spawnSync} from "node:child_process"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {openService} from "../experiments/field/office-service.mjs"
import {fixture} from "../experiments/handoff/service.mjs"
import {SaveGuard} from "../authoring/business.js"

const worker=fileURLToPath(new URL("../experiments/field/transaction.mjs",import.meta.url))
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),"pulse-transaction-"));t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  return (op,id="operation",now=1000)=>{
    const r=spawnSync(process.execPath,["--no-warnings",worker,dir,op,id,String(now)],{timeout:10000,encoding:"utf8",windowsHide:true})
    if(op==="exit"){assert.equal(r.status,81,r.stderr);return}
    assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)
  }
}

test("process exit between business write and native journal rolls both back; settlement is idempotent",t=>{
  const run=setup(t);assert.equal(run("queue").state,"queued");run("exit")
  const before=run("recover");assert.equal(before.writes,0);assert.equal(before.approvals,0);assert.equal(before.result.reason,"missing-receipt")
  assert.equal(run("settle").writes,1);assert.equal(run("settle").writes,1)
  const resolved=run("recover");assert.equal(resolved.result.status,"advanced");assert.equal(resolved.approvals,0)
  const after=run("continue");assert.equal(after.writes,2);assert.equal(after.approvals,1);assert.equal(after.result.status,"done")
  assert.equal(run("recover").writes,2)
})
test("durable stop and owner transfer fence waiting application jobs",t=>{
  for(const cut of ["stop","takeover"]){
    const run=setup(t);assert.equal(run("queue").state,"queued");run(cut)
    assert.equal(run("settle").result,"refused");assert.equal(run("recover").writes,0)
  }
})
test("expired requests cannot be resuscitated by an application reboot",t=>{
  const run=setup(t);run("queue");assert.equal(run("settle","operation",16000).state,"refused");assert.equal(run("recover","operation",16001).writes,0)
})
test("workspace budget and high-water mark survive host changes, new task ids and wall-clock rollback",t=>{
  const run=setup(t);assert.equal(run("refuse","one",1000).state,"refused")
  const back=run("refuse","two",998);assert.equal(back.approvals,0);assert.equal(back.result.reason,"clock-stale")
  assert.equal(run("refuse","two",1140).result.reason,"backoff")
  assert.equal(run("refuse","two",1350).state,"refused")
  const exhausted=run("continue","three",1750);assert.equal(exhausted.result.reason,"workspace-budget");assert.equal(exhausted.approvals,0);assert.equal(exhausted.writes,0)
  assert.equal(run("continue","three",121351).writes,1)
})
test("an exception or a lying business callback cannot produce a receipt or partial write",t=>{
  for(const mode of ["lost","mismatch"]){
    const run=setup(t),r=run(mode);assert.equal(r.result.status,"pending");assert.equal(r.writes,0);assert.equal(run("recover").state,"queued")
  }
})
test("a cancellation after commit cannot rewrite the receipt; no approvals follow a stop",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"pulse-business-"));const app=openService(join(dir,"native.db")),guard=new SaveGuard(join(dir,"ledger.db"))
  t.after(()=>{guard.close();app.db.close();rmSync(dir,{recursive:true,force:true,maxRetries:4})})
  const job=fixture(),adapter=app.business.adapter(job);let count=0
  const req={...job,adapter,approve:()=>{count++;return true}}
  assert.equal((await guard.run(req)).status,"advanced");const q={...job,step:1,attempt:1}
  const {ticket}=app.business.receipt(q);assert.match(ticket,/^[0-9a-f-]{36}$/)
  const saved=app.db.prepare("SELECT intent,snapshot FROM pulse_journal WHERE ticket=?").get(ticket)
  assert.equal(saved.intent,null);assert.equal(saved.snapshot.length,64)
  guard.stop(job);assert.equal(app.business.cancel(job),0);assert.equal(app.business.settle(ticket),"applied")
  assert.equal((await guard.run(req)).status,"stopped");assert.equal(count,1);assert.equal(app.count(),1)
})

test("distinct tasks share the same burst window yet another workspace remains independent",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"pulse-burst-")),path=join(dir,"host.db")
  let now=9000,guard=new SaveGuard(path,{now:()=>now})
  t.after(()=>{guard.close();rmSync(dir,{recursive:true,force:true,maxRetries:4})})
  let writes=0,reviews=0
  const perform=async(scope,n)=>{
    const job={...fixture(),scope,operation:"op"+n};job.tables.target.binding.instance="book"+n
    const tables=structuredClone(job.tables);let intent
    const adapter={read:()=>({owner:job.owner,tables}),dispatch:i=>{writes++;intent=i},resolve:q=>({...intent,state:"refused",observed:intent.before,changes:0,afterRevision:intent.revision,challenge:q.challenge})}
    return guard.run({...job,adapter,approve:()=>{reviews++;return true}})
  }
  for(let i=0;i<64;i++)assert.equal((await perform("one",i)).status,"refused")
  guard.close();guard=new SaveGuard(path,{now:()=>now})
  assert.equal((await perform("one",64)).reason,"workspace-budget");assert.equal(writes,64);assert.equal(reviews,64)
  assert.equal((await perform("another",65)).status,"refused");now+=120000
  assert.equal((await perform("one",64)).status,"refused")
})
