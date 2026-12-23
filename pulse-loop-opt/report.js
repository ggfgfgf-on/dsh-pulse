import {readFileSync,writeFileSync} from "node:fs"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {tape,evaluate} from "./test/run-servo.js"
import {Cadence} from "./servo.js"
import {learnedClock} from "./trained.js"
import {loadWindows,replay} from "./window.js"
const read=p=>JSON.parse(readFileSync(p,"utf8")), cfg=read("plan.json"),lock=read("run/locked.json"),weights=read("servo-model.json")
const sha=p=>createHash("sha256").update(readFileSync(p)).digest("hex")
for(const [p,h]of Object.entries(lock.hash))assert.equal(sha(p),h,p)
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length,rd=v=>+v.toFixed(4)
const q=(xs,k)=>xs.length?xs.slice().sort((a,b)=>a-b)[Math.ceil(k*xs.length)-1]:null
const methods={},groups={}
for(const k of ["fixed125","fixed80","adaptive","liquid","constant"])methods[k]=()=>new Cadence(k,weights[k])
for(const [i,r]of lock.choices.entries()){
  for(const stage of ["pre","post"]){
    const p=read(stage==="pre"?"run/step-000.json":r.path).models[i],name=stage+"-"+p.mode,key=name+"-"+p.seed
    methods[key]=()=>learnedClock(p);(groups[name]??=[]).push(key)
  }
}
const scenarios=cfg.scenarios,realNames=cfg.window.types
const labels=[...Object.keys(methods),...Object.keys(groups)]
function summarize(scene,agg,samples){
  for(const [name,ids] of Object.entries(groups)){
    const cols=["loss","hz","p50","p95","missed","events","late","captures","busyPct"]
    agg[name]=Object.fromEntries(cols.map(k=>[k,rd(avg(ids.map(id=>agg[id][k])))]))
    for(const s of samples)s.c[name]=avg(ids.map(id=>s.c[id]))
  }
  return {scene,agg,samples}
}
function sim(i){
  const [first,n]=cfg.split.test, scenario=scenarios[i],hash=createHash("sha256")
  const tapes=Array.from({length:n},(_,k)=>tape(first+i*cfg.stride+k,scenario))
  const samples=tapes.map((t,j)=>{hash.update(JSON.stringify(t));return {id:first+i*cfg.stride+j,n:t.events.filter(x=>x.kind==="signal").length,c:{}}})
  const agg={}
  for(const [id,create]of Object.entries(methods)){
    const r=evaluate(tapes,id,{},create);delete r.mode;agg[id]=r
    assert(r.captures<=192*n)
    for(const [j,t]of tapes.entries()){const x=evaluate([t],id,{},create);assert.equal(x.events,samples[j].n);samples[j].c[id]=x.loss}
  }
  return {...summarize(scenario,agg,samples),hash:hash.digest("hex")}
}
function win(ws,i){
  const sub=ws.filter(t=>t.id%3===i),agg={},samples=sub.map(t=>({id:t.id,n:t.events.filter(e=>e.kind==="signal").length,c:{}}))
  for(const [id,create]of Object.entries(methods)){
    const runs=sub.map(t=>replay(t,create()));const hits=runs.flatMap(x=>x.delays),all=runs.flatMap(x=>x.all)
    const captures=runs.reduce((s,r)=>s+r.counts,0),span=runs.length*cfg.window.duration
    agg[id]={events:all.length,missed:all.length-hits.length,late:runs.reduce((a,r)=>a+r.late,0),p50:q(hits,.5),p95:q(hits,.95),loss:rd(avg(all)),captures,hz:rd(captures*1e3/span),busyPct:rd(100*runs.reduce((a,r)=>a+r.work,0)/span),falseAlarms:runs.reduce((s,r)=>s+r.decoyAlarms,0)}
    runs.forEach((r,k)=>{assert(r.all.length>0 && r.all.length===samples[k].n);samples[k].c[id]=avg(r.all)})
  }
  return summarize(realNames[i],agg,samples)
}

function pack(rows,seed){
  function random(){return (seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296}
  const macro=Object.fromEntries(labels.map(key=>[key,rd(avg(rows.map(g=>g.agg[key].loss)))]))
  const contrasts=[["post-liquid","pre-liquid"],["post-constant","pre-constant"],["post-liquid","post-constant"],["post-liquid","adaptive"],["post-liquid","fixed80"]]
  const paired=contrasts.map(([model,ref])=>{
    const dist=[];const diffs=rows.map(g=>g.samples.map(x=>[x.n,x.n*(x.c[model]-x.c[ref])]))
    for(let i=0;i<cfg.ciCount;i++){
      dist.push(avg(diffs.map(tr=>{let n=0,d=0;for(let j=0;j<tr.length;j++){const a=tr[Math.floor(random()*tr.length)];n+=a[0];d+=a[1]}return d/n})))
    }
    return {model,ref,delta:rd(macro[model]-macro[ref]),interval:[rd(q(dist,.025)),rd(q(dist,.975))]}
  })
  return {macro,paired,scenes:rows.map(({samples,...rest})=>rest)}
}
cfg.ciCount=2000
const synth=scenarios.map((s,i)=>sim(i))
const windows=loadWindows(cfg.window), real=realNames.map((_,i)=>win(windows,i))
const result={method:"time to usable observation, missed or late 300 ms, scenario-balanced, avg of 3 training seeds per method; not click latency",
  simulation:pack(synth,9017),windows:pack(real,831),ownWindowFrames:windows.reduce((n,w)=>n+w.frames.length,0),windowSha:sha("data/own-window.csv.gz")}
writeFileSync("run/results.json",JSON.stringify(result,null,2))
writeFileSync("run/samples.json",JSON.stringify([...synth,...real].map(g=>[g.scene,g.samples])))
for(const k of ["simulation","windows"]){const {macro,paired}=result[k];console.log(k,JSON.stringify({macro,paired}))}
console.log("frames",result.ownWindowFrames)
