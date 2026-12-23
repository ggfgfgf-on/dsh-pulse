import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {Dual1,Dual2,EventDual} from "../../dsh-pulse/authoring/sense/duplex.js"
import {eventThreshold} from "../../dsh-pulse/authoring/sense/advisors.js"

const times=[[],[],[]],updates=[0,0,0],trace=[]
const nets=[new Dual1(),new Dual2(),new EventDual(eventThreshold)]
const frames=[]
for(const split of ["first","second"]){
  const data=gunzipSync(await readFile(split+"-timing.f32.gz")),v=new Float32Array(data.buffer,data.byteOffset,data.byteLength/4)
  const decisions=JSON.parse(await readFile(split+"-decisions.json"));assert.equal(eventThreshold,decisions.threshold)
  const baseline=decisions.results.dual1.route
  for(const [i,path] of baseline.entries()){
    const tape=[]
    for(let j=0;j<12;j++){
      const at=path[j],prev=j?path[j-1]:at,p=at/63,q=j/12,dt=j?16*(at-prev):80
      const i0=(i*64+at)*35,i1=(i*64+prev)*35
      const x=new Float32Array(44);x.set(v.subarray(i0,i0+34))
      const changes=Array.from(x.slice(10,26),(a,k)=>Math.abs(a-v[i1+10+k]))
      x.set([dt/160,v[i0+34]/40,changes.reduce((s,n)=>s+n,0)/2,Math.max(...changes),p,q,(p-q)*4,+!j,dt/80,1].map(a=>Math.max(-1,Math.min(1,a))),34)
      tape.push(x)
    }
    frames.push(tape)
  }
}
const orders=[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[0,2,1],[1,0,2]]
for(let i=-96;i<frames.length;i++){
  const tape=frames[(i+frames.length)%frames.length],u=[]
  for(const k of orders[(i+96)%6]){
    const model=nets[k];model.reset();const t=performance.now()
    for(const x of tape)model.forward(x)
    const elapsed=(performance.now()-t)/tape.length
    if(i>=0){times[k].push(elapsed);u[k]=[12,6,nets[2].updates][k];updates[k]+=u[k]}
  }
  if(i>=0)trace.push([...times.map(a=>+a.at(-1).toFixed(7)),...u])
}
const pct=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]
const summary=times.map((a,i)=>({policy:["dual1","dual2","event"][i],updates:updates[i],p50:pct(a,.5),p95:pct(a,.95),
  ratioToDual1:pct(a.map((t,k)=>t/times[0][k]),.5)}))
console.log(summary)
if(process.argv[2]==="record")await writeFile("compute.json",JSON.stringify({summary,trace},null,1),{flag:"wx"})
