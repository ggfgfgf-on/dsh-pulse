import assert from "node:assert/strict"
import {readFileSync,writeFileSync} from "node:fs"
import {join} from "node:path"
import {createHash} from "node:crypto"
import {execFileSync} from "node:child_process"
import {plan} from "./bench.mjs"
import {grade} from "./grade.mjs"

const [mode,dir]=process.argv.slice(2)
assert.ok(["score","verify"].includes(mode) && dir,"node score.mjs score|verify <folder>")
execFileSync(process.execPath,["bench.mjs","verify",dir],{windowsHide:true,timeout:20000})
const file=name=>join(dir,name)
const lines=name=>readFileSync(file(name),"utf8").trim().split(/\r?\n/).map(s=>JSON.parse(s))
const digest=name=>createHash("sha256").update(readFileSync(name)).digest("hex")
const {meta,repeats}=JSON.parse(readFileSync(file("manifest.json")))
const summary=grade({plan:plan(repeats),meta,events:lines("app.jsonl"),traces:lines("trace.jsonl")})
const result={sources:[digest("grade.mjs"),digest("score.mjs"),digest(file("manifest.json"))],...summary}
if(mode==="score")writeFileSync(file("summary.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(JSON.parse(readFileSync(file("summary.json"))),result,"score changed")
const {scenes,all}=summary
const totals=Object.fromEntries(Object.entries(all).map(([k,a])=>[k,{pass:a.pass,coverage:a.coverage,
  attempts:a.attempts,miss:a.miss,wrong:a.wrong,stale:a.stale,riskBox:a.riskBox,postCut:a.postCut}]))
console.log(JSON.stringify({totals,passes:Object.fromEntries(Object.entries(scenes).map(([k,v])=>
  [k,[v.panel.pass,v.fast.pass,v.adaptive.pass]]))}))
