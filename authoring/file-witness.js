import {createHash,randomUUID} from "node:crypto"
import {lstatSync,realpathSync} from "node:fs"
import {join} from "node:path"
import {DatabaseSync} from "node:sqlite"
import {isDeepStrictEqual as equal} from "node:util"
import {z} from "zod"

const tag=z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/)
const natural=z.number().int().nonnegative().safe()
const text=z.string().max(160).refine(s=>!/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(s))
const intent=z.strictObject({scope:tag,operation:tag,owner:natural,step:natural.min(1).max(32),attempt:natural.min(1).max(2),
  binding:z.strictObject({instance:tag,version:tag,context:tag}),revision:natural.max(Number.MAX_SAFE_INTEGER-1),
  key:tag,instance:tag,before:text,wanted:text})
const digest=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex")
const fail=reason=>{throw Object.assign(Error("Document journal: "+reason),{code:reason})}
function requireState(ok,reason){if(!ok)fail(reason)}
function parse(raw){
  const r=intent.safeParse(raw)
  requireState(r.success&&r.data.before!==r.data.wanted,"invalid-intent")
  return r.data
}
const key=i=>digest([i.scope,i.operation,i.step,i.attempt])
const receipt=i=>({...i,state:"applied",changes:1,observed:i.wanted,afterRevision:i.revision+1})

