import {readFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {belief} from "./belief.mjs"
import {reconcile} from "./reconcile.mjs"
import {binding} from "./binding.mjs"

const load=async name=>JSON.parse(await readFile(new URL(name+".json",import.meta.url)))
const [name="first",number="5",slot="1",flag]=process.argv.slice(2)
const g=Number(number)-1,j=Number(slot)-1
if(!["first","second"].includes(name)||!Number.isInteger(g)||g<0||g>=48||!Number.isInteger(j)||j<0||j>=8||
   ![undefined,"--audit"].includes(flag))throw Error("node example.mjs first|second <1..48> <1..8> [--audit]")
const [pack,model]=await Promise.all([load(name+"-inputs"),load("model")])
let memory={...binding(name,g,j),model},review
for(const observation of pack.groups[g][j]){
  const {seq,at}=observation
  const r=belief({observation,memory,meta:{seq,elapsedMs:at,remainingMs:500-at,checksLeft:4-seq}})
  if(r.status==="handoff")throw Error(r.reason)
  const h=r.memory?.history??r.value.history
  if(r.value?.reported)console.log(at,"ms · 通知报告",r.value.reported)
  else console.log(at,"ms · 排队 / 生效待通知 / 生效无通知 / 拒绝",h.at(-1).p.map(v=>(v*100).toFixed(1)+"%").join(" / "))
  if(r.status==="done"){review=r.value;break}
  memory=r.memory
}
assert.ok(review?.needsAudit && !review.verified)
console.log("复查状态：",review.status==="unresolved"?"未决":"收到报告，仍需对账")
if(flag==="--audit"){
  const {ledger,receipts,changes,attempts}=(await load(name+"-labels")).records[g][j]
  const audit={...binding(name,g,j),at:500,ledger,receipts,changes,attempts}
  const result=reconcile({review,audit})
  console.log("独立测试账本：",result.reported??"未决")
}
