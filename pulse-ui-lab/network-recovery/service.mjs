import {database,listen,transaction} from "./db.mjs"
import {endpoint} from "./wire.mjs"
import assert from "node:assert/strict"
const db=database("service")
db.exec(`CREATE TABLE IF NOT EXISTS control(id INTEGER PRIMARY KEY CHECK(id=1),workspace TEXT,job TEXT,instance TEXT,revision INTEGER,owner TEXT,fence INTEGER,serial INTEGER,clock INTEGER,water INTEGER,amount INTEGER,start INTEGER,skip INTEGER,ttl INTEGER,dedup INTEGER);
CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,lot TEXT,available INTEGER,reserved INTEGER,batch INTEGER,checked INTEGER,approved INTEGER,boxed INTEGER,staged INTEGER,shipped INTEGER);
CREATE TABLE IF NOT EXISTS ledger(step INTEGER PRIMARY KEY,bkey TEXT UNIQUE,attempt INTEGER,state TEXT,body TEXT,settled INTEGER);
CREATE TABLE IF NOT EXISTS business(n INTEGER PRIMARY KEY,item INTEGER,stock0 INTEGER,stock1 INTEGER,afterState TEXT);
CREATE TRIGGER IF NOT EXISTS mutations AFTER UPDATE OF available,reserved,batch,checked,approved,boxed,staged,shipped ON items BEGIN
INSERT INTO business(item,stock0,stock1,afterState) VALUES(OLD.id,OLD.available,NEW.available,json_array(NEW.available,NEW.reserved,NEW.batch,NEW.checked,NEW.approved,NEW.boxed,NEW.staged,NEW.shipped));END;`)
const state=()=>db.prepare("SELECT * FROM control").get(),row=()=>db.prepare("SELECT * FROM items WHERE id=3").get()
const counters=()=>{const v=row();return [v.available,v.reserved,v.batch,v.checked,v.approved,v.boxed,v.staged,v.shipped]}
const log=()=>db.prepare("SELECT * FROM ledger ORDER BY step").all(),same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
const bump=()=>db.exec("UPDATE control SET serial=serial+1")
function target(step){
  const s=state(),m=s.amount,a=s.start,q=s.skip?0:m,r=s.skip?0:1
  return [[a,0,0,0,0,0,0,0],[a-m,m,0,0,0,0,0,0],[a-m,m,1,0,0,0,0,0],[a-m,m,1,q,0,0,0,0],
    [a-m,m,1,q,r,0,0,0],[a-m,0,1,q,r,m,0,0],[a-m,0,1,q,r,0,m,0],[a-m,0,1,q,r,0,0,m],[a-m,0,2,q,r,0,0,m]][step]
}
function read(request){
  const s=state(),entries=log().filter(t=>t.body!==null).map(t=>({...JSON.parse(t.body),state:t.state}))
  return {status:"snapshot",request,version:s.serial,serverTime:s.clock,detailsUntil:s.water||log().some(q=>q.state==="denied")?s.ttl:null,
    dedupUntil:s.water||log().some(q=>q.state==="denied")?s.dedup:null,
    remote:{owner:s.owner,fence:s.fence,workspace:s.workspace,instance:row().lot,revision:s.revision,values:counters(),entries}}
}
function accept(q){
  const s=state(),p=q.packet,k=p.step
  if(s.fence!==q.fence||s.owner!==q.owner)return "fenced"
  if(s.workspace!==q.workspace||p.key!==s.job+"_"+k||p.job!==s.job||p.instance!==row().lot||p.instance!==s.instance||p.revision!==s.revision||
    !Number.isInteger(k)||k<1||k>8||!same(p.before,target(k-1))||!same(p.after,target(k)))return "conflict"
  const prior=db.prepare("SELECT * FROM ledger WHERE step=?").get(k),body=JSON.stringify(p)
  if(prior?.body===body)return "duplicate"
  if(k<=s.water)return prior?"marker":"past_step"
  if(s.clock>=s.ttl||s.water+1!==k||!same(counters(),p.before))return "conflict"
  if(prior?!(prior.state==="denied"&&prior.attempt===1&&p.attempt===2):p.attempt!==1)return "conflict"
  const outcome=refuse?"denied":"accepted";refuse=false
  db.prepare("INSERT OR REPLACE INTO ledger VALUES(?,?,?,?,?,?)").run(k,p.key,p.attempt,outcome,body,outcome==="denied"?s.clock:null);bump()
  return outcome
}
function settle(){
  const s=state(),k=s.water+1,t=db.prepare("SELECT * FROM ledger WHERE step=?").get(k)
  if(!t||t.state!=="accepted")return "idle"
  const v=JSON.parse(t.body);assert.ok(same(counters(),v.before)&&v.instance===row().lot)
  const skip=s.skip&&(k===3||k===4)
  if(!skip){
    const sql=["","available=available-?,reserved=reserved+?","batch=1","checked=reserved","approved=1","boxed=boxed+reserved,reserved=0","staged=staged+boxed,boxed=0","shipped=shipped+staged,staged=0","batch=batch+1"][k]
    db.prepare("UPDATE items SET "+sql+" WHERE id=3").run(...(k===1?[s.amount,s.amount]:[]))
  }
  const result=skip?"skipped":"applied";assert.ok(same(counters(),target(k)))
  db.prepare("UPDATE ledger SET state=?,settled=? WHERE step=?").run(result,s.clock,k);db.prepare("UPDATE control SET serial=serial+1,water=?").run(k)
  return result
}
let refuse=false,defer=false;const history=[]
function execute(q){
  const s=state();if(!s||s.job!==q.job||s.workspace!==q.workspace)throw Error("wrong task")
  if(q.op==="read")return read(q.request)
  let status="invalid"
  if(q.op==="claim"){
    if(q.prior!==s.fence||q.fence!==s.fence+1)status="lost"
    else{db.prepare("UPDATE control SET owner=?,fence=?,serial=serial+1").run(q.owner,q.fence);status="won"}
  }else if(q.op==="deliver"){
    status=accept(q)
    if(status==="accepted"&&!defer)status=settle()
    defer=false
  }
  return {status,request:q.request,version:state().serial}
}
const server=await endpoint(q=>{
  const out=transaction(db,()=>execute(q));history.push({op:q.op,step:q.packet?.step??0,request:q.request,fence:q.fence??0,status:out.status,serial:out.version});return out
})
listen(q=>{
  if(q.action==="port")return server.port
  if(q.action==="history")return history
  if(q.action==="arm"){refuse=!!q.refuse;defer=!!q.defer;return true}
  return transaction(db,()=>{
    if(q.action==="seed"){
      const t=q.spec;assert.ok(!state());db.prepare("INSERT INTO control VALUES(1,?,?,?,1,'none',0,0,0,0,?,?,?,?,?)").run(t.workspace,t.job,t.instance,t.amount,t.initial[0],Number(t.skip),q.ttl.receipt,q.ttl.dedup)
      for(let i=0;i<7;i++)db.prepare("INSERT INTO items VALUES(?,?,?,0,0,0,0,0,0,0)").run(i,i===3?t.instance:"side"+i,i===3?t.initial[0]:50+i);return true
    }
    if(q.action==="settle")return settle()
    if(q.action==="advance"){
      assert.ok(q.clock>=state().clock);db.prepare("UPDATE control SET clock=?,serial=serial+1").run(q.clock)
      const s=state();if(s.clock>=s.ttl)db.exec("UPDATE ledger SET body=NULL WHERE settled IS NOT NULL")
      if(s.clock>=s.dedup)db.exec("DELETE FROM ledger WHERE settled IS NOT NULL");return [log().length,log().filter(v=>v.body).length]
    }
    if(q.action==="alter"){
      if(q.kind==="replaced")db.exec("UPDATE items SET lot='other' WHERE id=3")
      else if(q.kind==="wrong")db.exec("UPDATE ledger SET body=json_set(body,'$.job','other') WHERE step=3")
      else if(q.kind==="drift")db.exec("UPDATE items SET available=available+1 WHERE id=3")
      else throw Error("unsupported condition");bump();return true
    }
    throw Error("unsupported")
  })
},async()=>{await server.close();db.close()})
