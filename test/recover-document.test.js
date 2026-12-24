import test from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {SaveGuard} from "../authoring/save-guard.js"
import {recoverDocument} from "../authoring/recover-document.js"

async function fixture(t){
  const root=mkdtempSync(join(tmpdir(),"pulse-rebind-")),db=join(root,"guard.db")
  const sheet=(instance,value)=>({binding:{instance,version:"1",context:"local"},revision:1,rows:[{key:"r1",instance:"n",value}]})
  const tables={left:sheet("old","a"),right:sheet("new","b"),target:sheet("stable","a")}
  const job={tables,scope:"scope",operation:"op",owner:3,approve:()=>true}
  const g=new SaveGuard(db);const x={count:0,binding:{instance:"stable",revision:2,owner:3}}
  const result=await g.run({...job,adapter:{read:()=>({owner:3,tables}),dispatch:i=>{x.original=i},resolve:()=>null}})
  g.close();assert.equal(result.status,"pending")
  const h=new SaveGuard(db)
  t.after(()=>{h.close();rmSync(root,{recursive:true,force:true})})
  const changed=structuredClone(tables);changed.target.rows[0].value="b";changed.target.revision=2
  x.run=(patch={})=>recoverDocument(h,job,{identify:()=>x.binding,read:()=>changed,
    resolve:({challenge})=>{x.count++;return {...x.original,observed:"b",changes:1,state:"applied",afterRevision:2,challenge}},...patch})
  return x
}

test("a lost file identity is not reported as takeover and does not query the journal",async t=>{
  const x=await fixture(t)
  assert.equal((await x.run({identify:()=>null})).reason,"identity-unresolved")
  assert.equal((await x.run({identify:()=>({...x.binding,owner:5})})).reason,"owner-changed")
  assert.equal(x.count,0);assert.equal((await x.run()).status,"done")
})

test("identity or revision drift during the second read cannot consume valid proof",async t=>{
  for(const key of ["instance","revision"]){
    const x=await fixture(t);let calls=0
    const result=await x.run({identify:()=>++calls===4?{...x.binding,[key]:key==="revision"?3:"other"}:x.binding})
    assert.equal(result.status,"pending");assert.equal(result.reason,key==="revision"?"revision-changed":"identity-unresolved")
    assert.equal(x.count,1);assert.equal(result.dispatched,false);assert.equal((await x.run()).status,"done")
  }
})

test("an adapter exception never masquerades as a trustworthy recovery reason",async t=>{
  const x=await fixture(t)
  const pending=await x.run({identify:()=>{throw Error("private owner-changed")}})
  assert.equal(pending.reason,"unavailable");assert.equal(pending.status,"pending");assert.equal(x.count,0)
})
