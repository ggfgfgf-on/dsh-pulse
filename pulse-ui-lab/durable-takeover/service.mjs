// The inventory service owns its business key, fencing counter, non-idempotent delta and receipts.
import assert from "node:assert/strict"
import {database,transaction,listen} from "./db.mjs"
const db=database("service")
db.exec(`CREATE TABLE IF NOT EXISTS catalog(id INTEGER PRIMARY KEY,instance TEXT,qty INTEGER,held INTEGER,checked INTEGER,moved INTEGER,finished INTEGER);
  CREATE TABLE IF NOT EXISTS source(ws TEXT,job TEXT,revision INTEGER,instance TEXT,owner TEXT,fence INTEGER,qty INTEGER,amount INTEGER,skip INTEGER);
  CREATE TABLE IF NOT EXISTS operations(bkey TEXT PRIMARY KEY, step INTEGER UNIQUE,attempt INTEGER,fence INTEGER,body TEXT,state TEXT);
  CREATE TABLE IF NOT EXISTS receipts(bkey TEXT PRIMARY KEY REFERENCES operations(bkey),payload TEXT);
  CREATE TABLE IF NOT EXISTS journal(n INTEGER PRIMARY KEY,id INTEGER,oldQty INTEGER,newQty INTEGER,oldHeld INTEGER,newHeld INTEGER,oldChecked INTEGER,newChecked INTEGER,oldMoved INTEGER,newMoved INTEGER,oldFinished INTEGER,newFinished INTEGER);
  CREATE TRIGGER IF NOT EXISTS effects AFTER UPDATE OF qty,held,checked,moved,finished ON catalog BEGIN
    INSERT INTO journal(id,oldQty,newQty,oldHeld,newHeld,oldChecked,newChecked,oldMoved,newMoved,oldFinished,newFinished)
    VALUES(OLD.id,OLD.qty,NEW.qty,OLD.held,NEW.held,OLD.checked,NEW.checked,OLD.moved,NEW.moved,OLD.finished,NEW.finished);END;`)
const meta=()=>db.prepare("SELECT * FROM source").get()
const row=()=>db.prepare("SELECT * FROM catalog WHERE id=2").get()
const values=()=>{const v=row();return [v.qty,v.held,v.checked,v.moved,v.finished]}
const all=()=>db.prepare("SELECT * FROM operations ORDER BY step").all()
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>b[i]===v)
const valid=(s,q)=>s.owner===q.owner&&s.fence===q.fence
const operation=key=>db.prepare("SELECT * FROM operations WHERE bkey=?").get(key)
function approved(s,step){
  const x=s.qty,y=s.amount,z=s.skip?0:y
  return [[x,0,0,0,0],[x-y,y,0,0,0],[x-y,y,z,0,0],[x-y,0,z,y,0],[x-y,0,0,y,1]][step]
}
function read(){
  const s=meta();return {workspace:s.ws,owner:s.owner,fence:s.fence,revision:s.revision,instance:row().instance,values:values(),
    entries:all().map(v=>{const p=db.prepare("SELECT payload FROM receipts WHERE bkey=?").get(v.bkey)
      return p?JSON.parse(p.payload):{...JSON.parse(v.body),state:["applied","skipped"].includes(v.state)?"no_proof":v.state}})}
}
function accept(q){
  const s=meta(),v=q.packet,k=v.step
  if(!valid(s,q))return "fenced"
  if(k<1||k>4||v.key!==s.job+"_"+k||q.workspace!==s.ws||v.instance!==s.instance||v.job!==s.job||v.revision!==s.revision||
    !equal(v.before,approved(s,k-1))||!equal(v.after,approved(s,k)))return "conflict"
  const stored=operation(v.key),body=JSON.stringify(v)
  if(stored&&stored.body===body)return "duplicate"
  const retry=stored?.state==="denied"&&stored.attempt===1&&v.attempt===2
  if(stored&&!retry||!stored&&v.attempt!==1)return "conflict"
  if(row().instance!==s.instance||!equal(v.before,values())||all().filter(a=>a.state==="applied"||a.state==="skipped").length!==k-1)return "conflict"
  const state=q.refuse?"denied":"accepted"
  if(retry)db.prepare("UPDATE operations SET attempt=2,fence=?,body=?,state=? WHERE bkey=?").run(s.fence,body,state,v.key)
  else db.prepare("INSERT INTO operations VALUES(?,?,?,?,?,?)").run(v.key,k,1,s.fence,body,state)
  return state
}
function post(key,hold=false){
  // A request accepted under an older lease can still settle independently.
  db.exec("BEGIN IMMEDIATE")
  try{
    const s=meta(),op=operation(key),q=JSON.parse(op.body)
    if(op.state!=="accepted"){db.exec("ROLLBACK");return "already_handled"}
    assert.ok(row().instance===q.instance&&equal(values(),q.before))
    const noop=op.step===2&&s.skip===1
    if(!noop){
      const query=[null,"qty=qty-?,held=held+?","checked=held","moved=moved+held,held=0","checked=0,finished=finished+1"][op.step]
      db.prepare("UPDATE catalog SET "+query+" WHERE id=2").run(...(op.step===1?[s.amount,s.amount]:[]))
    }
    assert.ok(equal(q.after,values()))
    if(hold)return {uncommitted:true,step:op.step,inside:values()}
    const state=noop?"skipped":"applied"
    db.prepare("UPDATE operations SET state=? WHERE bkey=?").run(state,key)
    db.prepare("INSERT INTO receipts VALUES(?,?)").run(key,JSON.stringify({...q,state}))
    db.exec("COMMIT");return state
  }catch(error){db.exec("ROLLBACK");throw error}
}
function main(q){
  if(q.action==="init")return transaction(db,()=>{
    assert.ok(!meta());const {workspace,job,instance,initial,amount,skip}=q.spec
    db.prepare("INSERT INTO source VALUES(?,?,1,?,'none',0,?,?,?)").run(workspace,job,instance,initial[0],amount,Number(skip))
    for(let i=0;i<6;i++)db.prepare("INSERT INTO catalog VALUES(?,?,?,0,0,0,0)").run(i,i===2?instance:"旁路"+i,i===2?initial[0]:40+i)
    return read()
  })
  if(q.action==="fence")return transaction(db,()=>{
    const s=meta();if(s.ws!==q.workspace||s.job!==q.job||s.fence>=q.fence)return "lost"
    db.prepare("UPDATE source SET owner=?,fence=?").run(q.owner,q.fence);return "won"
  })
  if(q.action==="accept")return transaction(db,()=>accept(q))
  if(q.action==="post")return post(q.key,!!q.hold)
  if(q.action==="read")return read()
  if(q.action==="fault")return transaction(db,()=>{
    if(q.type==="missing")db.prepare("DELETE FROM receipts WHERE bkey=?").run(q.key)
    else if(q.type==="wrong")db.prepare("UPDATE receipts SET payload=json_set(payload,'$.instance','other') WHERE bkey=?").run(q.key)
    else if(q.type==="fork")db.prepare("UPDATE receipts SET payload=json_set(payload,'$.step',7) WHERE bkey=?").run(meta().job+"_2")
    else if(q.type==="drift")db.exec("UPDATE catalog SET held=held+2 WHERE id=2")
    else if(q.type==="changed")db.exec("UPDATE catalog SET instance='other' WHERE id=2")
    else if(q.type==="cross")db.exec("UPDATE source SET ws='wrong'")
    else if(q.type==="rollback")db.exec("UPDATE source SET revision=2")
    else throw Error("unsupported injection")
    return true
  })
  throw Error("operation not supported")
}
listen(main,()=>db.close())
