import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {traces,simulate} from "../../dsh-pulse/test/train-sensor.js"
import {TTL,sensor,score} from "../../dsh-pulse/sensor.js"

const load=async p=>JSON.parse(await readFile(p))
const net=await load("../../dsh-pulse/sensor-model.json"),group=6
const files=["preload.mjs","PREFIX.zh.md","../../dsh-pulse/sensor.js","../../dsh-pulse/sensor-model.json","../../dsh-pulse/test/train-sensor.js"]
const stamp=Object.fromEntries(await Promise.all(files.map(async p=>[p,createHash("sha256").update(await readFile(p)).digest("hex")])))
const signal=arr=>arr.map(t=>{
  const read=sensor(),rows=[]
  for(const c of t.chunks){
    const x=read(c.tail,c.size,c.time);if(!x)continue
    const bucket=x.slice(0,3).indexOf(1)*2+Number(x[8]*65>32)
    const rule=/^(?:press |scroll [1-9]\d? |fill [1-9]\d? .{4})/u.test(c.tail.trimStart())
    rows.push({bucket,rule,p:score(x,net.weights),time:c.time})
  }
  return {rows,needed:Number(t.target),end:t.end}
})
const add=values=>values.reduce((s,v)=>s+v,0)
const round=x=>Number(x.toFixed(5))
export function firstHint(rows,policy){
  for(const r of rows){
    const cut=policy[r.bucket]
    if(cut==="rule"?r.rule:cut!=="off"&&r.p>=cut)return r.time
  }
  return null
}
function run(cases,policy){
  const loss=[],wait=[],waste=[],used=[];let n=0
  for(const {rows,end,needed} of cases){
    const at=firstHint(rows,policy),gap=at===null?Infinity:end-at,hit=needed&&gap>0&&gap<=TTL
    const latency=needed*(hit?Math.max(0,30-gap):30),extra=Number(at!==null&&!hit)
    loss.push(latency+10*extra);wait.push(latency);waste.push(extra);used.push(+hit);n+=needed
  }
  return {loss,wait,waste,used,n,cost:add(loss)/n}
}
const options=["off","rule",...Array.from({length:16},(_,i)=>(i+2)/20)]
const uniform=k=>Array(group).fill(k)
function fit(){
  const dev=signal([...traces(1748201,2400,false),...traces(1749201,2400,true)])
  const value=p=>run(dev,p).cost
  const best=fn=>options.map(x=>fn(x)).sort((a,b)=>value(a)-value(b))[0]
  const global=best(uniform);let local=global.slice()
  for(let round=0;round<2;round++)for(let i=0;i<group;i++)local=best(key=>local.map((v,j)=>j===i?key:v))
  return {stamp,policies:{rule:uniform("rule"),net:uniform(net.threshold),global,local},dev:{global:value(global),local:value(local)}}
}
function contrast(a,b,seq){
  let seed=170729;const draws=[];let win=0,loss=0
  for(let j=0;j<seq.length;j++){win+=+(a.used[j]&&!b.used[j]);loss+=+(b.used[j]&&!a.used[j])}
  for(let i=0;i<5000;i++){
    let cost=0,n=0
    for(let j=0;j<seq.length;j++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;const k=Math.floor(seed/4294967296*seq.length)
      cost+=a.loss[k]-b.loss[k];n+=seq[k].needed
    }
    draws.push(cost/n)
  }
  draws.sort((a,b)=>a-b)
  return {delta:round(a.cost-b.cost),ci95:[round(draws[125]),round(draws[4874])],win,loss}
}
const record=process.argv[2]==="record",lock="prefix-lock.json"
if(record)await writeFile(lock,JSON.stringify(fit(),null,2),{flag:"wx"})
const chosen=await load(lock);assert.deepEqual(chosen.stamp,stamp);const result={}
for(const [split,seed,shift] of [["first",1751211,false],["second",1759311,true]]){
  const raw=traces(seed,4000,shift),prepared=signal(raw);const results={},runs={}
  for(const [k,p] of Object.entries(chosen.policies)){
    const r=run(prepared,p);runs[k]=r
    if(k==="rule"||k==="net"){
      const check=simulate(raw,k,net.weights,net.threshold)
      assert.equal(check.used,add(r.used));assert.equal(check.extra,add(r.waste));assert.equal(check.n,r.n)
    }
    results[k]={n:r.n,cost:round(r.cost),wait:round(add(r.wait)/r.n),waste:add(r.waste),used:add(r.used)}
  }
  const comparisons=Object.fromEntries(["rule","net","global"].map(k=>[k,contrast(runs.local,runs[k],prepared)]))
  result[split]={n:raw.length,results,comparisons};console.log(split,results,comparisons)
}
if(record)await writeFile("prefix-score.json",JSON.stringify(result,null,2),{flag:"wx"})
else assert.deepEqual(await load("prefix-score.json"),result)
