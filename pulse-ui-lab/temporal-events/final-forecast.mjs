import {Reservoir} from "../../dsh-pulse/servo.js"
import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
const read=async n=>JSON.parse(await readFile(n+".json")),fit=await read("verification-scores"),test=await read("challenge-scores")
assert.ok(fit.every(r=>!test.some(s=>s.seed===r.seed)))
const bounded=v=>Math.max(0,Math.min(1,v)),dot=(x,w)=>x.reduce((s,a,i)=>s+a*w[i],0),round=v=>+v.toFixed(6)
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

// Only past measurements and elapsed evidence are features; no scene code, clock origin or remaining runtime.
function collect(windows,horizon){
  const examples=[]
  for(const w of windows){
    const cells=[new Reservoir(false),new Reservoir(true)];let previous=null
    for(const f of w.rows){
      const snap=f.temporal.snapshot,pair=snap.pairs[0],target=f.targets[0]
      if(!target[1]||pair.distance==null||snap.paused){previous=null;cells.forEach(c=>c.reset());continue}
      const diff=previous?f.ms-previous.ms:0
      if(!previous||diff>180||target[2]!==previous.segment){previous={ms:f.ms,d:pair.distance,segment:target[2]};cells.forEach(c=>c.reset());continue}
      const rate=Math.min(1,Math.max(-1,(previous.d-pair.distance)/diff)),held=bounded(snap.observedMs/300),inside=snap.position==="in"?1:0
      const features=cells.map(c=>c.step(rate,held,inside,diff));previous={ms:f.ms,d:pair.distance,segment:target[2]}
      if(f.ms+horizon>Math.min(4000,w.rows.at(-1).ms)||held>=1)continue
      const y=Number(w.real.some(q=>f.ms<q.due&&q.due<=f.ms+horizon))
      const rule=Number(inside&&held>0&&held*300+horizon>=300)
      examples.push({key:w.index+":"+w.seed,features,y,rule})
    }
  }
  return examples
}
function score(rows,method){
  let tp=0,fp=0,fn=0,tn=0,loss=0;const groups={}
  for(const z of rows){const p=bounded(method(z));const yes=p>=.5;if(z.y){if(yes)tp++;else fn++}else if(yes)fp++;else tn++;loss+=(p-z.y)**2;const value=groups[z.key]??=[0,0];value[0]+=(p-z.y)**2;value[1]++}
  return {tp,fp,fn,tn,brier:round(loss/rows.length),perWindow:Object.fromEntries(Object.entries(groups).map(([k,[v,n]])=>[k,round(v/n)]))}
}
const results=[]
for(const h of [160,320]){
  const train=collect(fit,h),heldOut=collect(test,h),weights=[0,1].map(i=>ridge(train.map(z=>({x:z.features[i],y:z.y}))))
  const p=train.filter(z=>z.y).length/train.length;const metrics=[z=>p,z=>z.rule,z=>dot(z.features[0],weights[0]),z=>dot(z.features[1],weights[1])].map(fn=>score(heldOut,fn))
  const windows=Object.keys(metrics[0].perWindow);const wins=windows.filter(k=>metrics[3].perWindow[k]<metrics[1].perWindow[k]).length
  const example={h,train:train.length,test:heldOut.length,positives:heldOut.filter(z=>z.y).length,weights,metrics,wins,windows:windows.length}
  results.push(example);console.log(h,example.positives,example.test,wins,metrics.map(({perWindow,...m})=>m))
}
const output={models:["prevalence","dwell","constant","liquid"],results}
if(process.argv[2]==="record")await writeFile("final-forecast.json",JSON.stringify(output,null,1)+"\n",{flag:"wx"});else assert.deepEqual(output,await read("final-forecast"))
