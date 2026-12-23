import {open} from "../authoring/host.mjs"
import {join} from "node:path"
import {owned,database,listen,transaction,uid} from "./db.mjs"
import assert from "node:assert/strict"
const db=database("local"),session=uid(),owner=uid()
db.exec(`CREATE TABLE IF NOT EXISTS task(id INTEGER PRIMARY KEY CHECK(id=1),plan TEXT,owner TEXT,fence INTEGER,signal TEXT);
  CREATE TABLE IF NOT EXISTS intents(step INTEGER PRIMARY KEY,bkey TEXT UNIQUE,attempt INTEGER,verified INTEGER,owner TEXT,fence INTEGER);
  CREATE TABLE IF NOT EXISTS leases(fence INTEGER PRIMARY KEY,owner TEXT UNIQUE,session TEXT UNIQUE);`)
const local=()=>db.prepare("SELECT * FROM task").get()
const intents=()=>db.prepare("SELECT * FROM intents ORDER BY step").all()
const begin=JSON.parse(local()?.plan??"null")
const host=await open(join(owned(),"host-"+session),"fixture:pulse45",session,{openPanel:async()=>{throw Error("no capture")}})
const tool=host.ctx.tools.get("pulse_rule",host.agent)
const call=args=>tool.execute(args,{agent:host.agent,signal:AbortSignal.timeout(4000)})
assert.ok((await call({action:"list"})).guide.includes("takeoverProbe"))
let fence=0,pending=null
const lease=()=>({owner,fence})
function live(){const a=local();return a.owner===owner&&a.fence===fence}
function ensure(){assert.ok(live(),"stale host")}
function spec(){return JSON.parse(local().plan)}
function address(step,attempt){const t=spec();return {owner,fence,job:t.job,scope:t.workspace,instance:t.instance,revision:t.revision,step,attempt}}
function readModel(remote){
  const a=local(),t=spec();return {owner,fence,signal:a.signal,job:t.job,instance:t.instance,revision:t.revision,workspace:t.workspace,
    initial:t.initial,plan:t.plan,intents:intents().map(v=>({key:v.bkey,attempt:v.attempt,verified:!!v.verified})),remote}
}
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
  if(q.action==="boot")return {session,owner,existing:!!begin,fence:local()?.fence??0}
  if(q.action==="init")return transaction(db,()=>{
    assert.ok(!local());db.prepare("INSERT INTO task VALUES(1,?,'none',0,'run')").run(JSON.stringify(q.spec));return true
  })
  if(q.action==="claim")return transaction(db,()=>{
    const s=spec();if(db.prepare("UPDATE task SET owner=?,fence=fence+1 WHERE fence=?").run(owner,q.prior).changes!==1)return {won:false}
    fence=local().fence;db.prepare("INSERT INTO leases VALUES(?,?,?)").run(fence,owner,session)
    return {won:true,workspace:s.workspace,job:s.job,owner,fence}
  })
  if(q.action==="inspect"){
    ensure();pending=null;const sample=readModel(q.remote),a=await call({action:"takeoverProbe",sample})
    ensure();const b=independent(q.remote);assert.equal(a.result,b.state);assert.ok(!a.actionable&&!a.canResend)
    if(!["review","unknown","fenced"].includes(a.result)){
      assert.equal(a.prefix,b.prefix);transaction(db,()=>{ensure();db.prepare("UPDATE intents SET verified=1 WHERE step<=?").run(b.prefix)})
    }
    if(b.state==="confirm"){const step=b.prefix+1,previous=intents()[step-1];pending=address(step,(previous?.attempt??0)+1);assert.ok(pending.attempt<=2)}
    return {result:a.result,prefix:a.prefix,verified:a.verified,next:a.next,reason:a.reason,signal:a.signal,address:pending}
  }
  if(q.action==="signal")return transaction(db,()=>{ensure();pending=null;assert.ok(["change","stop"].includes(q.value));db.prepare("UPDATE task SET signal=?").run(q.value);return true})
  if(q.action==="reserve")return transaction(db,()=>{
    if(!live())return "fenced"
    if(!pending||!q.fresh||JSON.stringify(q.address)!==JSON.stringify(pending)||local().signal!=="run")return "needs_grant"
    const {step,attempt}=pending;pending=null;const t=spec(),p=t.plan[step-1]
    const log=intents();assert.equal(log.filter(v=>v.verified).length,step-1)
    if(attempt===1)db.prepare("INSERT INTO intents VALUES(?,?,1,0,?,?)").run(step,p.key,owner,fence)
    else assert.equal(db.prepare("UPDATE intents SET attempt=2,owner=?,fence=? WHERE step=? AND verified=0 AND attempt=1").run(owner,fence,step).changes,1)
    return {workspace:t.workspace,...lease(),packet:{job:t.job,key:p.key,instance:t.instance,revision:t.revision,attempt,step,before:step===1?t.initial:t.plan[step-2].after,after:p.after}}
  })
  throw Error("invalid host request")
}
listen(handle,async()=>{db.close();await host.close()})
