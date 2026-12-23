import {readFile,writeFile} from "node:fs/promises"
import {gzipSync,gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {DiscoveryClock} from "../../dsh-pulse/authoring/sense/discovery.js"
import {Recovery} from "./recovery.mjs"
const conf=JSON.parse(await readFile("plan.json")).adapt
conf.n=300;conf.seeds=[2037340,2041460]
const alternatives=["feedback","detach","relearn","both"]
const files=["plan.json","PROTOCOL.zh.md","move.mjs","move-score.py","recovery.mjs","MOVE.zh.md",...["discovery.js","auto-clock.js"].map(f=>"../../dsh-pulse/authoring/sense/"+f)]
const freeze=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,createHash("sha256").update(await readFile(f)).digest("hex")])))
function scenario(seed,branch,style){
  let x=seed;const random=()=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296}
  for(let j=0;j<8;j++)random()
  const axis=Math.floor(4*random()),vertical=random()<.5,backwards=random()<.5
  const line=[0,1,2,3].map(q=>vertical?4*q+axis:4*axis+q);if(backwards)line.reverse()
  const free=Array.from({length:16},(_,i)=>i).filter(i=>!line.includes(i))
  const pos=Math.floor(random()*free.length),cell=free[pos],other=free[(pos+5)%free.length]
  const high=branch===1,period=166+Math.round(random()*67),pulse=high?44:60
  const decor=153+Math.round(random()*92),start=321+Math.round(random()*136),cues=[]
  const scene=style==="switch",moving=style==="jitter",idle=style==="blank",fake=style==="irrelevant"
  for(let a=start;a<conf.span-88;){
    cues.push([a,a+pulse+Math.floor(random()*20),scene&&a>conf.span/2?other:cell])
    a+=fake||moving?Math.round(135+random()*125):period
  }
  const phaseAt=t=>{
    if(fake)return (t/decor+.28)%1
    const current=cues.findLastIndex(([a])=>a<=t),left=current<0?start-period*3:cues[current][0],right=cues[current+1]?.[0]??left+period
    return ((t-left)/(current<0?period:right-left))%1
  }
  const bg=.09+.08*random(),bar=.26+random()*.26
  function obs(at){
    const t=Math.floor(at/8)*8,grid=Array(16).fill(bg)
    const p=phaseAt(t)
    if(!idle)line.forEach((i,n)=>{grid[i]+=bar*Math.min(1,Math.max(0,4*p-n))})
    const cue=cues.find(([a,b])=>a<=t&&b>t)
    const focus=cues.findLast(([a])=>a<=t)?.[2]??cell
    if(!idle)grid[focus]+=cue ? .41 : .09
    if(high&&scene&&focus===other&&seed%4===2)grid[cell]+=.09
    if(high&&seed%3===0)grid[free[(pos+8)%free.length]]+=.11*Math.abs(Math.sin(at/72))
    if(style==="rival")grid[other]+=cue ? .41 : .09
    if(idle&&Math.floor(t/130)%2)grid[other]+=.20
    const work=high?12+(seed+t*3)%13:6+(seed+t*7)%8
    return {grid:grid.map((z,i)=>z+(high ? .006 : .002)*Math.sin(t+seed+7*i)),work}
  }
  return {seed,cell,other,style,obs,cues:idle?[]:cues}
}
function observe(method,read){
  const scheduler=method==="feedback"?new DiscoveryClock():new Recovery(method)
  let t=0,credit=3,prev=0,log=[]
  while(t<conf.span){
    credit=Math.min(3,credit+(t-prev)/80)-1;assert.ok(credit>=-1e-8);prev=t
    const {grid,work}=read(t),step=scheduler?.observe(grid,work,t,t+work)??{interval:80,route:"fixed",reason:"fixed"}
    log.push([t,t+work,grid.map(v=>Number(v.toFixed(6))),step.interval,step.cell??0,step.confirm??0,step.reason,step.misses??0])
    t+=Math.max(step.interval,Math.ceil((1-credit)*80-1e-8))
  }
  return log
}
for(const part of process.argv.slice(2)){
  if(part==="seal"){await writeFile("move-lock.json",JSON.stringify(await freeze(),null,2),{flag:"wx"});continue}
  assert.deepEqual(JSON.parse(await readFile("move-lock.json")),await freeze())
  const branch=["first","second"].indexOf(part);assert.ok(branch>=0)
  const rows=[]
  for(let i=0;i<conf.n;i++){
    const sample=scenario(conf.seeds[branch]+i,branch,conf.styles[i%6])
    const schedules=Object.fromEntries(alternatives.map(k=>[k,observe(k,sample.obs)]))
    const {obs,...meta}=sample;rows.push({...meta,schedules})
  }
  const file=part+"-move.json.gz",payload=JSON.stringify(rows)
  try{assert.equal(gunzipSync(await readFile(file)).toString()===payload,true)}catch(e){if(e.code!=="ENOENT")throw e;await writeFile(file,gzipSync(payload),{flag:"wx"})}
  console.log(part,rows.length)
}
