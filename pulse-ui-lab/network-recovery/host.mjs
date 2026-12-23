import {open} from "../authoring/host.mjs"
import {join} from "node:path"
import {owned,database,listen,transaction,uid} from "./db.mjs"
import {exchange} from "./wire.mjs"
import assert from "node:assert/strict"
const db=database("local"),owner=uid(),session=uid()
db.exec(`CREATE TABLE IF NOT EXISTS task(id INTEGER PRIMARY KEY CHECK(id=1),plan TEXT,owner TEXT,fence INTEGER,signal TEXT,minimum INTEGER);
  CREATE TABLE IF NOT EXISTS intents(step INTEGER PRIMARY KEY,bkey TEXT UNIQUE,attempt INTEGER,verified INTEGER,owner TEXT,fence INTEGER);
  CREATE TABLE IF NOT EXISTS draft(step INTEGER PRIMARY KEY,bkey TEXT,attempt INTEGER);
  CREATE TABLE IF NOT EXISTS leases(fence INTEGER PRIMARY KEY,owner TEXT UNIQUE,session TEXT UNIQUE);`)
const local=()=>db.prepare("SELECT * FROM task").get()
const intents=()=>db.prepare("SELECT * FROM intents ORDER BY step").all()
const spec=()=>JSON.parse(local().plan)
const existing=!!local()
const host=await open(join(owned(),"host-"+session),"fixture:network46",session,{openPanel:async()=>{throw Error("no capture")}})
const tool=host.ctx.tools.get("pulse_rule",host.agent)
const call=args=>tool.execute(args,{agent:host.agent,signal:AbortSignal.timeout(3000)})
assert.ok((await call({action:"list"})).guide.includes("networkProbe"))
let port=null,fence=null,pending=null,prepared=null,proposal=null
const live=()=>fence!==null&&local().owner===owner&&local().fence===fence
const current=()=>{if(!live())throw Error("not an active holder")}
const address=(step,attempt)=>({owner,fence,job:spec().job,instance:spec().instance,revision:spec().revision,step,attempt})
function checkpoint(){const s=spec();return {owner,fence,signal:local().signal,workspace:s.workspace,job:s.job,instance:s.instance,revision:s.revision,initial:s.initial,plan:s.plan,
  intents:intents().map(v=>({key:v.bkey,attempt:v.attempt,verified:!!v.verified}))}}
