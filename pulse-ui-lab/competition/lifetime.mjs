import assert from "node:assert/strict"
import {readFileSync,writeFileSync,existsSync} from "node:fs"
import {join} from "node:path"
import {execFileSync} from "node:child_process"
import {digest} from "./bench.mjs"

// Diagnostic censoring only. Reuse the same memory-arm timestamps and frame decisions.
// This estimates an instantaneous timer, not a rerun of the live observer.
const dir=process.argv[2]
if(!dir)throw Error("node lifetime.mjs <run>")
execFileSync(process.execPath,["score.mjs","verify",dir],{windowsHide:true,timeout:25000})
const file=n=>join(dir,n)
const text=n=>readFileSync(file(n),"utf8")
const lines=n=>text(n).trim().split(/\r?\n/).map(s=>JSON.parse(s))
const proof=JSON.parse(text("summary.json"))
const unit=proof.meta.freq/1000
const app=Array.from({length:proof.meta.trials},()=>[])
for(const e of lines("app.jsonl"))if(e.at)app[e.trial].push(e)
const rows=lines("trace.jsonl").filter(t=>t.policy==="memory")
const round=n=>+n.toFixed(3)
const correct=(b,p)=>Math.hypot(b[0]+b[2]/2-p.x,b[1]+b[3]/2-p.y)<=3 &&
  Math.max(Math.abs(b[2]-p.side),Math.abs(b[3]-p.side))<=4

function score(ms){
  const r={good:0,bad:0,empty:0,riskHeld:0,visible:0,refused:0,stale:0,riskBox:0}
  for(const t of rows){
    const frames=app[t.trial],max=t.armed+585*unit
    const risk=["cross","cover","decoy"].includes(t.scene)?frames.find(e=>e.i>=4)?.at:undefined
    const cut=t.cut?.invalidated??t.expired??Infinity
    const until=Math.min(max,risk??Infinity,t.injection?cut:Infinity)
    r.visible+=(until-t.armed)/unit
    for(const [j,s] of t.samples.entries()){
      if(!s.marker)continue
      const expiry=ms?s.attempts.at(-1).origin+ms*unit:Infinity
      if(expiry<=s.published){r.refused++;continue}
      const next=t.samples[j+1]
      const end=Math.min(max,expiry,cut,next?.clears[0]??Infinity,next?.published??Infinity)
      if(risk && s.published>=risk)r.riskBox++
      else if(!correct(s.marker,frames.findLast(f=>f.at<=s.published)))r.stale++
      for(const [k,f] of frames.entries()){
        const dt=Math.min(end,until,frames[k+1]?.at??Infinity)-Math.max(s.published,f.at)
        if(dt>0)r[correct(s.marker,f)?"good":"bad"]+=dt/unit
      }
      if(risk)r.riskHeld+=Math.max(0,end-Math.max(s.published,risk))/unit
    }
  }
  r.empty=r.visible-r.good-r.bad
  for(const k of ["good","bad","empty"])r[k+"Pct"]=round(100*r[k]/r.visible)
  for(const k of ["good","bad","empty","visible","riskHeld"])r[k]=round(r[k])
  return r
}
const limits=[0,32,40,50,64,75]
const report={source:digest("lifetime.mjs"),evidence:digest(file("summary.json")),trials:rows.length,
  byLimit:Object.fromEntries(limits.map(t=>[t,score(t)]))}
for(const k of ["good","bad","empty","riskHeld","stale","riskBox"])assert.equal(report.byLimit[0][k],proof.all.memory[k],k)
for(const k of ["good","bad","riskHeld"])for(let i=2;i<limits.length;i++)
  assert.ok(report.byLimit[limits[i]][k]>=report.byLimit[limits[i-1]][k])
const out=file("lifetime.json")
if(existsSync(out))assert.deepEqual(JSON.parse(text("lifetime.json")),report)
else writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx"})
console.log(JSON.stringify(report.byLimit))
