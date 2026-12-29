import assert from "node:assert/strict"
import {DatabaseSync} from "node:sqlite"
import {randomUUID} from "node:crypto"
import {join} from "node:path"
import {BusinessJournal,SaveGuard} from "../../authoring/business.js"

// A disposable order application. Only fixed in-process test orders, not user files.
export function orderApp(root){
  const db=new DatabaseSync(join(root,"application.sqlite")),guard=new SaveGuard(join(root,"host.sqlite"))
  db.exec("CREATE TABLE orders(key TEXT PRIMARY KEY,revision INTEGER,state TEXT);CREATE TABLE events(ticket TEXT PRIMARY KEY,target TEXT,seq INTEGER,state TEXT)")
  const fire=new Map([["inspect",["raw","checked"]],["save",["checked","stored"]],["forward",["raw","review"]],["finalize",["review","stored"]]])
  function order(id,layout="unseen"){
    db.prepare("INSERT INTO orders VALUES(?,0,'raw')").run(id)
    const state=()=>({...db.prepare("SELECT key,state,revision FROM orders WHERE key=?").get(id),instance:"instance-"+id,role:"order"})
    const step=async action=>{
      const [from,to]=fire.get(action),prior=state();assert.equal(prior.state,from)
      const table=(instance,value,revision=0)=>{
        const entry={key:id,instance:prior.instance,value},side=k=>({key:"fixed-"+k,instance:"other-"+k,value:"keep"})
        const rows=layout==="grid"?[entry,side(1)]:layout==="list"?[side(1),entry,side(2)]:layout==="cards"?[side(3),side(2),side(1),entry]:[side(5),entry,side(3),side(2),side(1)]
        if(instance==="selection")rows.reverse()
        return {binding:{instance,version:"1",context:"orders"},revision,rows}
      }
      const read=()=>({owner:1,tables:{left:table("source",from),right:table("selection",to),target:table(id,state().state,state().revision)}})
      const business=new BusinessJournal(db,{read,apply(conn,intent,ticket){
        const r=conn.prepare("UPDATE orders SET state=?,revision=revision+1 WHERE key=? AND revision=? AND state=?").run(to,id,prior.revision,from)
        assert.equal(r.changes,1);conn.prepare("INSERT INTO events VALUES(?,?,?,?)").run(ticket,id,prior.revision+1,to);return true
      }})
      const job={scope:"warehouse",operation:randomUUID(),...read()};let reviewed=0
      const result=await guard.run({...job,adapter:business.adapter(job),approve:i=>{reviewed++;return i.key===id&&i.before===from&&i.wanted===to}})
      assert.equal(reviewed,1);assert.equal(result.status,"done")
      const record=business.receipt({...job,attempt:1,step:1}),after=state()
      assert.equal(record.state,"applied")
      const event=db.prepare("SELECT * FROM events WHERE ticket=?").get(record.ticket)
      assert.ok(event.state===after.state&&event.target===id&&event.seq===after.revision)
      return {prior,after,action,ticket:record.ticket,observer:"application-events",outcome:"applied"}
    }
    function revise(){
      const updated=db.prepare("UPDATE orders SET revision=revision+1 WHERE key=? AND state='raw'").run(id)
      assert.equal(updated.changes,1)
    }
    return {step,state,revise}
  }
  return {order,close(){guard.close();db.close()}}
}
