// Isolated loopback fixture. Only transport synchronization uses IPC; all business and
// stop requests travel over separate real HTTP connections. No outside URLs or user data.
import {fork} from "node:child_process"
import {once} from "node:events"
import {createServer,request} from "node:http"
import {randomUUID} from "node:crypto"
import {DatabaseSync} from "node:sqlite"
import {mkdir,mkdtemp,rm,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join,dirname,basename} from "node:path"
import assert from "node:assert/strict"
import {SaveGuard} from "../../authoring/business.js"
import {fixture} from "../handoff/service.mjs"
import {openService} from "./office-service.mjs"

const job=fixture(),host="127.0.0.1"
const cases=["late-dispatch","queued-dispatch","applied-dispatch","second-step","stop-dropped","applied-before-retry",
  "stop-reply-lost","owner-changed","lease-expired","different-store"]
const methods=["read","dispatch","requestStop","inspectStop","resolve"]
const paused=new Set(["late-dispatch","queued-dispatch","applied-dispatch","second-step","lease-expired"])
const unsettled=new Set(["late-dispatch","owner-changed"])
const needsRetry=new Set(["stop-dropped","applied-before-retry","different-store"])
const committed=new Set(["applied-dispatch","applied-before-retry","second-step"])
const traceDir=new URL("../../results/field-network/",import.meta.url)
const bounded=(task,ms=7000)=>{
  let timer;const end=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("fixture deadline")),ms)})
  return Promise.race([task,end]).finally(()=>clearTimeout(timer))
}

async function serve(dir,scenario){
  assert.ok(process.send&&dirname(dir)===tmpdir()&&/^pulse-wire-[a-zA-Z0-9_-]+$/.test(basename(dir)))
  assert.ok([...cases,"resumed","replacement"].includes(scenario))
  const app=openService(join(dir,scenario==="replacement"?"replacement.db":"application.db"))
  const adapter=app.business.adapter(job,{queueOnly:true,ttlMs:scenario==="lease-expired"?300:30000})
  const capability=randomUUID(),release=Promise.withResolvers(),log=[]
  const ticket=step=>app.business.receipt({...job,step,attempt:1})
  const settle=step=>ticket(step)?app.business.settle(ticket(step).ticket):"absent"
  const logEvent=(kind,extra={})=>log.push({kind,...extra})
  let opened=0,held=false
  const listener=createServer({requestTimeout:5000,headersTimeout:4000},async(req,res)=>{
    res.on("error",()=>{});req.on("error",()=>{})
    try{
      if(req.socket.remoteAddress!==host||req.method!=="POST"||req.url!=="/fixture"||req.headers["x-fixture"]!==capability){
        res.writeHead(404);res.end();return
      }
      const chunks=[];let total=0
      for await(const part of req){total+=part.length;assert.ok(total<=8192);chunks.push(part)}
      const {op,id,args}=JSON.parse(Buffer.concat(chunks).toString("utf8"))
      assert.ok(methods.includes(op)&&typeof id==="string"&&id.length===36)
      logEvent("arrived",{op})
      if(op==="requestStop"&&["stop-dropped","applied-before-retry","different-store"].includes(scenario)){
        logEvent("drop-before-fence");res.destroy();return
      }
      const hold=op==="dispatch"&&paused.has(scenario)&&args.step===(scenario==="second-step"?2:1)
      const barrier=async phase=>{
        assert.ok(!held);held=true;logEvent("held",{phase})
        const closed=once(res,"close");process.send({event:"held",phase})
        await bounded(closed);logEvent("transport-closed");process.send({event:"closed"})
        await bounded(release.promise);logEvent("released")
      }
      if(hold&&scenario==="late-dispatch"){
        await barrier("before-reservation")
        assert.throws(()=>adapter.dispatch(args));assert.equal(ticket(1),null)
        logEvent("late-denied");process.send({event:"settled",state:"absent"});return
      }
      const value=adapter[op](args)
      if(op==="requestStop"){
        logEvent("fence-committed")
        if(scenario==="stop-reply-lost"){logEvent("drop-after-fence");res.destroy();return}
      }
      if(op==="dispatch"){
        logEvent("ticket-queued",{step:args.step})
        if(scenario==="applied-dispatch"||scenario==="second-step"&&args.step===1){
          assert.equal(settle(args.step),"applied");logEvent("committed",{step:args.step})
        }
        if(hold){
          await barrier(scenario==="applied-dispatch"?"after-commit":"after-reservation")
          const state=settle(args.step);logEvent("late-settle",{state});process.send({event:"settled",state});return
        }
      }
      res.writeHead(200,{"content-type":"application/json","connection":"close"});res.end(JSON.stringify({id,value}))
    }catch(e){res.destroy();process.send?.({event:"failed",reason:e.name})}
  })
  listener.on("connection",()=>{opened++})
  listener.listen({host,port:0,exclusive:true});await once(listener,"listening")
  process.on("disconnect",()=>{listener.closeAllConnections();if(app.db.isOpen)app.db.close();process.exit(0)})
  process.on("message",command=>{
    if(command==="release")release.resolve()
    if(command==="advance"&&scenario==="applied-before-retry"){
      const state=settle(1);logEvent("committed",{step:1});process.send({event:"settled",state})
    }
    if(command==="rotate"&&scenario==="owner-changed"){
      app.db.exec("UPDATE orders SET owner=owner+1");logEvent("owner-rotated");process.send({event:"rotated"})
    }
    if(command==="retry-settle"){
      const state=settle(ticket(2)?2:1);logEvent("verify-late",{state});process.send({event:"late",state})
    }
    if(command==="finish"){
      listener.closeAllConnections();listener.close(()=>{app.db.close();process.send({event:"summary",opened,log},()=>process.disconnect())})
    }
  })
  process.send({event:"ready",port:listener.address().port,journal:adapter.journal,signature:adapter.signature,capability})
}

