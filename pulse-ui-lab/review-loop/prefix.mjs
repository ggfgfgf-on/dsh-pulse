import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {describeAt,historyOf} from "../../dsh-pulse/authoring/story-state.js"

const plan=JSON.parse(await readFile("plan.json"))
for(const name of process.argv.slice(2)){
  assert.ok(Object.hasOwn(plan.groups,name))
  const events=JSON.parse(await readFile(name+"-events.json"))
  const inputs=events.map(({history,entries})=>{
    const {reason,boxes,times}=history
    let state={status:"unavailable"}
    if(reason==="end" && times.length===boxes.length){
      const h=historyOf({width:plan.width,height:plan.lane},1,times,times,{reason,boxes})
      const row=describeAt(h,plan.cutoffMs)
      if(row.motion && row.status==="observed" && row.observed.ageMs===0)state={
        x:+(row.observed.center[0]*plan.width/1000).toFixed(4),
        v:+(row.motion.velocityPerSecond[0]*plan.width/1000).toFixed(4)}
    }
    return entries.map(({key,action,frames,receipt},j)=>{
      const id="lane-"+j,bind=entry=>({...entry,key:entry.key===key?id:"other"})
      // Each extra observation gets only its own frame and receipts known at the cutoff.
      // It cannot borrow a different strategy’s intervening sample.
      return plan.cuts.map((atMs,i)=>({atMs:atMs-plan.cutoffMs,observation:{
        state,key:id,action,atMs,frame:frames[i].readyMs<=atMs?bind(frames[i]):null,
        ack:receipt && receipt.receivedMs<=atMs?bind(receipt):null}}))
    })
  })
  const file=name+"-inputs.json"
  try{await writeFile(file,JSON.stringify(inputs),{flag:"wx"})}
  catch(e){if(e.code!=="EEXIST")throw e;assert.deepEqual(inputs,JSON.parse(await readFile(file)))}
  console.log(name,inputs.length,inputs.filter(r=>r[0][0].observation.state.status!=="unavailable").length)
}
