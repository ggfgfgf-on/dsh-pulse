import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {decide} from "./policy.mjs"
import {open} from "../authoring/host.mjs"

const load=async n=>JSON.parse(await readFile(n+".json"))
const sha=async path=>createHash("sha256").update(await readFile(path)).digest("hex")
const [name,mode]=process.argv.slice(2),plan=await load("plan")
assert.ok(Object.hasOwn(plan.groups,name)&&["run","verify"].includes(mode))
const data=await load(name+"-inputs"),source=decide.toString()
const key={source:await sha("policy.mjs"),inputs:await sha(name+"-inputs.json"),runner:await sha("run.mjs")}
if(["first","second"].includes(name)){
  const seal=await load("seal")
  for(const path of ["policy.mjs","run.mjs","prefix.mjs","../../dsh-pulse/authoring/review.js"])
    assert.equal(await sha(path),seal.files[path])
  key.seal=await sha("seal.json")
}
function replay(frames,policy){
  let memory={policy},due=0,previous=0
  const times=[]
  for(const f of frames){
    if(f.atMs<due)continue
    times.push(f.atMs)
    const next=decide({observation:f.observation,memory,meta:{seq:times.length,elapsedMs:f.atMs,
      deltaMs:times.length===1?null:f.atMs-previous,remainingMs:160-f.atMs,checksLeft:2-times.length}})
    if(next.status!=="again")return {times,reason:next.reason??"skill",value:next.value??null}
    assert.ok(times.length<2);memory=next.memory;previous=f.atMs;due=previous+next.afterMs
  }
  throw Error("Unexpected exhaustion")
}
const batches=data.map(group=>group.map(frames=>Object.fromEntries(plan.policies.map(p=>[p,replay(frames,p)]))))
const path=name+"-decisions"
if(mode==="verify"){
  const v=await load(path);assert.deepEqual(v.key,key);assert.deepEqual(v.batches,batches)
  console.log(name,"verified",batches.length)
}else{
  const root=await mkdtemp(join(tmpdir(),"pulse-review-"));let host
  try{
    host=await open(root,"fixture:review-loop")
    const costs=[]
    for(const [i,group] of data.entries())for(const [j,frames] of group.entries()){
      const start=performance.now()
      const r=await host.call({action:"review",source,stream:{frames,durationMs:160,limit:2,initial:{policy:"adaptive"}}})
      costs.push(performance.now()-start)
      assert.equal(r.mode,"replay");assert.equal(r.verified,false)
      assert.deepEqual({times:r.trace.map(t=>t.atMs),reason:r.reason,value:r.value},batches[i][j].adaptive)
    }
    assert.equal((await host.call({action:"list"})).total,0)
    await writeFile(path+".json",JSON.stringify({key,batches,costs}),{flag:"wx"})
    console.log(name,costs.length,"Pulse decisions",batches.length*4*plan.policies.length,"paired outputs")
  }finally{if(host)await host.close();await rm(root,{recursive:true,force:true,maxRetries:5})}
}