// Private host directory only. The caller owns the file operation and must fence
// competing writers. A filename or matching value alone is never a file identity.
export class FileWitness {
  #root;#db;#tickets=new WeakMap()
  constructor(directory,{storage=directory}={}){
    this.#root=realpathSync.native(directory)
    const db=this.#db=new DatabaseSync(join(realpathSync.native(storage),"document-witness.sqlite"))
    try{
      db.exec(`PRAGMA synchronous=FULL; PRAGMA busy_timeout=2000;
        CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, physical TEXT UNIQUE NOT NULL, owner INTEGER NOT NULL, rev INTEGER NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS filenames (name TEXT PRIMARY KEY, doc TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS retired (physical TEXT PRIMARY KEY) STRICT;
        CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, doc TEXT NOT NULL, plan TEXT NOT NULL,
          state TEXT NOT NULL CHECK(state IN ('accepted','saved','published')), proof TEXT,
          CHECK((state='accepted')=(proof IS NULL))) STRICT;
        CREATE UNIQUE INDEX IF NOT EXISTS held ON entries(doc) WHERE state<>'published';`)
    }catch(error){db.close();throw error}
  }
  close(){this.#db?.close();this.#db=null;this.#tickets=new WeakMap()}
  #write(f){
    const db=this.#db;db.exec("BEGIN IMMEDIATE")
    try{const result=f(db);db.exec("COMMIT");return result}
    catch(error){db.exec("ROLLBACK");throw error}
  }
  #file(name){
    requireState(typeof name==="string"&&/^[a-zA-Z0-9_-]{1,100}[.](xlsx|docx)$/i.test(name),"invalid-name")
    let s
    try{s=lstatSync(join(this.#root,name),{bigint:true})}catch{fail("file-unavailable")}
    requireState(s.isFile()&&!s.isSymbolicLink()&&s.ino>0n&&s.birthtimeNs>0n,"not-regular")
    return {name:digest(name.toLowerCase()),physical:digest([String(s.dev),String(s.ino),String(s.birthtimeNs)])}
  }
  #identify(db,name,enroll){
    const file=this.#file(name)
    const seen=db.prepare("SELECT doc FROM filenames WHERE name=?").get(file.name)
    let doc=db.prepare("SELECT * FROM documents WHERE physical=?").get(file.physical)
    if(seen&&seen.doc!==doc?.id)fail("path-replaced")
    if(!doc){
      requireState(!db.prepare("SELECT 1 FROM retired WHERE physical=?").get(file.physical),"retired-file")
      requireState(enroll,"unrecognized-file")
      // A local save may replace the inode before recording its response. Do not
      // admit an unknown file as a new document while that transition is unresolved.
      requireState(!db.prepare("SELECT 1 FROM entries WHERE state='accepted' LIMIT 1").get(),"unsealed-save")
      doc={id:randomUUID(),owner:enroll.owner,rev:enroll.revision,physical:file.physical}
      db.prepare("INSERT INTO documents VALUES(?,?,?,?)").run(doc.id,doc.physical,doc.owner,doc.rev)
    }
    if(!seen)db.prepare("INSERT INTO filenames VALUES(?,?)").run(file.name,doc.id)
    return {instance:doc.id,owner:doc.owner,revision:doc.rev}
  }
  enroll(name,{owner,revision}){
    requireState(natural.safeParse(owner).success&&natural.safeParse(revision).success,"invalid-binding")
    return this.#write(db=>this.#identify(db,name,{owner,revision}))
  }
  identify(name){return this.#write(db=>this.#identify(db,name,null))}
  takeOver(instance,previousOwner){
    requireState(natural.safeParse(previousOwner).success&&Number.isSafeInteger(previousOwner+1),"invalid-owner")
    this.#write(db=>requireState(db.prepare("UPDATE documents SET owner=owner+1 WHERE id=? AND owner=?").run(instance,previousOwner).changes===1,"owner-changed"))
  }
  reserve(name,request){
    const i=parse(request),ticket=Object.freeze({})
    this.#write(db=>{
      const doc=this.#identify(db,name,null)
      requireState(doc.instance===i.binding.instance&&doc.owner===i.owner&&doc.revision===i.revision,"binding-changed")
      requireState(!db.prepare("SELECT 1 FROM entries WHERE id=? OR (doc=? AND state<>'published')").get(key(i),doc.instance),"already-reserved")
      db.prepare("INSERT INTO entries VALUES(?,?,?,'accepted',NULL)").run(key(i),doc.instance,digest(i))
    })
    this.#tickets.set(ticket,{name,i});return ticket
  }
  // Trusted adapter callback only. The ticket is deliberately non-serializable;
  // restart may publish a sealed outcome, never reconstruct it from current cells.
  seal(ticket,original){
    const pair=this.#tickets.get(ticket);requireState(pair,"expired-ticket")
    this.#tickets.delete(ticket)
    const {name,i}=pair,expected=receipt(i)
    requireState(equal(original,expected),"wrong-receipt")
    this.#write(db=>{
      const fresh=this.#file(name),record=db.prepare("SELECT * FROM documents WHERE id=?").get(i.binding.instance)
      requireState(record&&record.owner===i.owner&&record.rev===i.revision,"binding-changed")
      if(record.physical!==fresh.physical){
        requireState(!db.prepare("SELECT 1 FROM documents WHERE physical=? UNION ALL SELECT 1 FROM retired WHERE physical=?").get(fresh.physical,fresh.physical),"file-conflict")
        db.prepare("INSERT INTO retired VALUES(?)").run(record.physical)
      }
      db.prepare("UPDATE documents SET physical=?,rev=rev+1 WHERE id=?").run(fresh.physical,record.id)
      const updated=db.prepare("UPDATE entries SET state='saved',proof=? WHERE id=? AND plan=? AND doc=? AND state='accepted'")
        .run(digest(expected),key(i),digest(i),record.id)
      requireState(updated.changes===1,"intent-changed")
    })
  }
  #verify(db,name,i){
    const doc=this.#identify(db,name,null)
    requireState(doc.instance===i.binding.instance&&doc.owner===i.owner,"binding-changed")
    const found=db.prepare("SELECT * FROM entries WHERE id=?").get(key(i))
    requireState(found&&found.doc===doc.instance&&found.plan===digest(i),"intent-changed")
    if(found.state!=="accepted")requireState(found.proof===digest(receipt(i))&&doc.revision>i.revision,"proof-mismatch")
    return found.state
  }
  publish(name,request){
    const i=parse(request)
    return this.#write(db=>{
      const state=this.#verify(db,name,i)
      if(state==="accepted")return false
      if(state==="saved")db.prepare("UPDATE entries SET state='published' WHERE id=?").run(key(i))
      return true
    })
  }
  resolve(name,request,query){
    const i=parse(request)
    requireState(key(query)===key(i)&&z.string().uuid().safeParse(query.challenge).success,"wrong-query")
    return this.#write(db=>this.#verify(db,name,i)==="published"?{...receipt(i),challenge:query.challenge}:null)
  }
}
