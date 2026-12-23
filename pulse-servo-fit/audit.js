import {readFileSync,existsSync} from "node:fs"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {learnedClock,TrainableCell} from "./trained.js"
const get=p=>JSON.parse(readFileSync(p,"utf8"))
const config=get("plan.json"), lock=get("fit/locked.json"),details=get("fit/test-results.json"), paired=get("fit/paired-samples.json")
for(const [p,expected] of Object.entries(lock.sha256))assert.equal(createHash("sha256").update(readFileSync(p)).digest("hex"),expected)
const raw=get("fit/validation.json"),training=get("fit/complete.json"),updates=get("fit/updated.json")
assert.equal(raw.length,6*8);assert.equal(training.epochs,40);assert.equal(training.steps,480)
for(const r of lock.selected){
 const table=raw.filter(x=>x.i===r.i);assert.equal(table.length,8);assert.equal(r.valCost,Math.min(...table.map(x=>x.valCost)))
 const p=get(r.path).models[r.i];const clock=learnedClock(p)
 assert.equal(clock.observe({ms:0,delta:0,pending:true,workMs:6}),clock.observe({ms:999,delta:0,pending:true,workMs:6}))
 assert.equal(clock.observe({ms:999,delta:0,pending:true,workMs:6}),125)
 for(let i=1;i<=3000;i++){const period=clock.observe({ms:1000+i*40,delta:(i%129)/128,pending:!!(i%2),workMs:i%40});assert(period>=32&&period<=160&&Number.isInteger(period));assert(clock.cell.state.every(v=>Math.abs(v)<=1.0000001))}
 assert(Object.values(updates[r.i]).every(x=>x.parameters===x.moved))
}
for(const mode of config.models){const m=get(mode+"-candidate.json");const selected=lock.best[mode];assert.deepEqual(m,get(selected.path).models[selected.i]);assert.throws(()=>new TrainableCell({...m,core:[]}))}
const report={scenarios:{}};const names=["fixed80","adaptive","liquid","mean-constant","mean-liquid","fit-liquid-73"]
for (const [i,key] of config.scenarios.entries()){
 const items=paired[key],table=details.scores[key];const n=items.reduce((a,x)=>a+x.events,0)
 assert.equal(items.length,256);assert.equal(n,table.fixed80.events)
 items.forEach((t,j)=>assert.equal(t.seed,config.splits.test[0]+config.byScenarioStride*i+j))
 for(const id of Object.keys(items[0].loss)){
  assert.equal(table[id].events,n);const check=items.reduce((s,r)=>s+r.loss[id]*r.events,0)/n; assert(Math.abs(check-table[id].loss)<.011)
  assert(table[id].captures<=256*193)
 }
 report.scenarios[key]=Object.fromEntries(names.map(k=>{const r=table[k];return [k,[r.events,r.missed,r.hz,r.loss,r.p50,r.p95]]}))
}
console.log(JSON.stringify(report))