function send(port,capability,op,args,signal){
  signal?.throwIfAborted()
  const id=randomUUID(),body=JSON.stringify({id,op,args})
  return new Promise((resolve,reject)=>{
    const req=request({host,port,agent:false,path:"/fixture",method:"POST",signal,
      headers:{"x-fixture":capability,"content-type":"application/json","content-length":Buffer.byteLength(body),connection:"close"}},res=>{
      let raw="";res.setEncoding("utf8");res.on("error",reject)
      res.on("data",s=>{raw+=s;if(raw.length>8192)req.destroy(Error("oversized fixture response"))})
      res.on("end",()=>{
        try{assert.equal(res.statusCode,200);const reply=JSON.parse(raw);assert.equal(reply.id,id);resolve(reply.value)}
        catch(e){reject(e)}
      })
    })
    req.setTimeout(4000,()=>req.destroy(Error("HTTP fixture deadline")));req.on("error",reject);req.end(body)
  })
}

async function start(dir,scenario){
  const proc=fork(new URL(import.meta.url),["--fixture",dir,scenario],{windowsHide:true,execArgv:["--no-warnings"]})
  const exited=once(proc,"exit"),failure=Promise.withResolvers(),events=new Map()
  failure.promise.catch(()=>{})
  const value=k=>{if(!events.has(k))events.set(k,Promise.withResolvers());return events.get(k)}
  proc.on("message",m=>m.event==="failed"?failure.reject(Error("server: "+m.reason)):value(m.event).resolve(m))
  const take=k=>bounded(Promise.race([value(k).promise,failure.promise]))
  let stopped=false
  async function close(){
    if(stopped)return;stopped=true
    if(proc.connected)proc.send("finish")
    try{const report=await take("summary");const [code]=await bounded(exited);assert.equal(code,0);return report}
    finally{if(proc.exitCode===null&&proc.signalCode===null){proc.kill();await exited}}
  }
  try{
    const {journal,signature,port,capability}=await take("ready")
    const calls=[],adapter={journal,signature}
    for(const op of methods)adapter[op]=async({signal,...args},options={})=>{
      calls.push(op);return send(port,capability,op,args,options.signal??signal)
    }
    return {adapter,take,command:cmd=>proc.send(cmd),calls,close}
  }catch(e){if(proc.exitCode===null)proc.kill();await exited;throw e}
}

