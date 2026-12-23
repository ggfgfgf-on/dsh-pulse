import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {report} from "./train-sensor.js"
const load=f=>JSON.parse(readFileSync(new URL("../"+f+".json",import.meta.url),"utf8"))
const q=(values,p)=>values.sort((a,b)=>a-b)[Math.ceil(values.length*p/100)-1]
const flow=load("results/flow"), reaction=load("results/reaction")
assert.equal(flow.trials.length,144)
assert.equal(new Set(flow.trials.map(r=>r.position)).size,144)
assert.equal(reaction.trials.length,60)
for(const row of flow.table){
  const g=flow.trials.filter(t=>t.shape===row.shape&&t.policy===row.policy)
  assert.equal(row.N,g.length)
  assert.equal(row.hits,g.filter(t=>t.used).length)
  assert.equal(row.hints,g.filter(t=>t.warmed).length)
  for(const t of g){assert(t.submit>=t.preview && t.click>=t.submit-.05);assert(!t.used||t.warmed)}
  for(const k of ["complete","wait","preview","submit","click"])for(const pc of [50,95]){
    assert.equal(row[k+pc],q(g.map(t=>t[k]),pc),JSON.stringify([row.shape,row.policy,k,pc]))
  }
}
for(const row of reaction.reports){
  const g=reaction.trials.filter(t=>t.period===row.periodMs)
  const x=g.filter(t=>!t.negative&&t.received===1&&t.elapsed>0).map(t=>t.elapsed)
  assert.equal(x.length,row.correct);assert.equal(g.filter(t=>t.negative&&t.received>0).length,row.falseAlarms)
  for(const pc of [50,95])assert(Math.abs(row["p"+pc]-q([...x],pc))<=.006)
  assert(Math.abs(row.mean-x.reduce((a,b)=>a+b,0)/x.length)<=.006)
}
assert.deepEqual(report(load("sensor-model")),load("results/simulation"))
console.log("verified 144 counter trials, 60 reaction trials, and 4000 synthetic streams")
