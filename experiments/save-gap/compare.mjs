import assert from "node:assert/strict"
import {mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {HandoffLedger} from "../../authoring/handoff-ledger.js"
import {SaveGuard} from "../../authoring/save-guard.js"

// A test-only adapter intentionally has no cross-operation fence. No Office process is involved.
async function compare(Type,variant){
  const root=await mkdtemp(join(tmpdir(),"pulse-comparison-")),file=join(root,"db.sqlite")
  const view=(instance,value)=>({binding:{instance,context:"self",version:"1"},revision:1,rows:[{key:"K2",instance:"R2",value}]})
  const plan={left:view("from","old2"),right:view("to","saved2"),target:view("target","old2")}
  const state=structuredClone(plan)
  let writes=0,approvals=0,ledger=new Type(file)
  const adapter={read:()=>({owner:7,tables:state}),resolve:()=>null,dispatch(intent){
    assert.equal(state.target.rows[0].value,intent.before);assert.equal(state.target.revision,intent.revision)
    writes++;state.target.rows[0].value=intent.wanted;state.target.revision++
  }}
  const job={tables:plan,scope:"self",operation:"first",owner:7,adapter,approve(){approvals++;return true}}
  try{
    assert.equal((await ledger.run(job)).status,"pending")
    ledger.close();ledger=new Type(file)
    if(variant==="changed-value")state.right.rows[0].value="different"
    if(variant==="binding-refresh"){state.target.binding.version="2";state.right.rows[0].value="different"}
    const result=await ledger.run({...job,operation:"fresh",tables:structuredClone(state)})
    return {variant,status:result.status,reason:result.reason,extraWrites:writes-1,extraApprovals:approvals-1}
  }finally{ledger.close();await rm(root,{recursive:true,force:true,maxRetries:4})}
}
const rows=[]
for(const variant of ["same-value","changed-value","binding-refresh"]){
  const prior=await compare(HandoffLedger,variant),current=await compare(SaveGuard,variant)
  assert.equal(prior.extraWrites,variant==="same-value"?0:1)
  assert.equal(prior.reason,variant==="same-value"?"no-differences":"missing-receipt")
  assert.equal(current.reason,"document-pending");assert.equal(current.extraWrites+current.extraApprovals,0)
  rows.push({prior,current})
}
console.log(JSON.stringify({mode:"isolated-in-memory-adapter",rows}))