function auditStores(dir,alternative=false){
  const db=new DatabaseSync(join(dir,alternative?"replacement.db":"application.db"),{readOnly:true})
  const control=new DatabaseSync(join(dir,"controller.db"),{readOnly:true})
  try{
    for(const d of [db,control])assert.equal(d.prepare("PRAGMA integrity_check").get().integrity_check,"ok")
    const count=(conn,table)=>conn.prepare(`SELECT count(*) AS n FROM ${table}`).get().n
    const {owner,content}=db.prepare("SELECT * FROM orders WHERE id=1").get(),target=JSON.parse(content).target
    const records=db.prepare("SELECT state,intent IS NULL AS cleared FROM pulse_journal ORDER BY rowid").all()
    const written=db.prepare("SELECT revision FROM change_log ORDER BY revision").all().map(r=>r.revision)
    const changed=target.rows.filter(r=>r.value!==job.tables.target.rows.find(t=>t.key===r.key).value).map(r=>r.key)
    assert.equal(written.length,changed.length);assert.equal(target.revision,job.tables.target.revision+written.length)
    assert.deepEqual(written,written.length?[11]:[]);assert.deepEqual(changed,written.length?["B"]:[])
    assert.ok(records.every(r=>r.cleared===1));assert.equal(records.filter(r=>r.state==="applied").length,written.length)
    const ledger=control.prepare("SELECT state FROM handoff_intent ORDER BY step,attempt").all().map(v=>v.state)
    return {writes:written.length,revision:target.revision,ownerReplaced:owner!==job.owner,application:records.map(v=>v.state),
      fences:count(db,"pulse_cancelled"),localStops:count(control,"handoff_stop"),charges:count(control,"handoff_attempt"),ledger}
  }finally{control.close();db.close()}
}

