import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {describeAt,historyOf} from "../../dsh-pulse/authoring/story-state.js"

const plan=JSON.parse(await readFile("plan.json"))
for(const name of process.argv.slice(2)){
  assert.ok(Object.hasOwn(plan.groups,name))
  const batch=JSON.parse(await readFile(name+"-poses.json"))
  const states=batch.poses.map(({status,times,boxes})=>{
    if(status!=="ok")return {status:"abstain",reason:status}
    // The simulator is paused for a capture. Its logical clock does not advance
    // between image start and completion. Wall-clock capture cost is independent.
    const h=historyOf(plan,1,times,times,{boxes,reason:"end"})
    const s=describeAt(h,plan.cutoffMs)
    if(s.status!=="observed" || !s.motion || s.observed.ageMs!==0)return {status:"abstain",reason:"no-current-measurement"}
    const x=s.observed.center[0]*plan.width/1000,v=s.motion.velocityPerSecond[0]*plan.width/1000
    return {status:"ready",x:+x.toFixed(4),v:+v.toFixed(4)}
  })
  assert.equal(states.length,plan.groups[name])
  const path=name+"-states.json"
  try{await writeFile(path,JSON.stringify(states)+"\n",{flag:"wx"})}
  catch(e){if(e.code!=="EEXIST")throw e;assert.deepEqual(states,JSON.parse(await readFile(path)))}
  console.log(name,states.length,states.filter(s=>s.status==="ready").length)
}
