import {readFile} from "node:fs/promises"
import {estimate} from "./simple.mjs"
const get=async name=>JSON.parse(await readFile(new URL(name+".json",import.meta.url)))
const [which="missing",action="brake",option]=process.argv.slice(2)
const plan=await get("plan"),idx=plan.modes.indexOf(which)
if(idx<0 || !plan.actions.includes(action) || ![undefined,"--compare"].includes(option))
  throw Error("Usage: node example.mjs [ok|missing|refused|silent|late|lateMissing] [coast|brake|wait100|reverse] [--compare]")
const model=await get("model"),inputs=(await get("second-inputs"))[idx].filter(q=>q.action===action)
const messages={pending:"仍在等待",coast:"滑行",abstain:"证据不足",
  "reported-effect":"收到生效回执","reported-refusal":"收到拒绝回执",
  "motion-change":"轨迹已变，未收回执","no-change-yet":"未见动作效果，未收回执"}
for(const q of inputs){
  const {results:[r]}=estimate({domain:model.domain,model,cases:[q]})
  console.log(`+${q.atMs} ms · ${messages[r.status]} · 预计 +300 ms 的横坐标：${r.estimateX?.toFixed(2)??"未估计"}`)
}
if(option==="--compare"){
  const record=(await get("second-truth"))[idx];const label=record.outcomes.find(r=>r.action===action)
  const result=action==="coast"?"未请求":label.applied?"已生效":"被拒绝"
  console.log(`另行核对：${result}，+${record.end.toFixed(2)} ms 实测 x=${label.x}`)
}
