import {createHash,randomUUID} from "node:crypto"
import {DatabaseSync} from "node:sqlite"
import {isDeepStrictEqual} from "node:util"
import {inspectHandoff,planHandoff} from "./handoff.js"
import {bounded} from "./sense/structured.js"

// Host-only coordinator. No tool registration, automatic retries or stored approvals.
const hash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex")
const keyOf=(scope,operation)=>{
  if(typeof scope!=="string"||!scope.trim()||scope.length>1024||typeof operation!=="string"||
     !/^[A-Za-z0-9_.:-]{1,80}$/.test(operation)||operation.startsWith("local:"))throw Error("Invalid handoff identity")
  return hash([scope,operation])
}
const validNumber=n=>Number.isSafeInteger(n)&&n>=0
const retryDelayMs=250,maxElapsedMs=120000
const errors=new WeakMap()
function requireState(ok,reason){
  if(!ok){const e=Error("Handoff interrupted");errors.set(e,reason);throw e}
}

function prepare({scope,operation,owner,tables}){
  const id=keyOf(scope,operation),base=inspectHandoff(tables)
  const {changes}=planHandoff(base),total=changes.length
  requireState(validNumber(owner)&&validNumber(base.target.revision+total)&&total<=32,"plan-limit")
  const signature=hash([id,owner,base])
  const intent=(step,attempt)=>({scope,operation,owner,step,attempt,binding:{...base.target.binding},
    revision:base.target.revision+step-1,...changes[step-1]})
  function expected(completed){
    const data=structuredClone(base)
    data.target.revision+=completed
    const current=new Map(data.target.rows.map(r=>[r.key,r]))
    for(const {key,wanted} of changes.slice(0,completed))current.get(key).value=wanted
    return data
  }
  return {id,scope,operation,owner,total,signature,intent,expected}
}

// A fresh challenge binds the query, not the durable result. Only definitive outcomes settle.
function receiptOf(intent,state){
  const changed=state==="applied"
  return {...intent,state,changes:changed?1:0,observed:changed?intent.wanted:intent.before,
    afterRevision:intent.revision+(changed?1:0)}
}

