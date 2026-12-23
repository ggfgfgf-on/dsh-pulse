import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {optionalClock} from "../../dsh-pulse/authoring/sense/advisors.js"
const cfg=JSON.parse(await readFile("plan.json")).timing
const files=["plan.json","PROTOCOL.zh.md","hints.mjs","hints-score.py",...["advisors.js","auto-clock.js","duplex.js","dual2.json","dual2.f32"].map(s=>"../../dsh-pulse/authoring/sense/"+s)]
const stamp=async()=>Object.fromEntries(await Promise.all(files.map(async n=>[n,createHash("sha256").update(await readFile(n)).digest("hex")])))
const methods=["fixed","event","auto"]
function create(split,i){
  const kind=cfg.groups[i%cfg.groups.length],shift=split==="second"
  let x=cfg.seeds[split]+i
  function random(){x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296}
  for(let j=0;j<6;j++)random()
  const cell=1+Math.floor(16*random()),events=[],inputs=[],changes=[]
  for(let j=0;j<2;j++){
    const start=175+Math.floor(159*random())+j*441,stop=start+(shift?40:48)+Math.floor(28*random())
    const when=start-(shift?72:85)-Math.floor(34*random()),hint=kind==="late"?start+36:when+6
    events.push([start,stop])
    if(kind!=="silent")inputs.push([hint,kind==="wrong"?"mix":j?"text":"app"])
    const where=kind==="clutter"?(cell+5)%16:cell-1
    changes.push([when,kind==="flash"?when+10:start,where])
  }
  const frames=[];const bg=.12+random()*.16
  for(let t=0;t<=960;t++){
    const grid=Array.from({length:16},()=>bg+random()*.014)
    for(const [a,b,index] of changes)if(t>=a&&t<b)grid[index]+=.105
    if(kind==="clutter")grid[(cell+7)%16]+=Math.floor(t/40)%2*.26
    for(const [a,b] of events)if(t>=a&&t<b)grid[cell-1]+=.48
    frames.push({grid,work:5+Math.floor(random()*(shift?20:12))})
  }
  return {i,kind,cell,events,inputs,frames}
}
function observe(method,scene){
  const {frames,inputs,cell}=scene,clock=method==="fixed"?null:optionalClock(method,cell)
  const log=[];let cursor=0,t=0
  for(let j=0;j<13;j++){
    const {grid,work}=frames[t]
    while(cursor<inputs.length && inputs[cursor][0]<=t){
      const [at,origin]=inputs[cursor++]
      if(origin==="text")clock?.fragment("change",at)
      else clock?.hear(new Float32Array(8).fill(.9),at,origin)
    }
    const decision=clock?.observe(grid,work,t,t+work)??{interval:80,route:"fixed"}
    const hit=grid[cell-1]>.54
    log.push([t,work,hit,decision.interval,decision.route??"event",decision.reason??"fixed",!!decision.boost])
    if(j===12)break
    const left=11-j;const min=Math.max(32,960-t-160*left,80*(j-1)-t),max=Math.min(160,960-t-32*left)
    assert.ok(min<=max);t+=Math.max(min,Math.min(max,decision.interval))
  }
  assert.equal(t,960);return log
}
for(const split of process.argv.slice(2)){
  if(split==="seal"){await writeFile("hints-lock.json",JSON.stringify(await stamp(),null,2),{flag:"wx"});continue}
  assert.ok(Object.hasOwn(cfg.seeds,split))
  if(split!=="dev")assert.deepEqual(await stamp(),JSON.parse(await readFile("hints-lock.json")))
  const records=[];let related=0,unrelated=0
  for(let i=0;i<cfg.n;i++){
    const trial=create(split,i);const paths=Object.fromEntries(methods.map(k=>[k,observe(k,trial)]))
    const count=paths.auto.filter(r=>r[4]==="event").length
    if(trial.kind==="aligned")related+=count;else unrelated+=count
    if(["wrong","late","silent","clutter"].includes(trial.kind))assert.equal(count,0,trial.kind)
    records.push({group:i,kind:trial.kind,cell:trial.cell,events:trial.events,paths})
  }
  console.log(split,records.length,related,unrelated)
  if(split!=="dev"){
    const name=split+"-hints.json"
    try{assert.deepEqual(JSON.parse(await readFile(name)),records)}catch(e){if(e.code!=="ENOENT")throw e;await writeFile(name,JSON.stringify(records),{flag:"wx"})}
  }
}
