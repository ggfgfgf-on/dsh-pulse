import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
const read=async name=>JSON.parse(await readFile(name+".json"))
const plan=await read("plan"),data=[]
for(const split of ["first","second"]){
  const raw=await readFile(split+"-decisions.json"),outputs=JSON.parse(raw).batches
  const audit=await read(split+"-score"),truth=await read(split+"-truth"),inputs=await read(split+"-inputs")
  assert.equal(audit.results,createHash("sha256").update(raw).digest("hex"))
  const groups=inputs.map((group,g)=>plan.actions.slice(1).map(action=>{
    const j=group.findIndex(f=>f[0].observation.action===action)
    const record=truth[g].outcomes[j],first=group[j][0].observation
    const rows=plan.policies.map(k=>{
      const r=outputs[g][j][k],trial=audit.trials[k].find(t=>t.group===g&&t.action===action)
      const wait=r.times.at(-1),last=group[j].find(f=>f.atMs===wait).observation
      assert.equal(wait,trial.wait);assert.equal(r.value?.estimateX??null,trial.estimate)
      return [wait,trial.answer,trial.estimate,last.frame?.x??null,r.value?.receiptMs??last.ack?.receivedMs??null]
    })
    return [first.frame?.x??null,record.applied,record.x,truth[g].end,record.arrival,rows]
  }))
  const summary=plan.policies.map(k=>{const s=audit.policies[k];return [s.error.mean,s.extra,s.explicit]})
  data.push({groups,summary})
}
const template=await readFile("view.template.html","utf8")
const serialized=JSON.stringify(data).replaceAll("</","<\\/")
const html=template.replace("/* SNAPSHOTS */null",serialized.replaceAll("]]],[[","]]],\n[[").replaceAll("]]]],[","]]]],\n["))
if(process.argv[2]==="build")await writeFile("replay.html",html,{flag:"wx"})
else assert.equal(await readFile("replay.html","utf8"),html)
console.log("verified",data.flatMap(b=>b.groups).flat().length,"requests / five policies")
