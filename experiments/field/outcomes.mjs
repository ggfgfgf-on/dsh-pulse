import assert from "node:assert/strict"
import {orderApp} from "./order-app.mjs"
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {Senses} from "../../authoring/sense/hub.js"
import {Observations} from "../../authoring/streams.js"

// A disposable order application. Only fixed in-process test orders, not user files.
const root=await mkdtemp(join(tmpdir(),"pulse-outcome-"))
const {order,close}=orderApp(root)
const feeds=new Observations(),senses=new Senses(feeds)
const request=(current,training,holdout,blocked=[],previous)=>senses.invoke({action:"plan",input:{current,goal:"stored",training,holdout,blocked,previous}},{id:"fixture"},"fixture",AbortSignal.timeout(2000))
const history=[],checks=[]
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
}finally{close();await senses.close();feeds.close();await rm(root,{recursive:true,maxRetries:3,force:true})}
