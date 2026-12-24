import assert from "node:assert/strict"
import {DatabaseSync} from "node:sqlite"
import {randomUUID} from "node:crypto"
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {BusinessJournal,SaveGuard} from "../../authoring/business.js"
import {Senses} from "../../authoring/sense/hub.js"
import {Observations} from "../../authoring/streams.js"

// A disposable order application. Only fixed in-process test orders, not user files.
const root=await mkdtemp(join(tmpdir(),"pulse-outcome-"))
const db=new DatabaseSync(join(root,"application.sqlite")),guard=new SaveGuard(join(root,"host.sqlite"))
const feeds=new Observations(),senses=new Senses(feeds)
db.exec("CREATE TABLE orders(key TEXT PRIMARY KEY,revision INTEGER,state TEXT);CREATE TABLE events(ticket TEXT PRIMARY KEY,target TEXT,seq INTEGER,state TEXT)")
const fire=new Map([["inspect",["raw","checked"]],["save",["checked","stored"]],["forward",["raw","review"]],["finalize",["review","stored"]]])
const request=(current,training,holdout,blocked=[],previous)=>senses.invoke({action:"plan",input:{current,goal:"stored",training,holdout,blocked,previous}},{id:"fixture"},"fixture",AbortSignal.timeout(2000))
const history=[],checks=[]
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
  return {step,state}
}
try{
  for(let pass=0;pass<3;pass++)for(const route of [["inspect","save"],["forward","finalize"]]){
    const run="r"+pass+route[0],instance=order(run,["grid","list","cards"][pass])
    for(const action of route)history.push({...await instance.step(action),layout:["grid","list","cards"][pass],run})
  }
  const training=history.slice(0,8),holdout=history.slice(8)
  for(let i=0;i<12;i++){
    const session=order("out"+i);const current=session.state(),original=await request(current,training,holdout)
    assert.equal(original.authorized,false);assert.equal(original.steps.length,2)
    const choice=i%2===0?await request(current,training,holdout,[original.steps[0].action]):original
    const first=await session.step(choice.steps[0].action);const {role,...previous}=current
    const next=await request(first.after,training,holdout,[],previous)
    assert.ok(next.replanned&&next.requiresFreshReview&&!next.authorized&&next.fingerprint!==original.fingerprint)
    const last=await session.step(next.steps[0].action)
    checks.push({chosen:choice.steps.map(s=>s.action),predicted:choice.steps.map(s=>s.predicted),actual:[first.after.state,last.after.state],reviews:2,afterCorrection:i%2===0})
    assert.deepEqual(checks.at(-1).predicted,checks.at(-1).actual)
  }
  const clean=await request(order("stop").state(),training,holdout,["inspect","forward"]);assert.equal(clean.status,"abstain")
  const report={rowCounts:[2,3,4,5],training:training.length,holdout:holdout.length,orders:checks.length,checks,allBlocked:clean.status,executedByModel:false,scopedReview:"fixture"}
  console.log(JSON.stringify({orders:checks.length,steps:checks.length*2,corrected:checks.filter(x=>x.afterCorrection).length,allBlocked:clean.status}))
  if(process.argv.includes("--record")){const d=new URL("../../results/field-62/",import.meta.url);await mkdir(d,{recursive:true});await writeFile(new URL("generalization.json",d),JSON.stringify(report,null,1)+"\n",{flag:"wx"})}
}finally{guard.close();db.close();await senses.close();feeds.close();await rm(root,{recursive:true,maxRetries:3,force:true})}
