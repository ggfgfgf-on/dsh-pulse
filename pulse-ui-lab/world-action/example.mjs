// Read-only replay of one frozen snapshot. No host, window or input access.
import {readFile} from "node:fs/promises"
import {predict} from "./predict.mjs"
import assert from "node:assert/strict"

const [scenario="ok",option]=process.argv.slice(2)
if(!["ok","missing","reject"].includes(scenario)||![undefined,"--compare"].includes(option)){
  throw Error("Usage: node example.mjs [ok|missing|reject] [--compare]")
}
const read=async name=>JSON.parse(await readFile(new URL(name,import.meta.url)))
// Fixed indices, including the first example of each outcome. The model
// receives neither the selected example number nor its outcome category.
const i={reject:0,missing:1,ok:2}[scenario]
const [model,states]=await Promise.all([read("model.json"),read("hold-states.json")])
const state=states[i],prediction=predict({model,state,environment:"branch-board-v1"})
assert.equal(prediction.kind,"forecast")
console.log("观测（原图横坐标 px、速度 px/s）",state)
console.log("各分支水平位置估计，按应用逻辑时钟计时；不是执行回执。")
const names={coast:"滑行",brake:"立即制动",wait100:"等100ms制动",reverse:"反向"}
console.table(prediction.branches.map(b=>({动作:names[b.action],
  ...Object.fromEntries(b.steps.map(s=>[s.afterMs+" ms",s.x.toFixed(2)]))})))
if(option==="--compare"){
  const outcome=(await read("hold-truth.json"))[i]
  assert.equal(outcome.fault,scenario)
  console.log("独立读回：",{ok:"正常",missing:"执行了但回执缺失",reject:"应用拒绝"}[outcome.fault])
  console.table(prediction.branches.map(b=>({动作:names[b.action],实测:outcome.paths[b.action][2],
    末帧偏差:Math.abs(b.steps[2].x-outcome.paths[b.action][2]).toFixed(2)})))
}
