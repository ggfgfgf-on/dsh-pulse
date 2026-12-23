// Supplemental, post-hoc: use the same update rule and vary the
// lag by action using the 10-series regression. No holdout labels are used in the update.
import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {estimate} from "./simple.mjs"
const load=async name=>JSON.parse(await readFile(name+".json"))
const model=await load("model"),base=await load("baseline")
const out={}
for(const split of ["first","second"]){
  const groups=await load(split+"-inputs"),labels=await load(split+"-truth")
  const diffs=[],full=[],lite=[],scores=await load(split+"-score")
  for(const [i,cases] of groups.entries()){
    const rows=cases.filter(q=>q.atMs===200);let delta=0
    for(const [j,q] of rows.entries()){
      const k=base.actions.indexOf(q.action)
      if(k===0)continue
      const ref=labels[i].outcomes[j].x
      const prior=q.state.x+q.state.v*base.slopes[k][2]
      const calc=m=>estimate({model:m,domain:m.domain,cases:[q]}).results[0]
      // The prior12 end position can be expressed as the equivalent lag for
      // each action. This changes no receipt or pixel and needs no re-fitting.
      const delay=[0,0,100,0][k],factor=k===3?2:1
      const equivalent=300-delay-(300-base.slopes[k][2]*1000)/factor
      assert.ok(equivalent>=10 && equivalent<=120)
      const a=calc(model),b=calc({...model,lagMs:equivalent})
      if(b.priorEffect)assert.ok(Math.abs(b.priorEffect.x-prior)<.00051)
      const small=Math.abs((a.estimateX??prior)-ref),large=Math.abs((b.estimateX??prior)-ref)
      lite.push(small);full.push(large);delta+=(small-large)/3
    }
    diffs.push(delta)
  }
  const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
  assert.ok(Math.abs(mean(lite)-scores.timeline["200"].methods.both.mean)<.00001)
  let seed=622397
  const draw=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return Math.floor(seed/4294967296*diffs.length)}
  const samples=Array.from({length:5000},()=>mean(diffs.map(()=>diffs[draw()]))).sort((a,b)=>a-b)
  out[split]={groups:diffs.length,n:lite.length,sharedLag:mean(lite),actionLag:mean(full),
    difference:mean(diffs),interval:[samples[124],samples[4874]]}
}
if(process.argv[2]==="record")await writeFile("matched.json",JSON.stringify(out,null,2),{flag:"wx"})
else assert.deepEqual(out,await load("matched"))
console.log(JSON.stringify(out))
