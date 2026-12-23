import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {readFile,writeFile,access} from "node:fs/promises"
import {createHash} from "node:crypto"
import {gzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {compile} from "../../dsh-pulse/bridge.js"
import {clockLink} from "../../dsh-pulse/servo.js"
import {previewAdvisor} from "../../dsh-pulse/authoring/sense/advisors.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"

import {Recovery} from "./recovery.mjs"
const plan={...JSON.parse(await readFile("plan.json")).live,first:211022,second:212026,groups:10,arms:["discover","recovery"]}
const config={...plan,seeds:{pilot:plan.pilot,first:plan.first,second:plan.second},lengthMs:plan.ms}
const {exe,clear}=await compile("--discovery-check")
function policy(kind,send,reference){
  if(kind==="recovery"){
    const c=new Recovery("both");let id=null,seq=-1
    return {receive(row){
      if(row.kind==="cut"||id!==row.id||row.seq!==seq+1){c.reset();id=row.id}
      if(row.kind!=="observe")return
      seq=row.seq;const d=c.observe(row.grid,row.workMs,row.acquired,now())
      const interval=d.fallback||d.route==="fixed"?Math.min(160,Math.max(80,Math.ceil(2*row.workMs))):d.interval
      send({kind:"period",interval,id,seq});return {...d,interval}
    }}
  }
  if(kind==="uniform")return clockLink("fixed80",undefined,send)
  return previewAdvisor(kind==="discover"?kind:"auto",send,now,kind==="marked"?reference:undefined)
}
async function capture(arm,seed,change){
  const child=spawn(exe,[String(seed),String(Number(change)),String(config.lengthMs)],{windowsHide:true,timeout:13000})
  const stream=createInterface({input:child.stdout});child.stdin.on("error",()=>{})
  const finished=new Promise((ok,bad)=>{child.once("close",ok);child.once("error",bad)})
  let stderr="";child.stderr.on("data",b=>{stderr=(stderr+b).slice(-1000)})
  const ledger=[],accepted=[],recommend=[];let origin,truth
  const send=payload=>{
    assert.deepEqual(Object.keys(payload).sort(),["id","interval","kind","seq"]);assert.equal(payload.kind,"period")
    assert.ok(payload.interval>=32&&payload.interval<=160)
    recommend.push(payload.interval);child.stdin.write(JSON.stringify(payload)+"\n")
  }
  let clock
  try{
    for await(const line of stream){
      const msg=JSON.parse(line.replace(/^\uFEFF/,""))
      assert.ok(!msg.mic&&msg.kind!=="ask")
      if(msg.kind==="origin"){
        origin=msg.origin;clock=policy(arm,send,arm==="marked"?msg.reference:undefined)
      }
      if(msg.kind==="truth"){truth=msg;continue}
      if(msg.kind==="applied-period")accepted.push(msg.interval)
      if(msg.kind==="cut")clock?.receive(msg)
      if(msg.kind!=="observe")continue
      assert.ok(msg.precise && origin && !truth)
      const received=now(),step=clock.receive(msg),published=now()
      ledger.push({t:msg.acquired-origin,ready:msg.sent-origin,received:received-origin,end:published-origin,seq:msg.seq,
          work:msg.workMs,requested:msg.requestedPeriod,next:recommend.at(-1),grid:msg.grid,reason:step?.reason,route:step?.route,periodMs:step?.periodMs,cell:step?.cell,confirm:step?.confirm})
    }
    assert.equal(await finished,0,stderr);assert.ok(truth&&ledger.length>10)
    assert.equal(truth.seed,seed);assert.equal(ledger.length,recommend.length)
    return {arm,seed,truth,ledger,accepted}
  }finally{stream.close();if(child.exitCode===null)child.kill();await finished}
}
const inputs=["plan.json","PROTOCOL.zh.md","TRANSFER.zh.md","transfer.mjs","transfer-score.py","recovery.mjs",
  ...["bridge.js","test/DiscoveryCheck.cs","native/Window.cs","native/Vision.cs","native/Studio.cs","servo.js",
    ...["advisors.js","auto-clock.js","discovery.js","aligned.js","periodic.js","duplex.js","live.js","native.js","dual1.f32","dual2.f32","clock.f32","clock-model.json"].map(s=>"authoring/sense/"+s)].map(s=>"../../dsh-pulse/"+s)]
const stamp=async()=>Object.fromEntries(await Promise.all(inputs.map(async key=>[key,createHash("sha256").update(await readFile(key)).digest("hex")])))
const hash=b=>createHash("sha256").update(b).digest("hex")
function order(seed){
  const choices=config.arms.slice();let x=seed>>>0
  for(let j=0;j<5;j++)x=(Math.imul(x,1664525)+1013904223)>>>0
  for(let i=choices.length-1;i>0;i--){x=(Math.imul(x,1664525)+1013904223)>>>0;const j=Math.floor(x*(i+1)/4294967296);[choices[i],choices[j]]=[choices[j],choices[i]]}
  return choices
}
try{
  for(const split of process.argv.slice(2)){
    if(split==="seal"){await writeFile("transfer-lock.json",JSON.stringify(await stamp(),null,2),{flag:"wx"});continue}
    assert.ok(Object.hasOwn(config.seeds,split));const pilot=split==="pilot"
    const lock=pilot?null:await readFile("transfer-lock.json")
    if(lock)assert.deepEqual(await stamp(),JSON.parse(lock))
    const dest=split+"-transfer.json.gz";await assert.rejects(access(dest),e=>e.code==="ENOENT")
    const trials=[]
    for(let g=0;g<(pilot?4:config.groups);g++){
      const seed=config.seeds[split]+4*g,arms=order(seed+g)
      for(const arm of arms){
        const file=split+"-extra-"+g+"-"+arm+".part.gz";let record
        try{
          const {gunzipSync}=await import("node:zlib");record=JSON.parse(gunzipSync(await readFile(file)))
          assert.equal(record.seal,lock?hash(lock):null);assert.equal(record.trial.seed,seed);assert.equal(record.trial.arm,arm)
        }catch(e){
          if(e.code!=="ENOENT")throw e
          const trial=await capture(arm,seed,split==="second");record={seal:lock?hash(lock):null,trial}
          await writeFile(file,gzipSync(JSON.stringify(record)),{flag:"wx"})
        }
        trials.push(record.trial)
      }
      console.log(split,g+1,trials.slice(-2).map(x=>x.arm+":"+x.ledger.length+"/"+x.accepted.length).join(" "))
    }
    if(lock)assert.deepEqual(await stamp(),JSON.parse(lock))
    await writeFile(dest,gzipSync(JSON.stringify({split,seal:lock?hash(lock):null,trials})),{flag:"wx"})
  }
}finally{await clear()}
