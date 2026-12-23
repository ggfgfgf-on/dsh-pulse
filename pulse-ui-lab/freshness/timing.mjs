import {readFileSync, writeFileSync, existsSync} from "node:fs"
import {join} from "node:path"
import {execFileSync} from "node:child_process"
import assert from "node:assert/strict"
import {digest, policies} from "./bench.mjs"

// Classify actual late positions by when the *first* intervening change was drawn.
// This is diagnostic timing, not knowledge available to the tracker.
const dir=process.argv[2]
if(!dir)throw Error("node timing.mjs <folder>")
execFileSync(process.execPath,["score.mjs","verify",dir],{windowsHide:true,timeout:25000})
const file=name=>join(dir,name)
const text=name=>readFileSync(file(name),"utf8")
const rows=name=>text(name).trim().split(/\r?\n/).map(s=>JSON.parse(s))
const summary=JSON.parse(text("summary.json"))
const app=Array.from({length:summary.meta.trials},()=>[])
for(const f of rows("app.jsonl"))if(f.at)app[f.trial].push(f)
const profiles=Object.fromEntries(policies.map(p=>[p,{before:0,during:0,after:0,examples:[]}]))
for(const trial of rows("trace.jsonl")){
  const frames=app[trial.trial], result=profiles[trial.policy]
  const risk=["cross","cover","decoy"].includes(trial.scene)
  for(const [j,s] of trial.samples.entries()){
    if(!s.marker)continue
    const [x,y,w,h]=s.marker
    const input=s.captures[s.attempts.length-1], last=s.captures.at(-1)
    const source=frames.find(f=>f.revision===input.revision)
    const current=frames.findLast(f=>f.at<=s.published)
    const inconsistent=f=>Math.hypot(x+w/2-f.x,y+h/2-f.y)>3 || Math.max(Math.abs(w-f.side),Math.abs(h-f.side))>4
    if(!source || inconsistent(source))continue
    const invalid=f=>(risk&&f.i>=4)||inconsistent(f)
    if(!invalid(current))continue
    const change=frames.find(f=>f.at>=source.at && f.at<=s.published && invalid(f))
    const moment=change.at<=last.start?"before":change.at<=last.end?"during":"after"
    result[moment]++
    if(result.examples.length<5)result.examples.push({trial:trial.trial,sample:j,scene:trial.scene,moment,
      lateMs:+((s.published-change.at)*1000/summary.meta.freq).toFixed(3)})
  }
}
for(const p of policies){
  const a=summary.all[p],c=profiles[p]
  assert.equal(c.before+c.during+c.after,a.stale+a.riskBox)
  console.log(p,c.before,c.during,c.after)
}
const output={script:digest("timing.mjs"),summary:digest(file("summary.json")),profiles}
if(existsSync(file("timing.json")))assert.deepEqual(JSON.parse(text("timing.json")),output)
else writeFileSync(file("timing.json"),JSON.stringify(output,null,2)+"\n",{flag:"wx"})
