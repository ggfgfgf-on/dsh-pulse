import {createHash} from "node:crypto"
import {DatabaseSync} from "node:sqlite"
import {HandoffLedger} from "./handoff-ledger.js"
import {inspectHandoff,planHandoff} from "./handoff.js"

const digest=tuple=>createHash("sha256").update(JSON.stringify(tuple)).digest("hex")
const block=(reason,total=0)=>({status:"blocked",reason,completed:0,total,dispatched:false})

// An intent is the lock. The guard and existing ledger share one SQLite file so a
// crash cannot leave a gap between the reservation and its protection. A refreshed
// binding version or a new owner must not turn a pending document into a new one.
export class SaveGuard {
  #ledger;#db
  constructor(file,options){
    this.#ledger=new HandoffLedger(file,options)
    try{
      const db=this.#db=new DatabaseSync(file)
      db.exec([
        "PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL;",
        "CREATE TABLE IF NOT EXISTS save_target(id TEXT PRIMARY KEY, document TEXT NOT NULL) STRICT;",
        "CREATE INDEX IF NOT EXISTS save_document ON save_target(document);",
        "CREATE INDEX IF NOT EXISTS save_unresolved ON handoff_intent(id) WHERE state='intent';",
        // BEGIN IMMEDIATE in HandoffLedger serializes this last check with competing writers.
        "CREATE TRIGGER IF NOT EXISTS save_guard_reserve BEFORE INSERT ON handoff_intent BEGIN",
        "SELECT RAISE(ABORT,'missing binding') WHERE NOT EXISTS (SELECT 1 FROM save_target WHERE id=NEW.id);",
        "SELECT RAISE(ABORT,'unbound legacy intent') WHERE EXISTS (SELECT 1 FROM handoff_intent i",
        " LEFT JOIN save_target t ON t.id=i.id WHERE i.state='intent' AND t.id IS NULL);",
        "SELECT RAISE(ABORT,'unsettled document') WHERE EXISTS (SELECT 1 FROM handoff_intent i",
        " JOIN save_target t ON t.id=i.id JOIN save_target n ON n.document=t.document",
        " WHERE i.state='intent' AND n.id=NEW.id); END;",
      ].join(" "))
    }catch(error){this.close();throw error}
  }
  close(){
    this.#ledger?.close();this.#db?.close();this.#db=null
  }
  stop(identity){this.#ledger.stop(identity)}
  requestStop(job){return this.#ledger.acknowledgeStop(job,"request")}
  inspectStop(job){return this.#ledger.acknowledgeStop(job,"inspect")}
  retryStop(job){return this.#ledger.acknowledgeStop(job,"retry")}
  #conflict(id,document){
    const db=this.#db
    if(db.prepare("SELECT 1 FROM handoff_intent i LEFT JOIN save_target t ON i.id=t.id WHERE i.state='intent' AND t.id IS NULL LIMIT 1").get())return "unknown-intent"
    const registered=db.prepare("SELECT document FROM save_target WHERE id=?").get(id)
    if(registered&&registered.document!==document)return "document-changed"
    if(db.prepare("SELECT 1 FROM save_target t JOIN handoff_intent i ON i.id=t.id WHERE t.document=? AND t.id<>? AND i.state='intent' LIMIT 1").get(document,id))return "document-pending"
    return null
  }
  #register(id,document){
    const db=this.#db
    db.exec("BEGIN IMMEDIATE")
    try{
      const reason=this.#conflict(id,document)
      if(!reason)db.prepare("INSERT OR IGNORE INTO save_target(id,document) VALUES(?,?)").run(id,document)
      db.exec("COMMIT")
      return reason
    }catch(error){db.exec("ROLLBACK");throw error}
  }
  // Recovery cannot approve a following step, even if the caller passes an approval function.
  recover({scope,operation,owner,tables,adapter,signal}){
    return this.#check({scope,operation,owner,tables,adapter,signal},true)
  }
  run(request){return this.#check(request,false)}
  async #check({scope,operation,owner,tables,adapter,approve,signal},recoverOnly){
    if(!this.#db)return block("closed")
    if(signal?.aborted)return block("cancelled")
    if(typeof scope!=="string"||!scope.trim()||scope.length>1024||typeof operation!=="string"||
       !/^[A-Za-z0-9_.:-]{1,80}$/.test(operation)||operation.startsWith("local:")||
       !Number.isSafeInteger(owner)||owner<0)return block("invalid-job")
    let snapshot,total
    try{
      snapshot=inspectHandoff(tables);total=planHandoff(snapshot).changes.length
    }catch{return block("invalid-plan")}
    // Operation ids use exactly HandoffLedger's keyOf convention. Only digests persist.
    const id=digest([scope,operation]),document=digest([scope,snapshot.target.binding.instance])
    try{
      const reason=recoverOnly?this.#conflict(id,document):this.#register(id,document)
      if(reason)return block(reason,total)
      if(recoverOnly&&!this.#db.prepare("SELECT 1 FROM handoff_intent WHERE id=? LIMIT 1").get(id))return block("no-intent",total)
      const check=typeof approve==="function"?async(intent,context)=>{
        if(this.#conflict(id,document))return false
        return await approve(intent,context)===true&&!this.#conflict(id,document)
      }:undefined
      const result=await this.#ledger.run({scope,operation,owner,tables:snapshot,adapter,signal,approve:check})
      if(this.#db&&!result.dispatched&&result.status!=="pending"){
        const conflict=this.#conflict(id,document)
        if(conflict)return block(conflict,total)
      }
      return result
    }catch{return block("storage-unavailable",total)}
  }
}
