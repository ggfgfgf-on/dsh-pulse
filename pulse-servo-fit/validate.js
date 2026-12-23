import {readFileSync,writeFileSync} from "node:fs"
import {createHash} from "node:crypto"
import {config,data,base} from "./prepare.js"
import {evaluate} from "./test/run-servo.js"
import {learnedClock} from "./trained.js"
import assert from "node:assert/strict"
const read=f=>JSON.parse(readFileSync(f,"utf8"))
const hash=f=>createHash("sha256").update(readFileSync(f)).digest("hex")
const done=read("fit/complete.json"), changes=read("fit/updated.json")
const history=readFileSync("fit/epochs.jsonl","utf8").trim().split("\n").map(JSON.parse)
assert.equal(done.epochs,config.epochs);assert.equal(history.length,config.epochs)
assert.equal(done.steps,config.epochs*done.trainSeq/config.batch)
assert.equal(done.models,config.seeds.length*config.models.length)
history.forEach((r,i)=>{assert.equal(r.epoch,i+1);for(const name of ["trainMse","valMse","rmsGrad"]){
  assert.equal(r[name].length,done.models);assert(r[name].every(x=>Number.isFinite(x)&&x>0))
}})
assert.equal(changes.length,done.models); for(const [i,x] of changes.entries()){
  assert(x.core && x.tau_logit && x.head && (i<3 || x.gate));assert(Object.values(x).every(g=>g.moved>0))
}
const scenarios=config.scenarios.map((_,i)=>Array.from(data("val",i),x=>x.tr))
const candidates=[], selected=[]
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
for(let e=config.checkpointEvery;e<=config.epochs;e+=config.checkpointEvery){
  const path=`fit/epoch-${String(e).padStart(2,"0")}.json`,model=read(path);assert.equal(model.epoch,e);assert.equal(model.models.length,done.models)
  for(const [i,weights] of model.models.entries()){
    const mode=config.models[Math.floor(i/config.seeds.length)],seed=config.seeds[i%config.seeds.length]
    assert.equal(mode,weights.mode);assert.equal(seed,weights.seed)
    const metrics=scenarios.map(tapes=>evaluate(tapes,mode,base,()=>learnedClock(weights)))
    const valCost=avg(metrics.map(r=>r.loss))
    const row={e,i,mode,seed,path,valCost,valMse:history[e-1].valMse[i],metrics}
    if(!selected[i]||selected[i].valCost>valCost)selected[i]=row
    candidates.push(row)
  }
}
const best={} ;for(const r of selected){
  if(!best[r.mode] || best[r.mode].valCost>r.valCost)best[r.mode]=r
}
const spec=["train.py","plan.json","trained.js","servo.js","servo-model.json","test/run-servo.js","prepare.js","validate.js","evaluate.js","data/stats.json","fit/epochs.jsonl",...new Set(candidates.map(x=>x.path))]
for(const [key,r]of Object.entries(best))writeFileSync(`${key}-candidate.json`,JSON.stringify(read(r.path).models[r.i],null,2))
writeFileSync("fit/validation.json",JSON.stringify(candidates,null,2))
const lock={selected,best,sha256:Object.fromEntries(spec.map(p=>[p,hash(p)]))}
writeFileSync("fit/locked.json",JSON.stringify(lock,null,2),{flag:"wx"})
console.log(JSON.stringify({done,choices:selected.map(r=>[r.mode,r.seed,r.e,r.valCost,r.valMse]),best:[best.constant.seed,best.liquid.seed]}))
