// Independent controller processes share one persistent workspace ledger.
// Every document and application is generated in a private temporary directory.
import {fork} from "node:child_process"
import {once} from "node:events"
import {setTimeout as wait} from "node:timers/promises"
import {mkdir,mkdtemp,rm,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {basename,dirname,join} from "node:path"
import {DatabaseSync} from "node:sqlite"
import assert from "node:assert/strict"
import {SaveGuard} from "../../authoring/business.js"
import {openService} from "./office-service.mjs"
import {fixture} from "../handoff/service.mjs"

const timed=(task,ms=12000)=>{
  let timer;const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("controller time limit")),ms)})
  return Promise.race([task,deadline]).finally(()=>clearTimeout(timer))
}
const ledger=dir=>join(dir,"coordinator.sqlite")
async function submit(dir,doc,op,{scope="batch",refuse=false,review}={}){
  const app=openService(join(dir,"order-"+doc+".sqlite"),{fault:refuse?"refuse":""})
  let guard,approvals=0,dispatches=0
  try{
    const job={...fixture(),scope,operation:"operation-"+op}
    job.tables.target.binding.instance="doc-"+doc
    if(app.read().tables.target.binding.instance==="handover"){
      app.db.prepare("UPDATE orders SET content=? WHERE id=1").run(JSON.stringify(job.tables))
    }
    guard=new SaveGuard(ledger(dir),{timeoutMs:20000})
    const adapter=app.business.adapter(job),dispatch=adapter.dispatch
    adapter.dispatch=(...args)=>{dispatches++;return dispatch(...args)}
    const r=await guard.run({...job,adapter,approve:async()=>{approvals++;if(review)await review();return true}})
    const operations=app.db.prepare("SELECT count(*) n FROM pulse_journal").get().n
    return {op,status:r.status,reason:r.reason,approvals,dispatches,writes:app.count(),operations}
  }finally{guard?.close();app.db.close()}
}

function counters(dir){
  const db=new DatabaseSync(ledger(dir),{readOnly:true})
  try{
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok")
    const row=db.prepare("SELECT count(*) AS attempts, COALESCE(sum(state='intent'),0) AS pending, COALESCE(sum(state='applied'),0) AS applied, COALESCE(sum(state='refused'),0) AS refused FROM handoff_intent").get()
    const scopes=db.prepare("SELECT count(*) n FROM handoff_attempt GROUP BY scope ORDER BY n").all().map(r=>r.n)
    return {...row,scopes}
  }finally{db.close()}
}

async function compete(dir){
  const children=[]
  try{
    for(let id=64;id<=67;id++){
      const child=fork(new URL(import.meta.url),["--claim",dir,String(id)],{windowsHide:true,execArgv:["--no-warnings"]})
      const ready=Promise.withResolvers(),finished=Promise.withResolvers(),exited=once(child,"exit")
      const worker={child,ready:ready.promise,finished:finished.promise,exited};children.push(worker)
      child.on("message",m=>{if(m===true)ready.resolve();else finished.resolve(m)})
      child.once("exit",()=>{ready.resolve(false);finished.resolve(null)})
    }
    const barrier=await timed(Promise.all(children.map(w=>w.ready)))
    assert.ok(barrier.every(x=>x!==false));const before=counters(dir)
    assert.equal(before.attempts,63);assert.deepEqual(before.scopes,[63])
    for(const w of children)w.child.send("approved")
    const results=await timed(Promise.all(children.map(w=>w.finished)))
    const exits=await timed(Promise.all(children.map(w=>w.exited)))
    assert.ok(exits.every(([code])=>code===0));assert.ok(results.every(Boolean))
    assert.equal(results.filter(r=>r.status==="advanced"&&r.dispatches===1&&r.writes===1).length,1)
    assert.equal(results.filter(r=>r.reason==="workspace-budget"&&!r.dispatches&&!r.writes).length,3)
    assert.ok(results.every(r=>r.approvals===1&&r.dispatches===r.operations))
    return {before,results,after:counters(dir)}
  }finally{
    for(const {child} of children)if(child.exitCode===null&&child.signalCode===null)child.kill()
    await Promise.allSettled(children.map(w=>w.exited))
  }
}