export class HandoffLedger {
  #db;#active=new Map();#now;#timeout
  constructor(file,{now=Date.now,timeoutMs=30000}={}){
    if(typeof file!=="string"||!file.trim()||/^(:memory:|file:)/i.test(file))throw Error("A persistent handoff database is required")
    if(!validNumber(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw Error("Invalid handoff timeout")
    this.#now=now;this.#timeout=timeoutMs
    const db=this.#db=new DatabaseSync(file)
    try{
      db.exec([
        "PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL;",
        "CREATE TABLE IF NOT EXISTS handoff_stop(id TEXT PRIMARY KEY) STRICT;",
        "CREATE TABLE IF NOT EXISTS handoff_window(scope TEXT PRIMARY KEY,seen INTEGER NOT NULL CHECK(seen>=0)) STRICT;",
        "CREATE TABLE IF NOT EXISTS handoff_attempt(scope TEXT NOT NULL,at INTEGER NOT NULL,revision TEXT NOT NULL) STRICT;",
        "CREATE INDEX IF NOT EXISTS handoff_recent ON handoff_attempt(scope,at);",
        "CREATE TABLE IF NOT EXISTS handoff_intent(",
        "id TEXT NOT NULL,signature TEXT NOT NULL,step INTEGER NOT NULL,attempt INTEGER NOT NULL,",
        "intent TEXT NOT NULL,created INTEGER NOT NULL,settled INTEGER,proof TEXT,",
        "state TEXT NOT NULL CHECK(state IN ('intent','applied','refused')),PRIMARY KEY(id,step,attempt)) STRICT;",
      ].join(" "))
    }catch(e){db.close();throw e}
  }
  close(){
    if(!this.#db)return
    const db=this.#db;this.#db=null
    for(const set of this.#active.values())for(const stop of set)stop.abort()
    db.close()
  }
  stop({scope,operation}){
    const id=keyOf(scope,operation)
    this.#db.prepare("INSERT OR IGNORE INTO handoff_stop VALUES(?)").run(id)
    for(const stop of this.#active.get(id)??[])stop.abort()
  }
  #stopped(id){return !!this.#db.prepare("SELECT 1 FROM handoff_stop WHERE id=?").get(id)}
  #rows(id){
    return this.#db.prepare("SELECT * FROM handoff_intent WHERE id=? ORDER BY step,attempt").all(id)
  }
  #history(plan){
    const rows=this.#rows(plan.id)
    let done=0,attempt=1,lastTime=0
    for(const [i,row] of rows.entries()){
      requireState(row.signature===plan.signature,"plan-changed")
      requireState(row.step===done+1&&row.step<=plan.total&&row.attempt===attempt&&attempt<=2&&
        validNumber(row.created)&&row.created>=lastTime,"ledger-conflict")
      const intent=plan.intent(row.step,attempt)
      requireState(row.intent===hash(intent),"ledger-conflict")
      if(row.state==="intent"){
        requireState(i===rows.length-1&&row.proof===null&&row.settled===null,"ledger-conflict")
      }else{
        requireState(validNumber(row.settled)&&row.settled>=row.created&&
          row.proof===hash(receiptOf(intent,row.state)),"ledger-conflict")
        lastTime=row.settled
        if(row.state==="refused")attempt++
        else{done++;attempt=1}
      }
    }
    return {rows,done,attempt}
  }
  // No application call runs inside this transaction. An approval racing another process expires.
  #reserve(plan,history,intent){
    const db=this.#db
    db.exec("BEGIN IMMEDIATE")
    try{
      requireState(!this.#stopped(plan.id),"stopped")
      requireState(isDeepStrictEqual(this.#rows(plan.id),history),"concurrent-change")
      const now=this.#now()
      this.#budget(history,now)
      this.#limit(plan,intent,now,true)
      db.prepare("INSERT INTO handoff_intent(id,signature,step,attempt,intent,created,state) VALUES(?,?,?,?,?,?,'intent')")
        .run(plan.id,plan.signature,intent.step,intent.attempt,hash(intent),now)
      db.exec("COMMIT")
    }catch(e){db.exec("ROLLBACK");throw e}
  }
  // Count across operation ids, including a retry disguised as a new task.
  // The final check runs under the same write lock as the intent reservation.
  #limit(plan,intent,now,commit){
    const db=this.#db,scope=hash([plan.scope]),revision=hash([intent.binding.instance,intent.key,intent.instance,intent.revision])
    const mark=db.prepare("SELECT seen FROM handoff_window WHERE scope=?").get(scope)
    requireState(!mark||now>=mark.seen,"clock-stale")
    const counts=db.prepare("SELECT count(*) AS total,count(*) FILTER (WHERE revision=?) AS same,max(at) FILTER (WHERE revision=?) AS last FROM handoff_attempt WHERE scope=? AND at>?").get(revision,revision,scope,now-120000)
    requireState(counts.total<64&&counts.same<2,"workspace-budget")
    requireState(!counts.same||now-counts.last>=retryDelayMs,"backoff")
    if(!commit)return
    db.prepare("INSERT INTO handoff_window VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET seen=excluded.seen").run(scope,now)
    db.prepare("DELETE FROM handoff_attempt WHERE scope=? AND at<=?").run(scope,now-120000)
    db.prepare("INSERT INTO handoff_attempt VALUES(?,?,?)").run(scope,now,revision)
  }
  #budget(rows,at){
    const last=rows.at(-1)
    requireState(validNumber(at)&&(!last||at>=last.settled),"clock-stale")
    if(!last)return
    requireState(at-rows[0].created<maxElapsedMs,"elapsed-budget")
    if(last.state==="refused"){
      requireState(last.attempt<2,"attempt-budget")
      requireState(at-last.settled>=retryDelayMs,"backoff")
    }
  }
  #settle(plan,intent,state){
    const db=this.#db;db.exec("BEGIN IMMEDIATE")
    try{
      const now=this.#now(),workspace=hash([plan.scope])
      const mark=db.prepare("SELECT seen FROM handoff_window WHERE scope=?").get(workspace)
      requireState(validNumber(now)&&(!mark||mark.seen<=now),"clock-stale")
      const updated=this.#db.prepare("UPDATE handoff_intent SET state=?,settled=?,proof=? WHERE id=? AND signature=? AND step=? AND attempt=? AND intent=? AND state='intent' AND created<=?")
        .run(state,now,hash(receiptOf(intent,state)),plan.id,plan.signature,intent.step,intent.attempt,hash(intent),now)
      requireState(updated.changes===1,"concurrent-change")
      db.prepare("INSERT INTO handoff_window VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET seen=excluded.seen").run(workspace,now)
      db.exec("COMMIT")
    }catch(e){db.exec("ROLLBACK");throw e}
  }

  async run(request){
    let completed=0,total=0,dispatched=false,outstanding=false,plan,stop,limit,signal,jobs
    const result=(status,reason)=>({status,reason,completed,total,dispatched})
    try{
      plan=prepare(request);total=plan.total
      const {adapter,approve}=request
      stop=new AbortController();limit=AbortSignal.timeout(this.#timeout)
      signal=AbortSignal.any([request.signal,stop.signal,limit].filter(Boolean))
      jobs=this.#active.get(plan.id)??new Set();jobs.add(stop);this.#active.set(plan.id,jobs)
      const {rows,done,attempt}=this.#history(plan)
      completed=done;outstanding=rows.at(-1)?.state==="intent"
      requireState(typeof adapter?.read==="function"&&typeof adapter.resolve==="function","adapter-unavailable")
      const read=async()=>{
        const reply=await bounded(signal,()=>adapter.read({signal}))
        signal.throwIfAborted()
        requireState(reply?.owner===plan.owner,"owner-changed")
        return inspectHandoff(reply.tables)
      }
      const resolve=async intent=>{
        const {scope,operation,step,attempt}=intent,challenge=randomUUID()
        const reply=await bounded(signal,()=>adapter.resolve({scope,operation,step,attempt,challenge,signal}))
        signal.throwIfAborted()
        if(reply==null||reply.state==="pending"||reply.state==="unknown")return null
        const state=reply.state
        requireState((state==="applied"||state==="refused")&&
          isDeepStrictEqual(reply,{...receiptOf(intent,state),challenge}),"receipt-mismatch")
        return state
      }
      const reconcile=async intent=>{
        const first=await read(),state=await resolve(intent)
        if(!state)return result("pending","missing-receipt")
        const after=done+(state==="applied"?1:0),expected=plan.expected(after)
        requireState(isDeepStrictEqual(first,expected)&&isDeepStrictEqual(await read(),expected),"readback-mismatch")
        signal.throwIfAborted()
        this.#settle(plan,intent,state);completed=after;outstanding=false
        if(this.#stopped(plan.id))return result("stopped","reconciled-after-stop")
        if(state==="refused")return result("refused","explicit-refusal")
        return result(completed===total?"done":"advanced","verified")
      }

      const stopped=this.#stopped(plan.id)
      if(stopped&&!outstanding)return result("stopped","stopped")
      const expected=plan.expected(done)
      if(!outstanding)requireState(isDeepStrictEqual(await read(),expected),"snapshot-changed")
      // Neither local checkpoints nor equality of the current value authorizes a new dispatch.
      for(const row of rows){
        const original=plan.intent(row.step,row.attempt)
        if(row.state==="intent")return await reconcile(original)
        requireState(await resolve(original)===row.state,"history-mismatch")
      }
      if(done===total){
        requireState(isDeepStrictEqual(await read(),expected),"snapshot-changed")
        signal.throwIfAborted()
        if(this.#stopped(plan.id))return result("stopped","stopped")
        return result("done",total?"verified":"no-differences")
      }
      signal.throwIfAborted()
      if(this.#stopped(plan.id))return result("stopped","stopped")
      if(!approve)return result("ready","confirmation-required")
      requireState(typeof adapter.dispatch==="function"&&typeof approve==="function","adapter-unavailable")
      const tick=this.#now();this.#budget(rows,tick)
      const intent=plan.intent(done+1,attempt)
      this.#limit(plan,intent,tick,false)
      if(await bounded(signal,()=>approve(structuredClone(intent),{signal}))!==true)return result("stopped","not-approved")
      requireState(isDeepStrictEqual(await read(),expected),"snapshot-changed")
      signal.throwIfAborted()
      this.#reserve(plan,rows,intent);outstanding=true
      await bounded(signal,()=>{
        requireState(!this.#stopped(plan.id),"stopped")
        dispatched=true
        return adapter.dispatch(structuredClone(intent),{signal})
      })
      return await reconcile(intent)
    }catch(e){
      const reason=limit?.aborted?"deadline":signal?.aborted?"cancelled":errors.get(e)??"unavailable"
      return result(outstanding?"pending":["stopped","cancelled"].includes(reason)?"stopped":"blocked",reason)
    }finally{
      stop?.abort();jobs?.delete(stop)
      if(jobs&&!jobs.size)this.#active.delete(plan.id)
    }
  }
}
