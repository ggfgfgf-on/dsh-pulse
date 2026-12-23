import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {open} from "../authoring/host.mjs"
import {predict} from "./predict.mjs"

const [split,mode]=process.argv.slice(2)
assert.ok(["hold","repeat","guard","pilot"].includes(split))
assert.ok(["probe","verify"].includes(mode))
const get=async name=>JSON.parse(await readFile(name))
const digest=async path=>createHash("sha256").update(await readFile(path)).digest("hex")
const model=await get("model.json"),states=await get(split+"-states.json")
const source=predict.toString(),environment=model.environment
const path=split+"-predictions.json",results=[],costs=[]
const snapshot={model:await digest("model.json"),states:await digest(split+"-states.json"),predictor:await digest("predict.mjs")}
if(split!=="pilot"){
  const hashes=(await get("seal.json")).files
  for(const file of ["model.json","predict.mjs","predict-host.mjs"])assert.equal(await digest(file),hashes[file])
  snapshot.seal=await digest("seal.json")
}
if(mode==="verify"){
  const prior=await get(path);assert.deepEqual(prior.snapshot,snapshot)
  assert.deepEqual(prior.results,states.map(state=>predict({model,state,environment})))
  console.log("verified",split,states.length)
}else{
  const root=await mkdtemp(join(tmpdir(),"pulse-action-"))
  let host
  try{
    host=await open(root,"fixture:action-replay")
    const start=await host.call({action:"list"});assert.equal(start.total,0)
    for(const state of states){
      const input={state,environment,model},t=performance.now()
      const {value}=await host.call({action:"probe",source,input})
      costs.push(performance.now()-t)
      assert.deepEqual(value,predict(input));results.push(value)
    }
    assert.equal((await host.call({action:"list"})).total,0)
    await writeFile(path,JSON.stringify({snapshot,results,costs})+"\n",{flag:"wx"})
    console.log(split,states.length,results.filter(r=>r.kind==="forecast").length)
  }finally{if(host)await host.close();await rm(root,{recursive:true,force:true,maxRetries:3})}
}
