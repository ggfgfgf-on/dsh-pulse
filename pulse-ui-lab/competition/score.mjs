import assert from "node:assert/strict"
import {readFileSync,writeFileSync} from "node:fs"
import {join} from "node:path"
import {execFileSync} from "node:child_process"
import {digest,policies} from "./bench.mjs"
import {grade} from "./grade.mjs"

const [mode,dir]=process.argv.slice(2)
assert.ok(["score","verify"].includes(mode)&&dir,"node score.mjs score|verify <folder>")
execFileSync(process.execPath,["bench.mjs","verify",dir],{windowsHide:true,timeout:25000})
const file=n=>join(dir,n)
const read=n=>readFileSync(file(n),"utf8")
const lines=n=>read(n).trim().split(/\r?\n/).map(s=>JSON.parse(s))
const manifest=JSON.parse(read("manifest.json"))
const data=grade({manifest,app:lines("app.jsonl"),trace:lines("trace.jsonl")})
const result={hashes:[digest("grade.mjs"),digest("score.mjs"),digest(file("manifest.json"))],...data}
if(mode==="score")writeFileSync(file("summary.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(JSON.parse(read("summary.json")),result,"modified summary")
for(const p of policies){
  const a=data.all[p]
  console.log(p,JSON.stringify({pass:a.pass,covered:a.covered,grabs:a.grabs,good:a.goodPct,bad:a.badPct,
    empty:a.emptyPct,risk:a.riskBox,failures:a.failures}))
}
