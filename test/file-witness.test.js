import test from "node:test"
import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"
import {mkdtempSync,rmSync,writeFileSync,readFileSync,renameSync,linkSync,copyFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {FileWitness} from "../authoring/file-witness.js"

function setup(t){
  const dir=mkdtempSync(join(tmpdir(),"pulse-witness-unit-")),name="one.xlsx",path=n=>join(dir,n)
  const dbs=[],open=()=>{const db=new FileWitness(dir);dbs.push(db);return db}
  t.after(()=>{dbs.forEach(db=>db.close());rmSync(dir,{recursive:true,force:true})})
  writeFileSync(path(name),"simulated file",{flag:"wx"})
  const w=open(),meta={owner:4,revision:1},doc=w.enroll(name,meta)
  const i={scope:"privateScope",operation:"privateOp",owner:4,step:1,attempt:1,revision:1,key:"privateKey",
    binding:{instance:doc.instance,version:"1",context:"test"},instance:"row",before:"privateOld",wanted:"privateNew"}
  const ack={...i,state:"applied",observed:i.wanted,changes:1,afterRevision:2}
  const q=()=>({scope:i.scope,operation:i.operation,step:1,attempt:1,challenge:randomUUID()})
  return {path,open,w,i,doc,meta,ack,q,name}
}
const reason=code=>e=>e.code===code&&!/private/.test(e.message)

test("a sealed native reply survives restart but is invisible before publication",t=>{
  const {w,name,i,ack,open,q,path}=setup(t),ticket=w.reserve(name,i)
  w.seal(ticket,ack);w.close();const next=open()
  assert.equal(next.resolve(name,i,q()),null);assert.ok(next.publish(name,i));assert.ok(next.publish(name,i))
  const query=q();assert.deepEqual(next.resolve(name,i,query),{...ack,challenge:query.challenge})
  assert.throws(()=>next.resolve(name,i,{...q(),step:2}),reason("wrong-query"))
  assert.throws(()=>next.resolve(name,{...i,wanted:"forge"},q()),reason("intent-changed"))
  next.close();assert.equal(readFileSync(path("document-witness.sqlite")).includes("private"),false)
})

test("hard links and renames share identity; a byte-identical substitution fails",t=>{
  const {w,name,path,doc,meta,open}=setup(t)
  linkSync(path(name),path("two.xlsx"));assert.deepEqual(w.identify("two.xlsx"),doc)
  renameSync(path("two.xlsx"),path("three.xlsx"));w.close()
  const g=open();assert.deepEqual(g.identify("three.xlsx"),doc)
  copyFileSync(path(name),path("two.xlsx"));assert.throws(()=>g.enroll("two.xlsx",meta),reason("path-replaced"))
  assert.throws(()=>g.identify("../one.xlsx"),reason("invalid-name"))
})

test("an unsealed save cannot be published or reconstructed after the service dies",t=>{
  const {w,name,i,ack,open,q,path,meta}=setup(t),ticket=w.reserve(name,i)
  w.close();const g=open()
  assert.throws(()=>g.seal(ticket,ack),reason("expired-ticket"))
  assert.equal(g.publish(name,i),false);assert.equal(g.resolve(name,i,q()),null)
  copyFileSync(path(name),path("different.xlsx"))
  assert.throws(()=>g.enroll("different.xlsx",meta),reason("unsealed-save"))
  assert.throws(()=>g.reserve(name,{...i,operation:"replacement"}),reason("already-reserved"))
})

test("save replacing the physical file keeps the logical document only with the original response",t=>{
  const {w,name,i,ack,path,meta,doc}=setup(t),ticket=w.reserve(name,i)
  renameSync(path(name),path("old.xlsx"));writeFileSync(path(name),"saved",{flag:"wx"})
  assert.throws(()=>w.identify(name),reason("path-replaced"));w.seal(ticket,ack)
  assert.deepEqual(w.identify(name),{...doc,revision:2})
  assert.throws(()=>w.enroll("old.xlsx",meta),reason("retired-file"))
})

test("a different enrolled document cannot acquire the saved identity",t=>{
  const {w,name,i,ack,path,meta}=setup(t)
  writeFileSync(path("else.xlsx"),"else",{flag:"wx"});const other=w.enroll("else.xlsx",meta)
  const ticket=w.reserve(name,i);renameSync(path(name),path("old.xlsx"));linkSync(path("else.xlsx"),path(name))
  assert.throws(()=>w.seal(ticket,ack),reason("file-conflict"));assert.deepEqual(w.identify("else.xlsx"),other)
})

test("wrong receipt consumes its ticket and keeps the original step pending",t=>{
  const {w,name,i,ack}=setup(t),ticket=w.reserve(name,i)
  assert.throws(()=>w.seal(ticket,{...ack,changes:2}),reason("wrong-receipt"))
  assert.throws(()=>w.seal(ticket,ack),reason("expired-ticket"));assert.equal(w.publish(name,i),false)
})

test("another connection cannot duplicate a reservation through an alias",t=>{
  const {w,name,i,path,open}=setup(t),next=open()
  linkSync(path(name),path("alias.xlsx"));w.reserve(name,i)
  assert.throws(()=>next.reserve("alias.xlsx",{...i,operation:"retry"}),reason("already-reserved"))
})

test("a new owner fences a delayed seal and another owner cannot publish an old result",t=>{
  for(const saved of [false,true]){
    const {w,name,i,ack,doc,q,open}=setup(t),ticket=w.reserve(name,i)
    if(saved)w.seal(ticket,ack)
    open().takeOver(doc.instance,4)
    if(!saved)assert.throws(()=>w.seal(ticket,ack),reason("binding-changed"))
    assert.throws(()=>w.publish(name,i),reason("binding-changed"))
    assert.throws(()=>w.resolve(name,i,q()),reason("binding-changed"))
  }
})
