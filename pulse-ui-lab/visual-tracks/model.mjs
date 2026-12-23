import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {Reservoir} from "../../dsh-pulse/servo.js"
const rows=JSON.parse(await readFile("results.json")),round=x=>+x.toFixed(5),clip=x=>Math.min(1.1,Math.max(-1.1,x))
// Same regularised readout as test/run-servo.js; the observation scheduler is never invoked.
function ridge(samples){
  const m=12,G=Array.from({length:m},(_,i)=>Float64Array.from({length:m+1},(_,j)=>i===j?.7:0))
  for(const {x,y} of samples){for(let i=0;i<m;i++){
    for(let j=0;j<m;j++)G[i][j]+=x[i]*x[j]
    G[i][m]+=x[i]*y
  }}
  for(let i=0;i<m;i++){
    const d=G[i][i];for(let j=i;j<=m;j++)G[i][j]/=d
    for(let k=0;k<m;k++)if(k!==i){let a=G[k][i];for(let j=i;j<=m;j++)G[k][j]-=a*G[i][j]}
  }
  return G.map(row=>+row[m].toFixed(9))
}

const dot=(x,w)=>x.reduce((v,z,i)=>v+z*w[i],0)
function measurements(r,slot){
  const series=[],cells=Array.from({length:2},()=>[new Reservoir(false),new Reservoir(true)]);let history=[]
  for(const f of r.rows){
    const [state,b]=f.tracks[2][slot]
    if(!b){series.push(null);history=[];for(const pair of cells)for(const c of pair)c.reset();continue}
    const center=[(b[0]+b[2])/2,(b[1]+b[3])/2],prev=history.at(-1),t=f.t
    history=history.filter(p=>t-p.t<=150);const first=history[0],dt=prev?t-prev.t:0
    const feature=prev&&first?center.map((x,k)=>{
      const slope=clip((x-first.center[k])/(t-first.t)),recent=clip((x-prev.center[k])/dt)
      return {slope,design:cells[k].map(c=>c.step(slope,recent,Math.min(dt,120)/100,dt))}
    }):null
    const point={t,center,feature,ready:history.length>=3};series.push(point);history.push(point)
  }
  return series
}
function* forecast(group,horizon){
  for(const r of rows.filter(r=>r.group===group))for(let slot=0;slot<r.count;slot++){
    const v=measurements(r,slot)
    for(let i=0;i+horizon<v.length;i++){
      const a=v[i],b=v[i+horizon];if(!a?.ready||!a.feature||v.slice(i,i+horizon+1).some(t=>!t))continue
      const dt=b.t-a.t;if(Math.abs(dt-1000*horizon/30)>12)continue
      yield {r,slot,i,a,b,dt}
    }
  }
}
const results=[]
for(const horizon of [1,3]){
  const train=[...forecast("final",horizon)],weights=[0,1].map(k=>ridge(train.flatMap(({a,b,dt})=>a.feature.map((e,j)=>({x:e.design[k],y:(b.center[j]-a.center[j])/dt})))))
  const errors=[[],[],[],[]],byWindow=new Map()
  for(const {r,slot,i,a,b,dt}of forecast("check",horizon)){
    const guess=[()=>0,p=>p.slope,p=>clip(dot(p.design[0],weights[0])),p=>clip(dot(p.design[1],weights[1]))].map(fn=>a.feature.map((p,k)=>a.center[k]+dt*fn(p)))
    const frames=r.rows.slice(i,i+horizon+1);if(frames.some(f=>f.tracks[2][slot][2]!=="correct"))continue
    const p=frames.at(-1).actors[slot],truth=[1000*p[1]/r.w,1000*p[2]/r.h],key=r.seed+":"+r.index
    if(!byWindow.has(key))byWindow.set(key,[0,0,0,0,0]);const sums=byWindow.get(key);sums[4]++
    for(const [k,q]of guess.entries()){const d=Math.hypot(q[0]-truth[0],q[1]-truth[1]);errors[k].push(d);sums[k]+=d}
  }
  assert.equal(byWindow.size,9);const metrics=errors.map(v=>{v.sort((x,y)=>x-y);return {n:v.length,mean:round(v.reduce((a,b)=>a+b,0)/v.length),p50:round(v[Math.ceil(v.length*.5)-1]),p95:round(v[Math.ceil(v.length*.95)-1])}})
  results.push({horizon,train:train.length,weights,metrics,windows:[...byWindow].map(([k,v])=>[k,v[4],...v.slice(0,4).map(sum=>round(sum/v[4]))])})
}
const result={training:"final",holdout:"check",cell:createHash("sha256").update(await readFile("../../dsh-pulse/servo.js")).digest("hex"),results}
if(process.argv[2]==="record")await writeFile("forecast.json",JSON.stringify(result,null,1)+"\n",{flag:"wx"});else assert.deepEqual(result,JSON.parse(await readFile("forecast.json")))
for(const r of results)console.log(r.horizon,r.train,r.metrics)
