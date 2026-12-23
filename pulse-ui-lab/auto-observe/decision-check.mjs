import {readFile,writeFile,mkdtemp,mkdir,cp,rm} from "node:fs/promises"
import {fileURLToPath,pathToFileURL} from "node:url"
import {join} from "node:path"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {previewAdvisor,optionalClock} from "../../dsh-pulse/authoring/sense/advisors.js"
import {guarded} from "./three.mjs"
const source=fileURLToPath(new URL("../../dsh-pulse",import.meta.url)),area="authoring/sense"
const directory=await mkdtemp(join(source,".pulse19-cold-"))
const results={cold:0,stopped:0,panel:0,guard:0,alignment:0}
const event=(id,seq,r)=>({kind:"observe",id,seq,acquired:r.t,sent:r.ready,grid:r.grid,workMs:r.work})
const blank=Array(16).fill(.125)
try{
  await mkdir(join(directory,area),{recursive:true})
  for(const filename of ["advisors.js","auto-clock.js","aligned.js","native.js","periodic.js","duplex.js"])
    await cp(join(source,area,filename),join(directory,area,filename))
  const cold=await import(pathToFileURL(join(directory,area,"advisors.js")))
  const state=cold.samplingCatalog().find(o=>o.policy==="auto");assert.equal(state.eventAvailable,false)
  const sample=cold.optionalClock("auto",10);sample.observe(blank,4,0);sample.fragment("hint",45)
  const focus=blank.slice();focus[9]+=.1;assert.equal(sample.observe(focus,4,80).route,"fixed");results.cold++
  for(const tag of ["periodic","event"])assert.equal(cold.samplingCatalog().find(s=>s.policy===tag).available,false)
}finally{await rm(directory,{recursive:true,force:true,maxRetries:3})}
for(const split of ["first","second"]){
  for(const sourceName of ["panel","guard"]){
    const file=JSON.parse(gunzipSync(await readFile(split+"-"+sourceName+".json.gz")))
    for(const t of file.trials){
      if(t.arm==="fixed80")continue
      let time=0;const packets=[];const send=p=>packets.push(p)
      const clock=t.arm==="guard"?guarded(previewAdvisor("auto",()=>{},()=>time,10),send):
        previewAdvisor(t.arm,send,()=>time,t.arm==="auto"?10:undefined)
      for(const r of t.ledger){
        time=r.received;const proposal=clock.receive(event(1,r.seq,r))
        assert.equal(proposal.interval,r.next);assert.equal(proposal.reason,r.reason)
        assert.deepEqual(packets.at(-1),{kind:"period",id:1,seq:r.seq,interval:r.next});results[sourceName]++
      }
      clock.receive({kind:"cut",id:2});clock.receive(event(1,999,t.ledger.at(-1)))
      assert.equal(packets.length,t.ledger.length);results.stopped++
    }
  }
  // Recreate the independent validation inputs exactly from their public generation seeds.
  const cfg=JSON.parse(await readFile("alignment.json"));cfg.groups=JSON.parse(await readFile("plan.json")).timing.groups
  const rows=JSON.parse(await readFile(split+"-align.json"))
  for(const item of rows){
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
    const scene=create(split,item.group);assert.deepEqual(scene.inputs,item.inputs);assert.deepEqual(scene.events,item.events)
    const clock=optionalClock("auto",item.cell);let cursor=0
    for(const row of item.paths.auto){
      const t=row[0],{grid,work}=scene.frames[t];assert.equal(work,row[1])
      while(cursor<item.inputs.length&&item.inputs[cursor][1]<=t){
        const [at,,kind]=item.inputs[cursor++]
        if(kind==="text")clock.fragment("change",at);else clock.hear(new Float32Array(8).fill(.9),at,kind)
      }
      const d=clock.observe(grid,work,t,t+work)
      assert.equal(d.interval,row[3]);assert.equal(d.route,row[4]);results.alignment++
    }
  }
}
console.log(results)
if(process.argv[2]==="record")await writeFile("replayed.json",JSON.stringify(results,null,2),{flag:"wx"})
else assert.deepEqual(results,JSON.parse(await readFile("replayed.json")))
