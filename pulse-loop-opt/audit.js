import {readFileSync,writeFileSync} from "node:fs"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {execFileSync} from "node:child_process"
import {loadWindows} from "./window.js"
import {TrainableCell,learnedClock} from "./trained.js"
const read=f=>JSON.parse(readFileSync(f,"utf8"))
const cfg=read("plan.json"),r=read("run/results.json"),lock=read("run/locked.json"),tr=read("run/samples.json")
const hash=f=>createHash("sha256").update(readFileSync(f)).digest("hex")
const payload=JSON.parse(execFileSync("python",["-B","check.py"],{encoding:"utf8",maxBuffer:4000000}))
const closed=read("run/complete.json"),log=read("run/curves.json"),val=read("run/validation.json")
assert.equal(closed.steps,96);assert.equal(log.length,96);assert.equal(val.length,54)
for(const [f,h] of Object.entries(lock.hash))assert.equal(hash(f),h,f)
assert.equal(hash("data/train.f32"),read("data/meta.json").hash)
assert.equal(hash("data/own-window.csv.gz"),r.windowSha)
let maximum=0,scored=0
for(const s of lock.choices){
  const candidates=val.filter(x=>x.i===s.i).sort((x,y)=>x.cost-y.cost||x.step-y.step);assert.deepEqual(s,candidates[0])
  const p=read(s.path).models[s.i],cell=new TrainableCell(p)
  if(s.i===lock.single[s.mode].i)assert.deepEqual(p,read(s.mode+"-selected.json"))
  for(const [j,feat]of payload.features.entries()){
    const y=cell.step(...feat,payload.dt[j])[0];maximum=Math.max(maximum,Math.abs(y-payload.predictions[j][s.i]));scored++
  }
  const loop=learnedClock(p);for(let j=0;j<1000;j++){const d=loop.observe({ms:48*j,delta:(j%51)/50,pending:j%7===0,workMs:j%32});assert(d>=32&&d<=160&&Number.isInteger(d))}
  assert.equal(loop.observe({ms:1,delta:NaN,pending:true,workMs:5}),125)
}
assert(maximum<1e-4)
const data=loadWindows(cfg.window),frames=data.reduce((s,t)=>s+t.frames.length,0);assert.equal(frames,r.ownWindowFrames)
const rows=Object.fromEntries(tr);let n=0;const counts={}
for(const key of ["simulation","windows"]){
  const report=r[key];counts[key]=0
  for(const {scene,agg}of report.scenes){
    const traces=rows[scene],events=traces.reduce((s,a)=>s+a.n,0);counts[key]+=events
    assert.equal(traces.length,key==="simulation"?256:8)
    for(const [k,v] of Object.entries(agg)){
      assert.equal(v.events,events);const per=traces.reduce((s,r)=>s+r.n*r.c[k],0)/events;assert(Math.abs(per-v.loss)<.011);n++
    }
  }
  for(const [k,v] of Object.entries(report.macro))assert(Math.abs(v-report.scenes.reduce((s,a)=>s+a.agg[k].loss,0)/3)<.00011)
}
const out={forwardSteps:scored,maxScoreDifference:maximum,frames,counts,verifiedScenarioMetrics:n,validationCheckpoints:val.length,pairedTraces:tr.reduce((s,a)=>s+a[1].length,0)}
writeFileSync("run/audit.json",JSON.stringify(out,null,2));console.log(JSON.stringify(out))
