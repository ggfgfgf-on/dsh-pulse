import {createHash} from "node:crypto"
import {readFileSync,writeFileSync} from "node:fs"
import assert from "node:assert/strict"
import {config,data,base,rand} from "./prepare.js"
import {MODES} from "./servo.js"
import {evaluate} from "./test/run-servo.js"
import {learnedClock} from "./trained.js"
const read=p=>JSON.parse(readFileSync(p,"utf8"))
const lock=read("fit/locked.json")
for(const [p,expected] of Object.entries(lock.sha256))assert.equal(createHash("sha256").update(readFileSync(p)).digest("hex"),expected,p)
const map=new Map()
for(const s of ["train","val","test"]){
  const [start,n]=config.splits[s];for(let i=0;i<3;i++)for(let k=0;k<n;k++){
    const seed=start+i*config.byScenarioStride+k;assert(!map.has(seed));map.set(seed,s)
  }
}
const entries=MODES.map(id=>({id,model:id,factory:undefined}))
const groups={constant:[],liquid:[]}
for(const item of lock.selected){
  const {mode,seed}=item;const id=`fit-${mode}-${seed}`,params=read(item.path).models[item.i]
  if(item.i===lock.best[mode].i)assert.deepEqual(params,read(mode+"-candidate.json"))
  entries.push({id,model:mode,factory:()=>learnedClock(params)})
  groups[mode].push(id)
}
const mean=l=>l.reduce((a,b)=>a+b,0)/l.length
const clip3=x=>+x.toFixed(3)
const scores={}, samples={},sig={}
for(const [i,name] of config.scenarios.entries()){
  const trials=Array.from(data("test",i));const tapes=trials.map(x=>x.tr);const hash=createHash("sha256")
  for(const tr of tapes)hash.update(JSON.stringify(tr));sig[name]=hash.digest("hex")
  scores[name]={};samples[name]=[]
  for(const {id,model,factory} of entries){
    const res=evaluate(tapes,model,base,factory);delete res.mode;scores[name][id]=res
    assert.equal(res.events,scores[name].fixed125.events);assert.equal(res.decoys,scores[name].fixed125.decoys)
    assert(res.captures<=tapes.length*(3+Math.floor(950*16/80)))
    for(let j=0;j<tapes.length;j++){
      const one=evaluate([tapes[j]],model,base,factory)
      const r=samples[name][j]??={seed:trials[j].seed,events:one.events,loss:{}}
      assert(one.events===r.events&&one.events>0);r.loss[id]=one.loss
    }
  }
  for(const [m,ids]of Object.entries(groups)){
    const rows=ids.map(id=>scores[name][id]), summary={}
    for(const k of Object.keys(rows[0]))summary[k]=clip3(mean(rows.map(r=>r[k])))
    scores[name]["mean-"+m]=summary
  }
}
const refs={trainedConstant:groups.constant,oldLiquid:["liquid"],adaptive:["adaptive"],fixed80:["fixed80"],oldConstant:["constant"]}
const all=Object.keys(refs);const rowsByScenario=config.scenarios.map(key=>samples[key].map(t=>{
  const avg=ids=>mean(ids.map(id=>t.loss[id])),ours=avg(groups.liquid)
  return [t.events,...all.map(k=>(ours-avg(refs[k]))*t.events)]
}))
const rng=rand(692164),draws=Array.from({length:4},()=>all.map(()=>[]))
for(let b=0;b<config.bootstrap;b++){
  const macro=all.map(()=>0)
  rowsByScenario.forEach((rows,i)=>{
    const sum=all.map(()=>0);let n=0
    for(let k=0;k<rows.length;k++){
      const t=rows[Math.floor(rng()*rows.length)];n+=t[0]
      for(let l=0;l<sum.length;l++)sum[l]+=t[l+1]
    }
    for(let l=0;l<sum.length;l++){draws[i][l].push(sum[l]/n);macro[l]+=sum[l]/n/3}
  })
  macro.forEach((x,k)=>draws[3][k].push(x))
}
const paired={};const macro=Object.fromEntries(Object.keys(scores.standard).map(k=>[k,clip3(mean(Object.values(scores).map(x=>x[k].loss)))]))
for(const [i,s] of [...config.scenarios,"macro"].entries()){
  const cost=id=>i===3?macro[id]:scores[s][id].loss
  paired[s]={};all.forEach((ref,k)=>{
    const dist=draws[i][k].sort((a,b)=>a-b);const q=p=>clip3(dist[Math.floor(p*dist.length)])
    paired[s][ref]={delta:clip3(cost("mean-liquid")-mean(refs[ref].map(cost))),ci95:[q(.025),q(.975)]}
  })
}
const report={clock:"synthetic ms from signal to usable sample, 300 per missed; mean-* = arithmetic mean of three seed metrics, not pooled quantiles",
  uncertainty:"paired bootstrap of whole traces, weighted by signals within scenario, seeds averaged, CI conditional on seeds; scenario-balanced macro; rounded per-trace costs",sig,scores,macro,paired}
writeFileSync("fit/test-results.json",JSON.stringify(report,null,2))
writeFileSync("fit/paired-samples.json",JSON.stringify(samples))
console.log(JSON.stringify({macro,paired}))
