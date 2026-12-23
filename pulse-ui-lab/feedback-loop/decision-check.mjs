import {gunzipSync} from "node:zlib"
import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {previewAdvisor} from "../../dsh-pulse/authoring/sense/advisors.js"
import {Recovery} from "./recovery.mjs"
const event=(r,id=1)=>({kind:"observe",seq:r.seq,id,acquired:r.t,sent:r.ready,workMs:r.work,grid:r.grid})
const results={main:0,supplement:0,declined:0,decisions:0,correctlyCleared:0}
for(const part of ["first","second"])for(const mode of ["panel","transfer"]){
  const data=JSON.parse(gunzipSync(await readFile(`${part}-${mode}.json.gz`)))
  for(const run of data.trials){
    if(run.arm==="uniform")continue
    let now=0;const sent=[],candidate=run.arm==="recovery"
    const policy=run.arm==="discover"?"discover":"auto"
    const clock=candidate?new Recovery("both"):previewAdvisor(policy,m=>sent.push(m),()=>now,run.arm==="marked"?run.truth.targets[0]+1:undefined)
    for(const r of run.ledger){
      now=r.received
      const d=candidate?clock.observe(r.grid,r.work,r.t,now):clock.receive(event(r))
      const interval=candidate&&(d.fallback||d.route==="fixed")?Math.min(160,Math.max(80,Math.ceil(2*r.work))):d.interval
      assert.equal(interval,r.next);assert.equal(d.reason,r.reason)
      if(policy==="discover"||candidate)assert.equal(d.cell,r.cell)
      if(!candidate)assert.deepEqual(sent.at(-1),{kind:"period",interval:r.next,id:1,seq:r.seq})
      results.decisions++;results[mode==="panel"?"main":"supplement"]++
    }
    if(candidate)continue
    clock.receive({kind:"cut",id:2});clock.receive(event(run.ledger.at(-1)))
    assert.equal(sent.length,run.ledger.length);results.declined++
    if(policy==="discover"){assert.ok(!clock.describe().includes("候选第"));results.correctlyCleared++}
  }
}
console.log(results)
if(process.argv[2]==="record")await writeFile("replayed.json",JSON.stringify(results,null,2),{flag:"wx"})
else assert.deepEqual(JSON.parse(await readFile("replayed.json")),results)