if(process.argv[2]==="--claim"){
  const dir=process.argv[3],id=Number(process.argv[4])
  assert.ok(process.send&&dirname(dir)===tmpdir()&&/^pulse-budget-[A-Za-z0-9_-]+$/.test(basename(dir)))
  assert.ok(Number.isInteger(id)&&id>=64&&id<=67)
  const result=await submit(dir,id,id,{review:async()=>{
    const approval=once(process,"message",{signal:AbortSignal.timeout(10000)})
    process.send(true);const [answer]=await approval;assert.equal(answer,"approved")
  }})
  process.send(result,()=>process.disconnect())
}else{
  const record=process.argv.includes("--record"),measure=process.argv.includes("--wall")
  assert.ok(!record||measure,"Archiving requires the complete two-minute observation")
  const dir=await mkdtemp(join(tmpdir(),"pulse-budget-"))
  try{
    for(let i=1;i<=63;i++){
      const q=await submit(dir,i,i,{refuse:true});assert.equal(q.status,"refused");assert.equal(q.dispatches,1);assert.equal(q.writes,0)
    }
    const race=await compete(dir),at=performance.now(),wall=Date.now()
    const full=await submit(dir,68,68)
    assert.equal(full.reason,"workspace-budget");assert.equal(full.approvals+full.dispatches+full.writes,0)
    const other=await submit(dir,69,69,{scope:"different"})
    assert.equal(other.writes,1);assert.deepEqual(counters(dir).scopes,[1,64])
    const same=op=>submit(dir,70,op,{scope:"same-revision",refuse:true})
    const first=await same(71),base=performance.now(),early=await same(72),attemptGap=performance.now()-base
    assert.equal(first.status,"refused");assert.equal(early.reason,"backoff");assert.equal(early.approvals,0)
    await wait(265);const second=await same(72),exhausted=await same(73)
    assert.equal(second.status,"refused");assert.equal(exhausted.reason,"workspace-budget");assert.equal(exhausted.approvals,0)
    const steady=counters(dir),r={scope:"four local processes, independent SQLite applications, one controller file",
      hostCount:1,physicalHostsVerified:false,race,full,other,revision:{first,early,attemptGapMs:Math.ceil(attemptGap),second,exhausted},steady}
    assert.deepEqual(steady.scopes,[1,2,64]);assert.equal(steady.pending,0)
    console.log(JSON.stringify({race:race.results.map(q=>q.reason),steady}))
    if(measure){
      for(const mark of [30000,60000,90000,120150]){
        // A timer wakeup is not proof that the monotonic deadline has passed.
        let elapsedMs=Math.floor(performance.now()-at)
        while(elapsedMs<mark){
          await wait(mark-elapsedMs)
          elapsedMs=Math.floor(performance.now()-at)
        }
        const wallMs=Date.now()-wall
        const timing=`target ${mark} ms; elapsed ${elapsedMs} ms; wall ${wallMs} ms`
        assert.ok(elapsedMs<mark+5000,timing)
        assert.ok(Math.abs(elapsedMs-wallMs)<500,timing)
        if(mark>=120000)assert.ok(wallMs>=120000,timing)
        const q=await submit(dir,68,68)
        if(mark<120000){
          assert.equal(q.reason,"workspace-budget");assert.equal(q.approvals+q.dispatches,0)
        }else{
          assert.ok(wallMs>=120000&&q.status==="advanced"&&q.approvals===1&&q.dispatches===1&&q.writes===1)
        }
        const probe={elapsedMs,wallMs,result:q};(r.probes??=[]).push(probe);console.log(elapsedMs,q.reason)
      }
      r.final=counters(dir);assert.deepEqual(r.final.scopes,[1,1,2]);assert.equal(r.final.attempts,68)
      assert.equal(r.final.applied,3);assert.equal(r.final.pending,0)
    }
    if(record){
      const output=new URL("../../results/field-network/",import.meta.url);await mkdir(output,{recursive:true})
      await writeFile(new URL("budget.json",output),JSON.stringify(r,null,2)+"\n",{flag:"wx"})
    }
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:80})}
}
