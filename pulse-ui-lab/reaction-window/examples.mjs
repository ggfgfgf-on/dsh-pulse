import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {replayRule} from "../../dsh-pulse/authoring/reaction.js"
const inputs=JSON.parse(await readFile("probe.json"))
for(const t of inputs.current)assert.deepEqual(replayRule(t.input,t.frames),t.result)
const examples=inputs.sets.map(s=>{
  const runs=[]
  for(const when of ["appear","clear"])for(const confirmFrames of [1,2,3,4])for(const cooldownMs of [0,100]){
    const spec={...s.rule,when,confirmFrames,cooldownMs,maxAgeMs:s.rule.changePct?40:60}
    runs.push({spec,...replayRule(spec,s.frames)})
  }
  return {...s,runs}
})
if(process.argv[2]==="record")await writeFile("examples.json",JSON.stringify(examples,null,1)+"\n",{flag:"wx"})
else assert.deepEqual(examples,JSON.parse(await readFile("examples.json")))
console.log("Current host probes",inputs.current.length,"offline combinations",examples.reduce((n,s)=>n+s.runs.length,0))
