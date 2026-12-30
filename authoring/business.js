import {randomUUID,createHash} from "node:crypto"
import {isDeepStrictEqual as equal} from "node:util"
import {inspectHandoff,planHandoff} from "./handoff.js"
export {SaveGuard} from "./save-guard.js"
export {FlowReview} from "./flow.js"

const fingerprint=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex")
const proofOf=i=>fingerprint([i.scope,i.operation,i.owner,i.step,i.attempt,i.binding.instance,i.binding.version,i.binding.context,i.revision,i.key,i.instance,i.before,i.wanted])
const keyOf=({scope,operation,step,attempt})=>{
  if(![scope,operation].every(s=>typeof s==="string"&&s.trim()&&s.length<=1024)||!Number.isSafeInteger(step)||step<1||step>32||![1,2].includes(attempt))throw Error("invalid request")
  return createHash("sha256").update(JSON.stringify([scope,operation,step,attempt])).digest("hex")
}
const opKey=({scope,operation})=>keyOf({scope,operation,step:1,attempt:1})
const good=s=>Number.isSafeInteger(s)&&s>=0
function assert(ok){if(!ok)throw Error("business state mismatch")}

// The business application owns this database. Its synchronous read and apply
// callbacks use this very connection, never a remote request or separate commit.
export class BusinessJournal {
  #db;#read;#write;#now
  constructor(db,{read,apply,now=Date.now}){
    assert(typeof read==="function"&&typeof apply==="function"&&typeof now==="function")
    this.#db=db;this.#read=read;this.#write=apply;this.#now=now
    db.exec(["PRAGMA busy_timeout=2000;PRAGMA synchronous=FULL;",
      "CREATE TABLE IF NOT EXISTS pulse_journal(request TEXT PRIMARY KEY,operation TEXT NOT NULL,ticket TEXT UNIQUE NOT NULL,issued INTEGER NOT NULL,deadline INTEGER NOT NULL,intent TEXT,proof TEXT NOT NULL,snapshot TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('queued','applied','refused'))) STRICT;",
      "CREATE TABLE IF NOT EXISTS pulse_service(id INTEGER PRIMARY KEY CHECK(id=1),journal TEXT NOT NULL) STRICT;",
      "CREATE TABLE IF NOT EXISTS pulse_plan(operation TEXT PRIMARY KEY,signature TEXT NOT NULL) STRICT;",
      "CREATE TABLE IF NOT EXISTS pulse_cancelled(operation TEXT PRIMARY KEY) STRICT;",
      "CREATE TABLE IF NOT EXISTS pulse_watermark(id INTEGER PRIMARY KEY,at INTEGER NOT NULL) STRICT;"].join(" "))
    db.prepare("INSERT OR IGNORE INTO pulse_service VALUES(1,?)").run(randomUUID())
  }
  #atomic(fn){
    const db=this.#db;db.exec("BEGIN IMMEDIATE")
    try{const result=fn();db.exec("COMMIT");return result}
    catch(e){db.exec("ROLLBACK");throw e}
  }
  #stamp(){
    const now=this.#now();assert(good(now))
    const last=this.#db.prepare("SELECT at FROM pulse_watermark WHERE id=1").get()
    assert(!last||last.at<=now)
    this.#db.prepare("INSERT INTO pulse_watermark VALUES(1,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at").run(now)
    return now
  }
  #current(){
    const {owner,tables}=this.#read(this.#db);assert(good(owner))
    return {owner,tables:inspectHandoff(tables)}
  }
  #stopped(key){return !!this.#db.prepare("SELECT 1 FROM pulse_cancelled WHERE operation=?").get(key)}
  // Bind cancellation to one application store and the exact reviewed plan.
  // A missing operation row is never taken as evidence that a write failed.
  #pin(operation,signature){
    const prior=this.#db.prepare("SELECT signature FROM pulse_plan WHERE operation=?").get(operation)
    if(prior){assert(prior.signature===signature);return}
    assert(!this.#db.prepare("SELECT 1 FROM pulse_journal WHERE operation=? LIMIT 1").get(operation))
    this.#db.prepare("INSERT INTO pulse_plan VALUES(?,?)").run(operation,signature)
  }
  #fence(key){
    this.#db.prepare("INSERT OR IGNORE INTO pulse_cancelled VALUES(?)").run(key)
    return this.#db.prepare("UPDATE pulse_journal SET intent=NULL,state='refused' WHERE operation=? AND state='queued'").run(key).changes
  }
  cancel(job){return this.#atomic(()=>this.#fence(opKey(job)))}
  // Capture a snapshot for the whole application view, not just the changed cell.
  adapter(job,{queueOnly=false,ttlMs=15000}={}){
    const {scope,operation,owner}=job,base=inspectHandoff(job.tables),changes=planHandoff(base).changes
    assert(good(owner)&&good(ttlMs)&&ttlMs>0&&ttlMs<=60000)
    assert(changes.length<=32&&good(base.target.revision+changes.length))
    const journal=this.#db.prepare("SELECT journal FROM pulse_service WHERE id=1").get().journal
    const signature=fingerprint([fingerprint([scope,operation]),owner,base]),key=opKey({scope,operation})
    const fence=(q,write)=>{
      q.signal?.throwIfAborted()
      assert(q.scope===scope&&q.operation===operation&&q.journal===journal&&q.signature===signature)
      assert(typeof q.challenge==="string"&&q.challenge.length===36)
      return this.#atomic(()=>{
        assert(this.#db.prepare("SELECT journal FROM pulse_service WHERE id=1").get()?.journal===journal)
        if(write){this.#pin(key,signature);q.signal?.throwIfAborted();this.#fence(key)}
        const plan=this.#db.prepare("SELECT signature FROM pulse_plan WHERE operation=?").get(key)
        if(!plan||!this.#stopped(key))return null
        assert(plan.signature===signature)
        return {journal,signature,challenge:q.challenge,state:"fenced"}
      })
    }
    const expected=step=>{
      assert(step<=changes.length);const tables=structuredClone(base)
      for(const change of changes.slice(0,step-1)){
        tables.target.rows.find(row=>row.key===change.key).value=change.wanted;tables.target.revision++
      }
      return {owner,tables}
    }
    const intentOf=({step,attempt})=>({scope,operation,owner,binding:base.target.binding,revision:base.target.revision+step-1,step,attempt,...changes[step-1]})
    const read=({signal}={})=>{signal?.throwIfAborted();return this.#current()}
    const dispatch=(intent,{signal}={})=>{
      signal?.throwIfAborted();const request=keyOf(intent),op=opKey(intent)
      assert(equal(intent,intentOf(intent)))
      const ticket=this.#atomic(()=>{
        this.#pin(op,signature)
        const prior=this.#db.prepare("SELECT ticket,proof FROM pulse_journal WHERE request=?").get(request)
        if(prior){assert(prior.proof===proofOf(intent));return prior.ticket}
        const snapshot=expected(intent.step),now=this.#stamp()
        assert(good(now+ttlMs))
        assert(!this.#stopped(op)&&equal(snapshot,this.#current()))
        if(intent.attempt===2){
          const first=this.#lookup({...intent,attempt:1})
          assert(first?.state==="refused"&&first.proof===proofOf({...intent,attempt:1}))
        }
        if(intent.step>1){
          const prev={...intent,step:intent.step-1,attempt:1}
          const second=this.#lookup({...prev,attempt:2}),row=second??this.#lookup(prev)
          assert(row?.state==="applied"&&row.proof===proofOf(intentOf({...prev,attempt:second?2:1})))
        }
        const id=randomUUID();signal?.throwIfAborted()
        this.#db.prepare("INSERT INTO pulse_journal VALUES(?,?,?,?,?,?,?,?,'queued')").run(request,op,id,now,now+ttlMs,JSON.stringify(intent),proofOf(intent),fingerprint(snapshot))
        return id
      })
      if(!queueOnly)this.settle(ticket,{signal})
      return ticket
    }
    const resolve=query=>{
      query.signal?.throwIfAborted()
      if(query.scope!==scope||query.operation!==operation)return null
      const row=this.#lookup(query);if(!row||row.state==="queued")return null
      const intent=intentOf(query),state=row.state,applied=state==="applied"
      assert(row.proof===proofOf(intent))
      return {...intent,state,changes:applied?1:0,observed:applied?intent.wanted:intent.before,afterRevision:intent.revision+(applied?1:0),challenge:query.challenge}
    }
    // One SQLite statement gives the whole plan the same snapshot. No pin,
    // clock update, business write or settlement is performed by this query.
    const inspectReceipts=({signal}={})=>{
      signal?.throwIfAborted()
      const snapshot=this.#db.prepare([
        "SELECT s.journal,p.signature,j.request,j.proof,j.state,c.operation AS stopped",
        "FROM pulse_service s LEFT JOIN pulse_plan p ON p.operation=?",
        "LEFT JOIN pulse_journal j ON j.operation=? LEFT JOIN pulse_cancelled c ON c.operation=?",
        "WHERE s.id=1 LIMIT 65"
      ].join(" ")).all(key,key,key)
      assert(snapshot.length>0&&snapshot.length<=64)
      const rows=new Map()
      for(const row of snapshot){
        assert(row.journal===journal&&(row.signature===null||row.signature===signature))
        if(row.request===null)continue
        assert(row.signature===signature&&!rows.has(row.request));rows.set(row.request,row)
      }
      let applied=0,blocked=false
      const steps=changes.map((_,index)=>{
        const step=index+1,find=attempt=>{
          const intent=intentOf({step,attempt}),id=keyOf(intent),row=rows.get(id)
          if(!row)return null
          assert(!blocked&&row.proof===proofOf(intent));rows.delete(id);return row.state
        }
        const first=find(1),second=find(2)
        assert(second===null||first==="refused")
        const state=second??first??"unknown"
        if(state==="applied")applied++;else blocked=true
        return {step,observations:Number(!!first)+Number(!!second),state,mayReplay:false}
      })
      assert(!rows.size);signal?.throwIfAborted()
      return {steps,applied,firstUnresolved:steps.find(r=>r.state!=="applied")?.step??null,
        fenced:snapshot[0].stopped!==null,allReceipted:steps.length>0&&applied===steps.length,
        currentValuesVerified:false,dispatched:false,mayReplay:false}
    }
    // Pin the application view and the original receipts to one read transaction.
    // Only status and counts leave this adapter; no rows, keys or tickets.
    const reconcile=({signal}={})=>{
      signal?.throwIfAborted()
      const db=this.#db;db.exec("BEGIN DEFERRED")
      try{
        const receipts=inspectReceipts({signal}),live=this.#current()
        const snapshot=structuredClone(base)
        for(const change of changes.slice(0,receipts.applied)){
          snapshot.target.rows.find(r=>r.key===change.key).value=change.wanted
          snapshot.target.revision++
        }
        const issue=owner!==live.owner?"owner-changed":
          !equal(live.tables.left,base.left)||!equal(live.tables.right,base.right)?"source-changed":
          !equal(live.tables.target.binding,base.target.binding)?"binding-changed":
          live.tables.target.revision!==snapshot.target.revision?"revision-changed":
          !equal(live.tables.target.rows,snapshot.target.rows)?"row-changed":null
        signal?.throwIfAborted()
        db.exec("COMMIT")
        return {...receipts,issue,observedPrefix:!issue,
          currentValuesVerified:receipts.allReceipted&&!issue,
          next:issue?"inspect-change":!receipts.allReceipted?"review-original":"inspect-result"}
      }catch(error){db.exec("ROLLBACK");throw error}
    }
    return {read,dispatch,resolve,inspectReceipts,reconcile,journal,signature,requestStop:q=>fence(q,true),inspectStop:q=>fence(q,false)}
  }
  #lookup(k){return this.#db.prepare("SELECT * FROM pulse_journal WHERE request=?").get(keyOf(k))}
  receipt(key){
    const row=this.#lookup(key);if(!row)return null
    return {ticket:row.ticket,state:row.state,issued:row.issued,deadline:row.deadline}
  }
  settle(ticket,{signal}={}){
    return this.#atomic(()=>{
      const row=this.#db.prepare("SELECT * FROM pulse_journal WHERE ticket=?").get(ticket);assert(row)
      if(row.state!=="queued")return row.state
      const before=this.#current(),intent=JSON.parse(row.intent),now=this.#stamp()
      assert(proofOf(intent)===row.proof&&keyOf(intent)===row.request&&opKey(intent)===row.operation)
      let state="refused"
      if(!signal?.aborted&&!this.#stopped(row.operation)&&now>=row.issued&&now<row.deadline&&fingerprint(before)===row.snapshot){
        const accepted=this.#write(this.#db,structuredClone(intent),ticket)
        assert(typeof accepted==="boolean")
        if(accepted){
          before.tables.target.rows.find(r=>r.key===intent.key).value=intent.wanted
          before.tables.target.revision++;state="applied"
        }
        assert(equal(before,this.#current())&&this.#stamp()<row.deadline);signal?.throwIfAborted()
      }
      const result=this.#db.prepare("UPDATE pulse_journal SET intent=NULL,state=? WHERE ticket=? AND state='queued'").run(state,ticket)
      assert(result.changes===1);return state
    })
  }
}
