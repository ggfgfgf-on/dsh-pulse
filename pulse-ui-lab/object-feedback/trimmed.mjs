import {suggest} from "../../dsh-pulse/authoring/sense/history.js"
import {writeFile,readFile} from "node:fs/promises"
import assert from "node:assert/strict"
function trimmed(w){
  if(w.delta.length<12)return null
  const tail=w.delta.slice(-6),ys=tail.slice().sort((x,y)=>x-y)
  const mid=ys.slice(1,-1).reduce((a,b)=>a+b,0)/4
  const early=w.delta.slice(-12,-6).reduce((s,v)=>s+Math.max(-48,Math.min(48,v)),0)/6
  if(Math.abs(mid)<6||early*mid<0&&Math.abs(early)>10||tail.filter(x=>x*mid>0).length<4)return null
  if(w.timely.slice(-6).reduce((a,b)=>a+b)*mid>0)return null
  return mid<0?"discover":"uniform"
}
const runs=[]
for(const [s,seed] of [217431,218301].entries()){
  let x=seed;const random=()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296}
  const cohort=[]
  for(let g=0;g<96;g++){
    const kind=["steady","change","segments","random"][g%4],bias=random()<.5?-1:1,rows=[]
    const history={policy:"discover",delta:[],timely:[]}
    for(let t=0;t<64;t++){
      const prior=suggest(history).suggested,filter=trimmed(history),last=history.delta.at(-1)<0
      const direction=kind==="steady"?bias:kind==="change"?(t<32?bias:-bias):kind==="segments"?bias*(Math.floor(t/16)%2?-1:1):(random()<.5?1:-1)
      const base=Math.floor(35+60*random()),noise=(random()+random()-1)*(s?90:55)
      const a=random()<(s ? .11 : .06)?300:base,b=random()<(s ? .11 : .06)-.025*direction?300:Math.max(5,Math.round(base+noise-direction*19))
      rows.push([a,b,last,prior,filter])
      history.delta.push(b-a);history.timely.push(Number(b<=50)-Number(a<=50))
      if(history.delta.length>32){history.delta.shift();history.timely.shift()}
    }
    cohort.push({kind,rows})
  }
  runs.push(cohort)
}
const file="trimmed.json"
if(process.argv[2]==="record")await writeFile(file,JSON.stringify(runs),{flag:"wx"})
else assert.deepEqual(runs,JSON.parse(await readFile(file)))
