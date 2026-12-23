import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {optionalClock} from "../../dsh-pulse/authoring/sense/advisors.js"
import {AutoClock} from "../../dsh-pulse/authoring/sense/auto-clock.js"
import {AlignedClock} from "../../dsh-pulse/authoring/sense/aligned.js"
const cfg=JSON.parse(await readFile("alignment.json"));cfg.groups=JSON.parse(await readFile("plan.json")).timing.groups
const files=["alignment.json","ALIGNMENT.zh.md","plan.json","align.mjs","align-score.py",...["advisors.js","auto-clock.js","aligned.js","duplex.js","dual2.json","dual2.f32"].map(s=>"../../dsh-pulse/authoring/sense/"+s)]
const stamp=async()=>Object.fromEntries(await Promise.all(files.map(async n=>[n,createHash("sha256").update(await readFile(n)).digest("hex")])))
function create(split,i){
  const kind=cfg.groups[i%cfg.groups.length],shift=split==="dev"?Math.floor(i/6)%2:Number(split==="second")
  let x=cfg.seeds[split]+i
  function random(){x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296}
  for(let j=0;j<7;j++)random()
  const cell=1+Math.floor(16*random()),events=[],inputs=[],changes=[]
  for(let j=0;j<2;j++){
    const start=180+Math.floor(175*random())+j*432,stop=start+(shift?40:48)+Math.floor(26*random())
    const before=cfg.minDelay[shift]+random()*(cfg.maxDelay[shift]-cfg.minDelay[shift])
    const when=start-Math.floor(before),onset=kind==="late"?start+33:when
    const arrival=onset+Math.floor(cfg.jitter[shift]*random())
    events.push([start,stop])
    if(kind!=="silent")inputs.push([onset,arrival,kind==="wrong"?"mix":j?"text":"app"])
    changes.push([when,kind==="flash"?when+11:start,kind==="clutter"?(cell+3)%16:cell-1])
  }
  const frames=[],bg=.1+random()*.14
  for(let t=0;t<=960;t++){
    const grid=Array.from({length:16},()=>bg+random()*.019)
    for(const [a,b,index] of changes)if(t>=a&&t<b)grid[index]+=.12
    if(kind==="clutter")grid[(cell+6)%16]+=Math.floor(t/35)%2*.22
    for(const [a,b] of events)if(t>=a&&t<b)grid[cell-1]+=.51
    frames.push({grid,work:cfg.conditionMs[shift]+Math.floor(random()*(shift?14:11))})
  }
  return {i,kind,cell,events,inputs,frames}
}
function observe(name,scene,lag){
  const {frames,inputs,cell}=scene
  const event=optionalClock("event"),clock=name==="fixed"?null:name==="event"?event:name==="initial"?new AutoClock(event,cell):
    new AlignedClock(event,cell,name==="restore"?null:lag,name!=="aim")
  const log=[];let cursor=0,t=0,available=0
  for(let j=0;j<13;j++){
    const {grid,work}=frames[t]
    while(cursor<inputs.length&&inputs[cursor][1]<=t){
      const [at,,origin]=inputs[cursor++]
      if(origin==="text")clock?.fragment("change",at)
      else clock?.hear(new Float32Array(8).fill(.9),at,origin)
    }
    const d=clock?.observe(grid,work,t,t+work)??{interval:80,route:"fixed"}
    log.push([t,work,grid[cell-1]>.54,d.interval,d.route??"event",d.reason??"fixed",!!d.boost])
    if(j===12)break
    if(j>=2)available=Math.max(available+80,t-80)
    const left=11-j,min=Math.max(32,960-t-160*left,available-t),max=Math.min(160,960-t-32*left)
    assert.ok(min<=max);t+=Math.max(min,Math.min(max,d.interval))
  }
  assert.equal(t,960);return log
}
const paths=["fixed","event","initial","restore","aim","auto"]
for(const split of process.argv.slice(2)){
  assert.ok(Object.hasOwn(cfg.seeds,split))
  const dev=split==="dev",lock=dev?null:JSON.parse(await readFile("align-lock.json"))
  if(!dev)assert.deepEqual(await stamp(),lock.files)
  const scores=cfg.distances.map(lag=>({lag,timely:0,hits:0,cost:0})),records=[]
  for(let i=0;i<cfg.n;i++){
    const scene=create(split,i)
    if(dev){
      for(const r of scores){
        const log=observe("auto",scene,r.lag)
        for(const [a,b] of scene.events){
          const t=log.find(([at,w,seen])=>seen&&at>=a&&at+w<b),ms=t?t[0]+t[1]-a:300
          r.timely+=+(ms<=50);r.cost+=ms;r.hits+=+(ms<300)
        }
      }
    }else{
      const schedules=Object.fromEntries(paths.map(n=>[n,observe(n,scene,lock.lag)]))
      if(["wrong","late","silent","clutter"].includes(scene.kind))assert.ok(schedules.auto.every(r=>r[4]==="fixed"))
      records.push({group:i,kind:scene.kind,cell:scene.cell,events:scene.events,inputs:scene.inputs,paths:schedules})
    }
  }
  if(dev){
    scores.sort((a,b)=>b.timely-a.timely||a.cost-b.cost);console.log(scores)
    await writeFile("align-lock.json",JSON.stringify({lag:scores[0].lag,scores,files:await stamp()},null,2),{flag:"wx"})
  }else{
    const file=split+"-align.json"
    try{assert.deepEqual(JSON.parse(await readFile(file)),records)}catch(e){if(e.code!=="ENOENT")throw e;await writeFile(file,JSON.stringify(records),{flag:"wx"})}
    console.log(split,records.length)
  }
}
