import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {open} from "../authoring/host.mjs"
import {estimate} from "./simple.mjs"

const read=async path=>JSON.parse(await readFile(path))
const sha=async path=>createHash("sha256").update(await readFile(path)).digest("hex")
const [name,mode]=process.argv.slice(2),plan=await read("plan.json")
assert.ok(Object.hasOwn(plan.groups,name) && ["probe","verify"].includes(mode))
const path=name+"-predictions.json",model=await read("model.json"),domain=model.domain
const groups=await read(name+"-inputs.json"),source=estimate.toString()
assert.ok(source.length<=8192);assert.equal(groups.length,plan.groups[name])
const stamp={model:await sha("model.json"),source:await sha("simple.mjs"),inputs:await sha(name+"-inputs.json")}
if(["first","second"].includes(name)){
  const freeze=await read("seal.json")
  for(const file of ["model.json","simple.mjs","prefix.mjs","run.mjs"])assert.equal(await sha(file),freeze.files[file])
  stamp.seal=await sha("seal.json")
}
const inputFor=(cases,variant)=>({domain,model,cases:cases.map((q,i)=>{
  // The only meaning of a key is equality. Do not expose the serial,
  // test split or group index to the estimator.
  const key="lane-"+(i%4),id=token=>token===q.key?key:"wrong"
  return {...q,key,frames:variant==="receipt"?[]:q.frames.map(f=>({...f,key:id(f.key)})),
    receipt:variant==="visual"||!q.receipt?null:{...q.receipt,key:id(q.receipt.key)}}
})})
const local=cases=>Object.fromEntries(["both","receipt","visual"].map(kind=>[kind,estimate(inputFor(cases,kind)).results]))
if(mode==="verify"){
  const before=await read(path);assert.deepEqual(before.stamp,stamp)
  assert.deepEqual(before.outputs,groups.map(local))
  console.log("verified",name,groups.length)
}else{
  const root=await mkdtemp(join(tmpdir(),"pulse-lag-"));let host
  try{
    host=await open(root,"lab:simple")
    assert.equal((await host.call({action:"list"})).total,0)
    const outputs=[],costs=[]
    for(const cases of groups){
      const expected=local(cases),both=[]
      for(const at of plan.cuts){
        const input=inputFor(cases.filter(q=>q.atMs===at),"both")
        assert.equal(input.cases.length,4)
        for(const q of input.cases){
          assert.ok(q.frames.every(f=>f.readyMs<=at))
          assert.ok(!q.receipt || q.receipt.receivedMs<=at)
        }
        const start=performance.now(),{value}=await host.call({action:"probe",source,input})
        costs.push(performance.now()-start)
        assert.equal(value.verified,false);both.push(...value.results)
      }
      assert.deepEqual(both,expected.both)
      outputs.push({...expected,both})
    }
    await writeFile(path,JSON.stringify({stamp,costs,outputs}),{flag:"wx"})
    assert.equal((await host.call({action:"list"})).total,0)
    console.log(name,outputs.length,outputs.reduce((n,v)=>n+v.both.length,0),"checks")
  }finally{if(host)await host.close();await rm(root,{recursive:true,force:true,maxRetries:4})}
}
