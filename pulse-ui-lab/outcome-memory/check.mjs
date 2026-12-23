import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import {binding} from "./binding.mjs"
import {reconcile} from "./reconcile.mjs"
import {belief} from "./belief.mjs"

const read=async n=>JSON.parse(await readFile(n+".json"))
const sha=async n=>createHash("sha256").update(await readFile(n+".json")).digest("hex")
const model=await read("model"),keys=new Set(),report={}
for(const name of ["first","second"]){
  const inputs=await read(name+"-inputs"),outputs=await read(name+"-results"),log=await read(name+"-labels")
  const score=await read(name+"-score")
  assert.equal(score.truth,await sha(name+"-labels"));assert.equal(score.results,await sha(name+"-results"))
  const counts={n:0,wrongSource:0,wrongReceipt:0,oldGeneration:0,conflicts:0,probabilityInvariant:0,
    matched:0,refusal:0,uncertain:0,earlyPending:0,laterApplied:0,laterRefused:0}
  for(const [i,group] of outputs.runs.entries())for(const [j,r] of group.entries()){
    const id=binding(name,i,j),facts=log.records[i][j],first=inputs.groups[i][j][0]
    const {ledger,receipts,changes,attempts}=facts
    const audit={...id,at:500,ledger,receipts,changes,attempts}
    assert.ok(!keys.has(id.request));keys.add(id.request);counts.n++
    const verdict=reconcile({review:r,audit})
    assert.equal(verdict.verified,false)
    if(facts.when>500){assert.equal(verdict.status,"unresolved");counts.uncertain++}
    else{
      assert.equal(verdict.status,"matched-record")
      assert.equal(verdict.reported,facts.success?"applied":"refused")
      if(facts.success)counts.matched++;else counts.refusal++
    }
    if(r.status==="unresolved"){
      counts.earlyPending++
      if(verdict.reported==="applied")counts.laterApplied++
      if(verdict.reported==="refused")counts.laterRefused++
    }
    const bad={...audit,request:binding(name,(i+1)%48,j).request}
    assert.equal(reconcile({review:r,audit:bad}).reason,"identity");counts.wrongSource++
    const inject=o=>belief({observation:o,memory:{...id,model},meta:{seq:1,elapsedMs:80,remainingMs:420,checksLeft:3}})
    const wrong=inject({...first,receipt:{request:bad.request,target:id.target,result:"applied"}})
    assert.equal(wrong.reason,"identity");counts.wrongReceipt++
    assert.equal(inject({...first,generation:id.generation+1}).reason,"identity");counts.oldGeneration++
    const changed={...r,history:[{at:80,symbol:"after",p:[0,0,1,0]}]}
    assert.deepEqual(reconcile({review:changed,audit}),verdict);counts.probabilityInvariant++
    if(r.status==="reported"){
      const contradictory={...r,reported:r.reported==="applied"?"refused":"applied"}
      assert.equal(reconcile({review:contradictory,audit}).reason,"conflict");counts.conflicts++
    }
  }
  report[name]=counts
}
if(process.argv[2]==="record")await writeFile("reconciliation.json",JSON.stringify(report,null,2),{flag:"wx"})
else assert.deepEqual(await read("reconciliation"),report)
console.log(report)
