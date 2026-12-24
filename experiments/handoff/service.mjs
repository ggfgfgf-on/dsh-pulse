import {DatabaseSync} from "node:sqlite"
import {isDeepStrictEqual} from "node:util"

// A disposable application with its own inbox and journal, independent of the local coordinator.
// This fixture deliberately accepts only its generated workload, not external records or paths.
const scope="fixture-workspace",operation="fixture-handoff",owner=5
const labels=["A","B","C","D"]
function view(name,values){
  return {binding:{instance:name,context:"audit",version:"v1"},revision:10,
    rows:values.map((value,i)=>({key:labels[i],instance:"record-"+i,value}))}
}
export function fixture(){
  const left=view("left-book",["agree","old-b","old-c","old-d"])
  const right=view("right-book",["agree","ready-b","ready-c","ready-d"])
  const target=view("handover",["preserve","empty-b","ready-c","empty-d"])
  left.rows.reverse();target.rows.unshift(target.rows.pop())
  return {scope,operation,owner,tables:{left,right,target}}
}

function expected(done){
  const {tables}=fixture()
  for(const key of ["B","D"].slice(0,done)){
    tables.target.rows.find(r=>r.key===key).value="ready-"+key.toLowerCase()
    tables.target.revision++
  }
  return tables
}
export class FixtureApp {
  #db
  constructor(file){
    const db=this.#db=new DatabaseSync(file)
    db.exec([
      "PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL;",
      "CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY,owner INTEGER NOT NULL,data TEXT NOT NULL) STRICT;",
      "CREATE TABLE IF NOT EXISTS inbox(step INTEGER,attempt INTEGER,intent TEXT NOT NULL,",
      "state TEXT NOT NULL,receipt TEXT,PRIMARY KEY(step,attempt)) STRICT;",
      "CREATE UNIQUE INDEX IF NOT EXISTS applied_once ON inbox(step) WHERE state='applied';",
    ].join(" "))
    db.prepare("INSERT OR IGNORE INTO records VALUES(1,?,?)").run(owner,JSON.stringify(expected(0)))
  }
  close(){this.#db.close()}
  #atomic(work){
    this.#db.exec("BEGIN IMMEDIATE")
    try{const result=work();this.#db.exec("COMMIT");return result}
    catch(e){this.#db.exec("ROLLBACK");throw e}
  }
  read(){
    const row=this.#db.prepare("SELECT owner,data FROM records WHERE id=1").get()
    return {owner:row.owner,tables:JSON.parse(row.data)}
  }
  takeover(){this.#db.exec("UPDATE records SET owner=owner+1 WHERE id=1")}
  counts(){
    const all=this.#db.prepare("SELECT state FROM inbox").all()
    const count=state=>all.filter(r=>r.state===state).length
    return {attempts:all.length,writes:count("applied"),queued:count("pending"),refused:count("refused")}
  }
  #canApply(intent){
    const {step,attempt}=intent,now=this.read(),prior=expected(step-1)
    if(![1,2].includes(step)||![1,2].includes(attempt))return false
    const key=step===1?"B":"D",row=prior.target.rows.find(v=>v.key===key)
    return now.owner===owner&&isDeepStrictEqual(now.tables,prior)&&isDeepStrictEqual(intent,{
      scope,operation,owner,step,attempt,binding:prior.target.binding,revision:prior.target.revision,
      key,instance:row.instance,before:row.value,wanted:"ready-"+key.toLowerCase(),
    })
  }
  enqueue(intent){
    return this.#atomic(()=>{
      const {step,attempt}=intent,previous=this.#db.prepare("SELECT * FROM inbox WHERE step=? ORDER BY attempt DESC LIMIT 1").get(step)
      if(previous&&attempt===previous.attempt){
        if(!isDeepStrictEqual(intent,JSON.parse(previous.intent)))throw Error("conflicting request")
        return false
      }
      if(!this.#canApply(intent)||(previous?previous.state!=="refused"||attempt!==previous.attempt+1:attempt!==1))
        throw Error("changed application state")
      this.#db.prepare("INSERT INTO inbox VALUES(?,?,?,'pending',NULL)").run(step,attempt,JSON.stringify(intent))
      return true
    })
  }
  // The version/owner fence runs when the queued write actually reaches the application.
  settle(step,attempt=1,refuse=false){
    return this.#atomic(()=>{
      const stored=this.#db.prepare("SELECT * FROM inbox WHERE step=? AND attempt=?").get(step,attempt)
      if(stored?.state!=="pending")return false
      const intent=JSON.parse(stored.intent),changed=!refuse&&this.#canApply(intent)
      if(changed){
        const {tables}=this.read()
        tables.target.rows.find(r=>r.key===intent.key).value=intent.wanted
        tables.target.revision++
        this.#db.prepare("UPDATE records SET data=? WHERE id=1").run(JSON.stringify(tables))
      }
      const state=changed?"applied":"refused"
      const receipt={...intent,state,changes:changed?1:0,observed:changed?intent.wanted:intent.before,
        afterRevision:intent.revision+(changed?1:0)}
      this.#db.prepare("UPDATE inbox SET state=?,receipt=? WHERE step=? AND attempt=?").run(state,JSON.stringify(receipt),step,attempt)
      return changed
    })
  }
  dispatch(intent){
    if(this.enqueue(intent))this.settle(intent.step,intent.attempt)
  }
  resolve(query){
    if(query.scope!==scope||query.operation!==operation)return null
    const row=this.#db.prepare("SELECT receipt FROM inbox WHERE step=? AND attempt=?").get(query.step,query.attempt)
    return row?.receipt?{...JSON.parse(row.receipt),challenge:query.challenge}:null
  }
}
