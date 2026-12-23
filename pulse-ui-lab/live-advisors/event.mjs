import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {Dual1,Dual2,EventDual} from "../../dsh-pulse/authoring/sense/duplex.js"
const read=async n=>JSON.parse(await readFile(n+".json")),hash=data=>createHash("sha256").update(data).digest("hex")
const cfg=(await read("plan")).dual
const names=["plan.json","PROTOCOL.zh.md","timing.py","event.mjs","dev-timing.f32.gz","dev-truth.json.gz",
  ...["duplex.js","dual1.json","dual1.f32","dual2.json","dual2.f32"].map(n=>"../../dsh-pulse/authoring/sense/"+n)]
async function stamp(){return Object.fromEntries(await Promise.all(names.map(async n=>[n,hash(await readFile(n))])))}
const avg=v=>v.reduce((a,b)=>a+b,0)/v.length
function simulate(net,raw,n){
  const route=[],pulses=[];let updates=0
  for(let i=0;i<n;i++){
    net.reset();let tick=0,previous=0;const path=[0],trigger=[]
    for(let j=0;j<12;j++){
      const start=(64*i+tick)*35,x=new Float32Array(44);x.set(raw.subarray(start,start+34))
      let sum=0,max=0
      for(let k=0;k<16;k++){const d=Math.abs(x[10+k]-raw[(64*i+previous)*35+10+k]);sum+=d;max=Math.max(max,d)}
      const dt=j?(tick-previous)*16:80,p=tick/63
      x.set([dt/160,raw[start+34]/40,sum/2,max,p,j/12,4*(p-j/12),+!j,dt/80,1].map(v=>Math.max(-1,Math.min(1,v))),34)
      const step=net.forward(x);assert.ok(step.gap>=2&&step.gap<=8)
      if(step.boost)trigger.push(j)
      previous=tick;tick+=step.gap;path.push(tick)
    }
    assert.equal(tick,63);assert.ok(trigger.length<=3);route.push(path);pulses.push(trigger)
    updates+=net instanceof Dual1?12:6+trigger.length
  }
  return {route,pulses,updates,ratio:updates/(n*12)}
}
function grade(result,raw,truth){
  const cases=[[],[],[],[]];let miss=0,n=0
  for(const {group,mode,events} of truth.cases){
    const path=result.route[group]
    for(const [a,b] of events){
      const t=path.find(k=>k>=a),work=raw[(group*64+t)*35+34],cost=t*16+work<b*16?(t-a)*16+work:300
      n++;miss+=+(cost===300);cases[mode].push(cost)
    }
  }
  const by=cases.map(avg);return {by,cost:avg(by),miss,n,ratio:result.ratio,updates:result.updates}
}
for(const split of process.argv.slice(2)){
  const dev=split==="dev";assert.ok(Object.hasOwn(cfg.seeds,split))
  const locked=dev?null:await read("event-lock");if(locked)assert.deepEqual(locked.files,await stamp())
  const bytes=gunzipSync(await readFile(split+"-timing.f32.gz")),raw=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
  assert.equal(raw.length,cfg.n*64*35)
  const results={dual1:simulate(new Dual1(),raw,cfg.n),dual2:simulate(new Dual2(),raw,cfg.n)}
  for(const threshold of dev?cfg.schedules:[locked.threshold])results["event-"+threshold]=simulate(new EventDual(threshold),raw,cfg.n)
  const truth=JSON.parse(gunzipSync(await readFile(split+"-truth.json.gz")));assert.equal(hash(bytes),truth.obs)
  const scores=Object.fromEntries(Object.entries(results).map(([k,s])=>[k,grade(s,raw,truth)]))
  for(const k of ["dual1","dual2"]){
    assert.deepEqual(results[k].route,truth.refs[k].route)
    assert.ok(Math.abs(scores[k].cost-truth.refs[k].report.score)<.00001)
  }
  if(dev){
    const candidates=cfg.schedules.filter(q=>scores["event-"+q].ratio<=cfg.refreshLimit)
    candidates.sort((a,b)=>scores["event-"+a].cost-scores["event-"+b].cost||b-a)
    assert.ok(candidates.length);const data={threshold:candidates[0],scores,files:await stamp()}
    await writeFile("event-lock.json",JSON.stringify(data,null,2),{flag:"wx"})
  }else{
    const report={split,threshold:locked.threshold,scores,results}
    const filename=split+"-decisions.json"
    try{assert.deepEqual(JSON.parse(await readFile(filename)),report)}catch(e){if(e.code!=="ENOENT")throw e;await writeFile(filename,JSON.stringify(report),{flag:"wx"})}
  }
  console.log(split,Object.entries(scores).map(([k,r])=>[k,r.cost,r.miss,r.ratio]))
}
