import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {open} from "../authoring/host.mjs"
import {belief} from "./belief.mjs"
import {binding} from "./binding.mjs"

const load=async n=>JSON.parse(await readFile(n+".json"))
const sha=async n=>createHash("sha256").update(await readFile(n)).digest("hex")
const [name,mode]=process.argv.slice(2),plan=await load("plan"),model=await load("model")
assert.ok(["pilot","first","second"].includes(name) && ["run","verify"].includes(mode))
const stamp={model:await sha("model.json"),input:await sha(name+"-inputs.json"),source:await sha("belief.mjs")}
if(name!=="pilot"){
  const seal=await load("seal")
  for(const f of ["model.json","run.mjs","belief.mjs","../../dsh-pulse/authoring/review.js"])assert.equal(await sha(f),seal.files[f],f)
  stamp.seal=await sha("seal.json")
}
const source=belief.toString(),data=await load(name+"-inputs"),runs=[],costs=[]
assert.ok(source.length<=8192);assert.equal(data.groups.length,plan.groups[name])
const initial=(g,i)=>({...binding(name,g,i),model})
const stream=(frames,g,i)=>({initial:initial(g,i),frames:frames.map(observation=>({atMs:observation.at,observation})),limit:4,durationMs:500})
function replay(frames,g,i){
  let memory=initial(g,i)
  for(const observation of frames){
    const seq=observation.seq,elapsedMs=observation.at
    const update=belief({observation,memory,meta:{seq,elapsedMs,remainingMs:500-elapsedMs,checksLeft:4-seq}})
    if(update.status==="done")return update.value
    assert.equal(update.status,"again");assert.equal(update.afterMs,100);memory=update.memory
  }
  throw Error("incomplete evidence")
}
const path=name+"-results.json"
if(mode==="verify"){
  const out=JSON.parse(await readFile(path));assert.deepEqual(out.stamp,stamp)
  assert.deepEqual(out.runs,data.groups.map((group,g)=>group.map((frames,i)=>replay(frames,g,i))))
  console.log("verified",name,out.runs.length*8)
}else{
  const folder=await mkdtemp(join(tmpdir(),"pulse-belief-"));let host
  try{
    host=await open(folder,"fixture:queue")
    const examples=[{name:"bound observation",input:{observation:{request:"job-1",target:"slot-1",generation:1,at:80,seq:1,symbol:"absent",receipt:null},memory:{request:"job-1",target:"slot-1",generation:1,model},
      meta:{seq:1,elapsedMs:80,remainingMs:420,checksLeft:3}}}]
    examples[0].expected=belief(examples[0].input)
    // Only a synthetic smoke case is ever retained, and only in this temporary host.
    const draft=await host.call({action:"draft",id:"outcome-memory",kind:"skill",base:"new",
      description:"Return estimated states, not execution authority",source,examples})
    const checks=await host.call({action:"test",id:draft.id,base:draft.tag,rev:1})
    assert.equal(checks.lastCheck.failed,null)
    const skill=await host.call({action:"activate",id:draft.id,base:checks.tag,rev:1})
    for(const [g,group] of data.groups.entries()){
      const results=[]
      for(const [i,frames] of group.entries()){
        const start=performance.now()
        const response=await host.call({action:"review",id:skill.id,rev:1,base:skill.tag,stream:stream(frames,g,i)})
        costs.push(performance.now()-start)
        assert.equal(response.mode,"replay");assert.equal(response.status,"done");assert.equal(response.verified,false)
        assert.deepEqual(response.value,replay(frames,g,i));assert.equal(response.trace.at(-1).atMs,response.value.at)
        results.push(response.value)
      }
      runs.push(results)
    }
    const disabled=await host.call({action:"disable",id:skill.id,base:skill.tag})
    await host.call({action:"remove",id:skill.id,base:disabled.tag});assert.equal((await host.call({action:"list"})).total,0)
    await writeFile(path,JSON.stringify({stamp,runs,costs}),{flag:"wx"});console.log(name,costs.length,"reviews")
  }finally{if(host)await host.close();await rm(folder,{recursive:true,force:true,maxRetries:4})}
}
