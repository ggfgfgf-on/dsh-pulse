import {readFileSync,writeFileSync} from "node:fs"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {tape,evaluate} from "./test/run-servo.js"
import {learnedClock} from "./trained.js"
const load=p=>JSON.parse(readFileSync(p,"utf8")), cfg=load("plan.json"),done=load("run/complete.json")
const digest=p=>createHash("sha256").update(readFileSync(p)).digest("hex")
assert.equal(done.steps,cfg.steps);assert.equal(done.models,6);assert.equal(done.sampledEpisodes,cfg.steps*6*cfg.directions*2*3*cfg.batchPerScenario)
assert.deepEqual(done.changed,[116,116,116,212,212,212])
const training=load("run/curves.json");assert.equal(training.length,cfg.steps)
training.forEach((x,j)=>{assert.equal(x.step,j+1);assert(x.gradNorm.every(n=>Number.isFinite(n)&&n>0))})
const seeds=new Set();for(const [start,n]of Object.values(cfg.split))for(let i=0;i<3;i++)for(let j=0;j<n;j++){
 const s=start+i*cfg.stride+j;assert(!seeds.has(s));seeds.add(s)
}
const [first,n]=cfg.split.validation
const validation=cfg.scenarios.map((s,i)=>Array.from({length:n},(_,j)=>tape(first+i*cfg.stride+j,s)))
const choices=[],pathList=[],scores=[],previous=load("initial.json")
for(let step=0;step<=cfg.steps;step+=cfg.saveEvery){
 const path=`run/step-${String(step).padStart(3,"0")}.json`;pathList.push(path)
 const snap=load(path);assert.equal(snap.step,step);assert.equal(snap.models.length,6)
 snap.models.forEach((p,i)=>{
    assert.equal(p.mode,previous[i].mode);assert.equal(p.seed,previous[i].seed)
    if(!step)for(const name of ["core","tau_logit","bias","head","offset",...(p.mode==="liquid"?["gate","gatebias"]:[])]){
      const prev=previous[i][name].flat();assert(p[name].flat().every((v,j)=>Math.abs(v-prev[j])<1e-6))
    }
    const rows=validation.map(tapes=>evaluate(tapes,p.mode,{},()=>learnedClock(p)))
    const cost=rows.reduce((a,v)=>a+v.loss,0)/3
    const entry={step,i,mode:p.mode,seed:p.seed,path,cost,rows};scores.push(entry)
    if(!choices[i]||cost<choices[i].cost)choices[i]=entry
 })
}
const single={};for(const key of cfg.methods){const best=choices.filter(x=>x.mode===key).sort((a,b)=>a.cost-b.cost||a.step-b.step)[0]
  single[key]=best;writeFileSync(key+"-selected.json",JSON.stringify(load(best.path).models[best.i],null,2))
}
const files=["plan.json","initial.json","servo.js","servo-model.json","test/run-servo.js","trained.js","prepare.js","train.py","select.js","report.js","window.js","OwnWindow.cs","capture.py","data/meta.json","run/curves.json","run/complete.json",...pathList]
writeFileSync("run/validation.json",JSON.stringify(scores,null,2))
writeFileSync("run/locked.json",JSON.stringify({choices,single,hash:Object.fromEntries(files.map(p=>[p,digest(p)]))},null,2),{flag:"wx"})
console.log(choices.map((v,i)=>[v.mode,v.seed,v.step,scores[i].cost.toFixed(3),v.cost.toFixed(3)]))