async function trial(name){
  const dir=await mkdtemp(join(tmpdir(),"pulse-wire-")),file=join(dir,"controller.db")
  let peer,guard,prompts=0,initial,submission,phase=null,late=null,partial=0,alternate=null
  const task=()=>({...job,adapter:peer.adapter,approve:()=>{prompts++;return true}})
  const finish=async()=>{
    const client=peer.calls.slice(),report=await peer.close();peer=null
    assert.deepEqual(report.log.filter(e=>e.kind==="arrived").map(e=>e.op),client)
    assert.equal(client.length,report.opened);return {connections:report.opened,events:report.log}
  }
  try{
    peer=await start(dir,name);guard=new SaveGuard(file,{timeoutMs:name==="lease-expired"?900:5000})
    if(name==="second-step"){
      const first=await guard.run(task());assert.equal(first.status,"advanced");assert.equal(first.completed,1);partial=1
    }
    const run=guard.run(task())
    if(paused.has(name)){
      phase=(await peer.take("held")).phase
      if(name==="lease-expired"){
        submission=await run;assert.equal(submission.reason,"deadline")
      }else{
        initial=await guard.requestStop(task());submission=await run;assert.equal(submission.reason,"cancelled")
      }
      await peer.take("closed");peer.command("release");late=(await peer.take("settled")).state
      if(name==="lease-expired"){assert.equal(late,"refused");initial=await guard.requestStop(task())}
    }else{
      submission=await run;assert.equal(submission.reason,"missing-receipt")
      if(name==="owner-changed"){peer.command("rotate");await peer.take("rotated")}
      initial=await guard.requestStop(task())
      if(name==="applied-before-retry"){peer.command("advance");assert.equal((await peer.take("settled")).state,"applied")}
    }
    assert.equal(submission.status,"pending");assert.equal(submission.dispatched,true);assert.equal(submission.completed,partial)
    assert.equal(initial.local,true);assert.equal(initial.dispatched,false)
    if(needsRetry.has(name)||name==="stop-reply-lost"){
      assert.equal(initial.status,"pending");assert.equal(initial.fenced,false);assert.equal(initial.reason,"stop-unavailable")
    }
    const firstSession=await finish();guard.close();guard=new SaveGuard(file,{timeoutMs:3000})
    if(name==="different-store"){
      peer=await start(dir,"replacement");const changed=await guard.retryStop(task())
      assert.equal(changed.reason,"journal-changed");assert.equal(changed.fenced,false);assert.equal(peer.calls.length,0)
      await finish();const wrong=auditStores(dir,true);assert.equal(wrong.writes+wrong.fences,0);alternate=changed.reason
    }
    peer=await start(dir,"resumed")
    const inspected=await guard.inspectStop(task())
    const retry=needsRetry.has(name)
    assert.equal(inspected.status,retry||unsettled.has(name)?"pending":"stopped")
    assert.ok(!peer.calls.includes("requestStop"));if(retry)assert.equal(inspected.reason,"stop-unconfirmed")
    const settled=retry?await guard.retryStop(task()):inspected
    assert.ok(settled.local&&settled.fenced&&!settled.dispatched)
    if(unsettled.has(name)){
      assert.equal(settled.status,"pending");assert.equal(settled.reason,name==="owner-changed"?"owner-changed":"missing-receipt")
      const blocked=await guard.run({...task(),operation:"other"});assert.equal(blocked.reason,"document-pending")
    }else{
      assert.equal(settled.status,"stopped");assert.equal(settled.completed,Number(committed.has(name)))
      assert.equal((await guard.run(task())).status,"stopped")
    }
    peer.command("retry-settle");const repeated=(await peer.take("late")).state
    assert.equal(repeated,name==="late-dispatch"?"absent":["applied-dispatch","applied-before-retry"].includes(name)?"applied":"refused")
    assert.deepEqual(await guard.inspectStop(task()),settled)
    assert.equal(prompts,1+partial);assert.ok(!peer.calls.includes("dispatch"));assert.equal(peer.calls.filter(op=>op==="requestStop").length,Number(retry))
    const resumed=await finish();guard.close();guard=null
    const db=auditStores(dir)
    assert.equal(db.writes,Number(committed.has(name)));assert.equal(db.charges,prompts);assert.equal(db.localStops,1);assert.equal(db.fences,1)
    assert.deepEqual(db.application,name==="late-dispatch"?[]:partial?["applied","refused"]:[repeated])
    assert.deepEqual(db.ledger,unsettled.has(name)?["intent"]:db.application)
    return {name,phase,prompts,submission:submission.reason,initial:initial.reason,probed:inspected.reason,alternate,retry,
      final:settled.reason,status:settled.status,completed:settled.completed??null,late,repeated,firstSession,resumed,db}
  }finally{
    guard?.close();if(peer)await peer.close().catch(()=>{});await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:80})
  }
}

if(process.argv[2]==="--fixture")await serve(process.argv[3],process.argv[4])
else{
  assert.ok(process.argv.slice(2).every(v=>v==="--record"))
  const rows=[]
  for(const name of cases){
    const row=await trial(name);rows.push(row);console.log(name,row.initial,row.final,row.db.writes,row.resumed.connections)
  }
  const counts={cases:rows.length,connections:rows.reduce((n,r)=>n+r.firstSession.connections+r.resumed.connections,0),
    writes:rows.reduce((n,r)=>n+r.db.writes,0),pending:rows.filter(r=>r.status==="pending").length,
    resumedDispatches:rows.flatMap(r=>r.resumed.events).filter(e=>e.op==="dispatch").length}
  console.log(JSON.stringify(counts))
  if(process.argv.includes("--record")){
    await mkdir(traceDir,{recursive:true});await writeFile(new URL("network-stop.json",traceDir),
      JSON.stringify({transport:"loopback HTTP/1.1, one connection per request",application:"generated SQLite orders",
        sameMachine:true,externalBusinessVerified:false,counts,rows},null,2)+"\n",{flag:"wx"})
  }
}