async function send(op,extra={},mode){
  const request=uid(),s=spec(),message={op,request,workspace:s.workspace,job:s.job,...extra}
  const {value,error}=await exchange(port,message,mode)
  return {request,error,raw:value,matching:value?.request===request}
}
function snapshot(answer){if(!answer.raw||answer.raw.status!=="snapshot")return null;const {status,...data}=answer.raw;return data}
function compare(a,b){return a.length===b.length&&a.every((n,i)=>n===b[i])}
function independent(r){
  const t=spec(),log=intents();let prefix=0,last=t.initial
  if(!r)return {state:"unknown",prefix}
  if(r.fence!==fence||r.owner!==owner)return {state:"fenced",prefix}
  if(t.workspace!==r.workspace||t.revision!==r.revision||t.instance!==r.instance||r.entries.length>log.length)return {state:"review",prefix}
  for(const [i,v]of log.entries()){
    const h=r.entries[i]
    if(!h||h.state==="no_proof"){
      const possible=compare(last,r.values)||compare(t.plan[i].after,r.values)
      return {state:!possible||v.verified||i+1<log.length?"review":"unknown",prefix}
    }
    if(h.job!==t.job||h.key!==v.bkey||v.bkey!==t.plan[i].key||h.attempt!==v.attempt||h.step!==i+1||v.step!==i+1||h.instance!==t.instance||
      h.revision!==t.revision||!compare(last,h.before)||!compare(h.after,t.plan[i].after))return {state:"review",prefix}
    if(h.state==="accepted"||h.state==="denied"){
      if(!compare(last,r.values)||v.verified||i+1!==log.length)return {state:"review",prefix}
      if(h.state==="accepted")return {state:"waiting",prefix}
      if(h.attempt>1)return {state:"review",prefix}
      break
    }
    if(h.state!==(compare(last,h.after)?"skipped":"applied"))return {state:"review",prefix}
    prefix++;last=h.after
  }
  if(!compare(last,r.values))return {state:"review",prefix}
  const signal=local().signal
  return {state:signal==="change"?"review":signal==="stop"?"stopped":prefix===t.plan.length?"done":"confirm",prefix}
}
async function handle(q){
  if(q.action==="connect"){assert.ok(Number.isInteger(q.port)&&!port);port=q.port;return {existing,session,owner}}
  if(q.action==="init")return transaction(db,()=>{assert.ok(!local());db.prepare("INSERT INTO task VALUES(1,?,'none',0,'run',0)").run(JSON.stringify(q.spec));return true})
  if(q.action==="discover"){
    assert.equal(fence,null);const read=await send("read"),s=snapshot(read);if(!read.matching||!s||s.version<local().minimum)return "offline"
    proposal={prior:s.remote.fence,owner,fence:s.remote.fence+1};return proposal.prior
  }
  if(q.action==="claim"){
    assert.ok(proposal&&fence===null);const ans=await send("claim",proposal)
    return ans.matching?ans.raw.status:"unconfirmed"
  }
  if(q.action==="install"){
    assert.ok(proposal&&fence===null);const a=await send("read"),s=snapshot(a)
    if(!s||!a.matching||s.version<local().minimum||s.remote.owner!==owner||s.remote.fence!==proposal.fence)return "unconfirmed"
    return transaction(db,()=>{
      const v=db.prepare("UPDATE task SET owner=?,fence=?,minimum=? WHERE fence<? AND minimum<=?").run(owner,proposal.fence,s.version,proposal.fence,s.version)
      if(!v.changes)return "fenced";fence=proposal.fence;db.prepare("INSERT INTO leases VALUES(?,?,?)").run(fence,owner,session);return {owner,fence}
    })
  }
  if(q.action==="inspect"){
    current();pending=null;prepared=null;const t0=performance.now();const a=await send("read"),r=snapshot(a),s=checkpoint(),minVersion=local().minimum
    const z=await call({action:"networkProbe",sample:{local:s,request:a.request,minVersion,reply:r}});current()
    assert.ok(z.simulation&&!z.actionable&&!z.canResend)
    // Check the transport envelope and business sequence separately from the read-only diagnostic.
    let b={state:"unknown",prefix:0}
    if(r&&a.matching&&r.version>=minVersion){
      if(r.detailsUntil===null||r.serverTime<r.detailsUntil)b=independent(r.remote)
      if(r.remote.owner===owner&&r.remote.fence===fence)db.prepare("UPDATE task SET minimum=max(minimum,?) WHERE owner=?").run(r.version,owner)
    }
    assert.equal(b.state,z.result);if(["done","stopped","waiting","confirm"].includes(b.state)){
      assert.equal(b.prefix,z.prefix);transaction(db,()=>{current();db.prepare("UPDATE intents SET verified=1 WHERE step<=?").run(b.prefix)})
    }
    if(b.state==="confirm"){const k=b.prefix+1;pending=address(k,(intents()[k-1]?.attempt??0)+1);assert.ok(pending.attempt<=2)}
    return {result:z.result,reason:z.reason,retention:z.retention,verified:z.verified,prefix:z.prefix,next:z.next,signal:z.signal,address:pending,
      error:a.error??null,minimum:minVersion,version:r?.version??null,matched:a.matching,clock:r?.serverTime??null,actual:r?.remote.values??null,
      service:r?.remote.entries.map(t=>t.state)??null,cost:+(performance.now()-t0).toFixed(3)}
  }
  if(q.action==="signal")return transaction(db,()=>{current();assert.ok(["change","stop"].includes(q.value));pending=prepared=null;db.prepare("UPDATE task SET signal=?").run(q.value);return true})
  if(q.action==="draft")return transaction(db,()=>{
    if(!live())return "fenced"
    if(!pending||!q.fresh||JSON.stringify(pending)!==JSON.stringify(q.address)||local().signal!=="run")return "needs_grant"
    const {step,attempt}=pending,s=spec();assert.equal(intents().filter(t=>t.verified).length,step-1)
    const old=db.prepare("SELECT * FROM draft").get();if(old)assert.ok(old.step===step&&old.bkey===s.plan[step-1].key&&old.attempt===attempt)
    else db.prepare("INSERT INTO draft VALUES(?,?,?)").run(step,s.plan[step-1].key,attempt)
    prepared=pending;pending=null;return old?"draft_restored":"drafted"
  })
  if(q.action==="deliver"){
    const envelope=transaction(db,()=>{
      if(!live()||!prepared||local().signal!=="run")return null
      const {step,attempt}=prepared;prepared=null;const s=spec(),p=s.plan[step-1]
      assert.equal(db.prepare("DELETE FROM draft WHERE step=? AND bkey=? AND attempt=?").run(step,p.key,attempt).changes,1)
      if(attempt===1)db.prepare("INSERT INTO intents VALUES(?,?,1,0,?,?)").run(step,p.key,owner,fence)
      else assert.equal(db.prepare("UPDATE intents SET attempt=2,owner=?,fence=? WHERE step=? AND attempt=1 AND verified=0").run(owner,fence,step).changes,1)
      return {owner,fence,packet:{key:p.key,job:s.job,step,attempt,instance:s.instance,revision:s.revision,before:step===1?s.initial:s.plan[step-2].after,after:p.after}}
    })
    if(!envelope)return {status:"blocked"}
    const answer=await send("deliver",envelope,q.deadline?"deadline":"normal")
    const received=answer.matching?answer.raw.status:null
    if(received)db.prepare("UPDATE task SET minimum=max(minimum,?) WHERE owner=?").run(answer.raw.version,owner)
    return {status:received??answer.error??"bad_reply",request:answer.request,version:answer.raw?.version??null}
  }
  throw Error("invalid command")
}
listen(handle,async()=>{db.close();await host.close()})
