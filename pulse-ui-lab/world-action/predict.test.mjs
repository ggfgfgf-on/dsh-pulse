import test from "node:test"
import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {predict} from "./predict.mjs"

const model=JSON.parse(await readFile(new URL("model.json",import.meta.url)))
const environment="branch-board-v1",state={status:"ready",x:160,v:130}
const input={model,state,environment}

test("unobserved labels cannot replace the state or enter a prediction",()=>{
  for(const extra of [{seed:8},{fault:"refused"},{actual:126},{lag:15},{goal:123},{receipt:"applied"}]){
    assert.equal(predict({...input,...extra}).kind,"abstain")
    assert.equal(predict({...input,state:{...state,...extra}}).kind,"abstain")
  }
  assert.equal(predict({...input,environment:"other"}).kind,"abstain")
  for(const st of [{status:"interrupted"},{...state,v:NaN},{...state,x:-1},{...state,v:0}])
    assert.equal(predict({...input,state:st}).kind,"abstain")
})

test("same prefix, distinct conditional effects; waiting cannot affect the earlier observation",()=>{
  for(const v of [-155,145]){
    const outcome=predict({...input,state:{...state,v}})
    assert.equal(outcome.verified,false);assert.equal(outcome.historical,true)
    const rows=Object.fromEntries(outcome.branches.map(b=>[b.action,b.steps]))
    assert.equal(rows.wait100[0].x,rows.coast[0].x)
    const points=[rows.coast,rows.wait100,rows.brake,rows.reverse].map(row=>Math.sign(v)*(row.at(-1).x-state.x))
    assert.ok(points[0]>points[1] && points[1]>points[2] && points[2]>points[3])
    assert.ok(points[3]<0)
  }
})

test("the target, task policy and actuation are absent from the forecast interface",()=>{
  const a=predict(input),b=predict(structuredClone(input))
  assert.deepEqual(a,b);assert.ok(!a.chosen && !a.executed && !a.receipt)
  for(const branch of a.branches){
    assert.deepEqual(branch.steps.map(s=>s.afterMs),[100,200,300])
    assert.ok(branch.steps.every(s=>Number.isFinite(s.x) && s.radiusPx>0))
  }
})
