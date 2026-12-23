import {PeriodicAdvisor} from "./periodic.mjs"
import {Dual1,Dual2} from "../../dsh-pulse/authoring/sense/duplex.js"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
const load=async n=>JSON.parse(await readFile(new URL(n+".json",import.meta.url)))
const times=[],stats={}
const quantile=(xs,p)=>+xs.slice().sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1].toFixed(6)
for(const name of ["first","second"]){
  const source=JSON.parse(gunzipSync(await readFile(name+"-window.json.gz")))
  const expected=await load(name+"-paths");let paths=0,steps=0,changes=0
  for(const [g,group] of source.groups.entries()){
    const frames=group.frames.map(([a,b,t])=>[a,b,Buffer.from(t,"base64")])
    for(const [i,seed] of [17,73,211].entries())for(let lane=0;lane<4;lane++){
      const app=new PeriodicAdvisor(name,seed);let tick=0
      for(let step=0;step<12;step++){
        const ready=frames.findLast(r=>r[1]<=tick*16)
        const grid=ready?Array.from(ready[2].subarray(lane*17,lane*17+16),v=>v/255):Array(16).fill(.12)
        const input={source:name,tick,ageMs:ready?tick*16-ready[0]:-1,workMs:ready?ready[1]-ready[0]:0,grid}
        const t=performance.now(),out=app.observe(input);if(g>=4)times.push(performance.now()-t)
        assert.equal(out.nextTick,expected[i][g*4+lane][step+1],JSON.stringify([name,g,seed,lane,step,out]))
        tick=out.nextTick;changes+=Number(out.adjusted);steps++
      }
      assert.equal(tick,63);app.stop();paths++
    }
  }
  stats[name]={steps,changes,paths}
}
const input={source:"valid",tick:0,ageMs:4,workMs:4,grid:Array(16).fill(.2)}
for(const invalid of [{source:"new"},{tick:1},{grid:[.1]},{ageMs:120}]){
  const app=new PeriodicAdvisor("valid");assert.equal(app.observe({...input,...invalid}).status,"handoff")
  assert.equal(app.observe(input).intervalMs,null)
}
const tape=await load("../multimodal/reference"),cpu=[[],[]],nets=[new Dual1(),new Dual2()]
for(let i=0;i<280;i++)for(const k of (i%2?[1,0]:[0,1])){
  const net=nets[k];net.reset();const t=performance.now()
  for(let j=0;j<12;j++)net.forward(tape[j].x[i%4])
  if(i>=40)cpu[k].push((performance.now()-t)/12)
}
stats.perStepMs=[times,...cpu].map(x=>[quantile(x,.5),quantile(x,.95)])
stats.order=["periodic","dual1","dual2"];stats.invalid=4
console.log(stats)
if(process.argv[2]==="record")await writeFile("runtime.json",JSON.stringify(stats,null,2)+"\n",{flag:"wx"})
else{const old=await load("runtime");for(const k of ["first","second","invalid"])assert.deepEqual(stats[k],old[k])}
