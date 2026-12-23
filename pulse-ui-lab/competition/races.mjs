import assert from "node:assert/strict"
import {execFileSync} from "node:child_process"
import {join} from "node:path"
import {existsSync,readFileSync,writeFileSync} from "node:fs"
import {digest,policies} from "./bench.mjs"

// Separate races within the final acquisition from events after it. Never give
// this journal back to the observer. A crossing is not necessarily a new twin.
const dir=process.argv[2]
if(!dir)throw Error("node races.mjs <run>")
execFileSync(process.execPath,["score.mjs","verify",dir],{windowsHide:true,timeout:25000})
const file=n=>join(dir,n)
const read=n=>readFileSync(file(n),"utf8")
const lines=n=>read(n).trim().split(/\r?\n/).map(line=>JSON.parse(line))
const score=JSON.parse(read("summary.json"))
const app=Array.from({length:score.meta.trials},()=>[])
for(const f of lines("app.jsonl"))if(f.at)app[f.trial].push(f)
function empty(){return {before:0,during:0,after:0,atRisk:0,capturedRisk:0,priorEvidence:0}}
const report=Object.fromEntries(policies.map(k=>[k,{total:empty(),proofs:{},zoomMotion:0,zoomOnRepeat:0,examples:[]}]))
for(const t of lines("trace.jsonl")){
  const events=app[t.trial]
  const hazard=["cross","cover","decoy"].includes(t.scene)
  const r=report[t.policy]
  if(t.scene==="zoom" && t.samples.at(-1).reason==="motion"){
    const inputs=t.samples.flatMap(s=>s.attempts.map((_,i)=>s.captures[i].revision))
    r.zoomMotion++;if(inputs.at(-1)===inputs.at(-2))r.zoomOnRepeat++
  }
  for(const [i,s] of t.samples.entries()){
    if(!s.marker)continue
    const [x,y,w,h]=s.marker, last=s.captures.at(-1)
    const match=events.find(f=>f.revision===s.captures[s.attempts.length-1].revision)
    const confirm=events.find(f=>f.revision===last.revision)
    const actual=events.findLast(f=>f.at<=s.published)
    if(!match||!confirm)continue
    const different=f=>Math.hypot(x+w/2-f.x,y+h/2-f.y)>3 || Math.max(Math.abs(w-f.side),Math.abs(h-f.side))>4
    const invalid=f=>(hazard&&f.i>=4)||different(f)
    if(different(match)||!invalid(actual))continue
    const start=events.find(f=>f.at>=match.at && f.at<=s.published && invalid(f)).at
    const phase=start<=last.start?"before":start<=last.end?"during":"after"
    const proof=s.attempts.at(-1).proof??"local"
    for(const v of [r.total,(r.proofs[proof]??=empty())]){
      v[phase]++
      if(hazard&&actual.i>=4){
        v.atRisk++
        if(confirm.i>=4)v.capturedRisk++
        else v.priorEvidence++
      }
    }
    if(r.examples.length<4)r.examples.push({trial:t.trial,i,proof,phase,confirm:confirm.i,current:actual.i})
  }
}
for(const p of policies){
  const a=score.all[p], t=report[p].total
  assert.equal(t.before+t.during+t.after,a.stale+a.riskBox)
  assert.equal(t.atRisk,a.riskBox)
  console.log(p,JSON.stringify(t),report[p].zoomMotion,report[p].zoomOnRepeat)
}
const data={source:digest("races.mjs"),summary:digest(file("summary.json")),report}
const out=file("races.json")
if(existsSync(out))assert.deepEqual(JSON.parse(read("races.json")),data)
else writeFileSync(out,JSON.stringify(data,null,2)+"\n",{flag:"wx"})
