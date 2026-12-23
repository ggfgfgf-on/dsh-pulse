import {score,sensor,TTL,hintStream} from "../sensor.js"
import { readFileSync } from "node:fs"
import {fileURLToPath} from "node:url"
import {resolve} from "node:path"

// Synthetic event simulator. Split by complete stream, not by neighbouring tokens.
function rng(seed) {return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)}
export function traces(seed,n,shift=false) {
  const rand=rng(seed), int=n=>Math.floor(rand()*n), pick=a=>a[int(a.length)]
  return Array.from({length:n},()=>{
    const id=String(1+int(48)), v=int(10), stop=rand()<.075
    const full= v<4?"press "+id:v<6?"scroll "+id+pick([" up"," down"]):v<8?"fill "+id+" "+"字".repeat(1+int(shift?55:24)):pick(["done","refresh","say 稍候","point 404 330"])
    const target=/^(?:press|scroll|fill) /.test(full)&&!stop
    const body=(rand()<.22?"say 正在核对\n":"")+full+"\n"
    const text=stop?body.slice(0,1+int(body.length-1)):body
    const rate=(shift?15:5)+rand()*(shift?72:37), max=shift?pick([1,1,2,4,12]):pick([1,2,3,4,6])
    let time=0, position=0, tail="";const chunks=[]
    while(position<text.length){
      const size=1+int(max), slice=text.slice(position,position+size);position+=size
      time+=rate*(.55+.9*rand())+(rand()<(shift?.12:.025)?90+int(80):0)
      tail=(tail+slice).split("\n").at(-1)
      chunks.push({tail, size:slice.length, time})
    }
    return {chunks, end:time, target}
  })
}

export function fit(){
  const rand=rng(8119), w=Array.from({length:97},()=>rand()-.5), h=new Float64Array(8)
  const samples=[]
  for(const t of traces(6147,4500)){
    const sample=sensor()
    for(const c of t.chunks){
      const x=sample(c.tail,c.size,c.time);if(!x)continue
      const d=t.end-c.time; samples.push([x,t.target&&d<=TTL?Math.min(1,d/28):0])
    }
  }
  // SGD on binary cross entropy with a soft target for partial latency overlap.
  for(let e=0;e<18;e++){
    const step=.032/(1+e*.12)
    for(let i=0;i<samples.length;i++){
      const [x,y]=samples[Math.floor(rand()*samples.length)], err=score(x,w,h)-y
      for(let j=0;j<8;j++){
        const d=step*err*w[88+j]*(1-h[j]*h[j]); for(let k=0;k<10;k++)w[j*10+k]-=d*x[k]
        w[80+j]-=d;w[88+j]-=step*err*h[j]
      }
      w[96]-=step*err
    }
  }
  return w.map(x=>+x.toFixed(7))
}

export function simulate(trials,policy,weights,threshold,readMs=30){
  let used=0,hints=0,n=0,extra=0, waits=[]
  for(const trial of trials){
    let at, t;const step=hintStream(policy,weights,threshold,()=>{at=t})
    for(const c of trial.chunks){t=c.time;step(c.tail,c.size,t)}
    if(at!==undefined)hints++
    const lead=trial.end-at
    const usable=trial.target && lead>0 && lead<=TTL
    if(usable)used++;else if(at!==undefined)extra++
    if(trial.target){n++;waits.push(usable?Math.max(0,readMs-lead):readMs)}
  }
  waits.sort((a,b)=>a-b)
  const mean=waits.reduce((a,b)=>a+b,0)/n
  return {n,hints,used,extra,meanMs:+mean.toFixed(3),p50Ms:+waits[Math.ceil(n*.5)-1].toFixed(3),p95Ms:+waits[Math.ceil(n*.95)-1].toFixed(3)}
}

export function train(){
  const weights=fit(), val=traces(7999,1400);let best=Infinity,threshold=0
  for(let i=1;i<20;i++){
    const r=simulate(val,"net",weights,i/20),cost=r.meanMs+10*r.extra/r.n
    if(cost<best){best=cost;threshold=i/20}
  }
  return {weights,threshold}
}

export function report(model){
  const all={}
  for (const [label,seed,shift] of [["standard",1188,false],["shifted",4087,true]]) {
    const cases=traces(seed,2000,shift); const table={}
    for(const policy of ["off","early","rule","net"]) table[policy]=simulate(cases,policy,model.weights,model.threshold)
    all[label]=table
  }
  return {input:"synthetic text-delta, 2000 streams each; read=30ms, TTL=80ms; no live API", ...all}
}

if(resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.includes("--train"))console.log(JSON.stringify(train()))
  else {
    const model=JSON.parse(readFileSync(new URL("../sensor-model.json",import.meta.url),"utf8"))
    console.log(JSON.stringify(report(model),null,2))
  }
}
