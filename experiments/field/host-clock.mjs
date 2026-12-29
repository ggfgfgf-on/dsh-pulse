// Test clock-only grants in the command runtime with two same-machine processes.
import assert from "node:assert/strict"
import {spawn} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {randomUUID} from "node:crypto"
import {fileURLToPath} from "node:url"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {mkdir,mkdtemp,writeFile,rm} from "node:fs/promises"
import {setTimeout as wait} from "node:timers/promises"
import {open} from "../live-models/dsh-host.mjs"

async function peer(){
  const proc=spawn(process.execPath,[fileURLToPath(new URL("clock-peer.mjs",import.meta.url)),"--peer"],{windowsHide:true})
  const exit=once(proc,"close"),reader=createInterface({input:proc.stdout})
  proc.stderr.resume();proc.stdin.on("error",()=>{})
  const probe=async (id,signal)=>{
    const done=once(reader,"line",{signal});proc.stdin.write(id+"\n")
    return JSON.parse((await done)[0])
  }
  async function close(){
    const timer=setTimeout(()=>proc.kill(),3000);proc.stdin.end()
    try{await exit}finally{clearTimeout(timer);reader.close()}
  }
  try{const hello=await probe(randomUUID(),AbortSignal.timeout(4500));return {generation:hello.generation,probe,close}}
  catch(error){await close();throw error}
}

const tmp=await mkdtemp(join(tmpdir(),"pulse-host-clock-"))
let host,primary,secondary,unregister,active,release,step=0,invalid,reads=0,issued=0,entered
try{
  host=await open(tmp,"fixture:clock-only");primary=await peer();secondary=await peer();active=primary
  assert.notEqual(primary.generation,secondary.generation)
  const cmd=async rawInput=>host.ctx.commands.find(host.agent,"pulse").handler({agent:host.agent,rawInput,signal:AbortSignal.timeout(4000)})
  const history=async()=>{const result=await host.sense({action:"list"});assert.equal(result.sources.length,0);return result.lastClockCheck}
  const run=()=>{step=0;return cmd("listen clock relay")}
  unregister=host.ctx.get("pulseObservations").registerReader({name:"relay",open(){reads++;throw Error("must not open data reader")},
    async probeClock({id,signal}){
      issued++;const current=++step
      if(invalid==="stop"){entered.resolve();return release.promise}
      const sample=await (invalid==="reconnect"&&current===2?secondary:active).probe(id,signal)
      if(current===2){
        if(invalid==="over-budget")await wait(105,null,{signal})
        if(invalid==="sequence")sample.sequence--
        if(invalid==="id")sample.id=randomUUID()
        if(invalid==="rollback")sample.stamp-=2000
        if(invalid==="jump")sample.stamp+=2000
      }
      return sample
    }})
  assert.match((await cmd("listen sources")).text,/listen clock relay/)
  const checks=[]
  async function measure(){
    const result=await run();assert.equal(result.kind,"success",result.text)
    const r=await history();assert.equal(r.probes,6);assert.ok(r.historical&&!r.authorized&&!r.verified&&!r.physicalDevicesVerified)
    assert.ok(r.worstRoundTripMs<=80&&r.uncertaintyMs>=0&&r.uncertaintyMs<=r.worstRoundTripMs)
    assert.doesNotMatch(JSON.stringify(r),/stamp|generation|sequence|ticket/)
    checks.push({count:r.probes,worstMs:r.worstRoundTripMs,widthMs:r.uncertaintyMs})
  }
  for(let n=0;n<10;n++)await measure()
  const rejected=[]
  for(const fault of ["over-budget","sequence","id","rollback","jump","reconnect","stop"]){
    invalid=fault;entered=Promise.withResolvers();release=Promise.withResolvers()
    const trial=run()
    if(fault==="stop"){
      await entered.promise;await cmd("stop");release.resolve({})
    }
    const result=await trial;assert.equal(result.kind,"error",fault);assert.equal(await history(),null)
    assert.equal(step,fault==="stop"?1:2);rejected.push(fault)
  }
  invalid=null;active=secondary;await measure()
  assert.equal(reads,0);assert.equal(issued,79)
  let expired=null
  if(process.argv.includes("--expiry")){
    const start=performance.now();await wait(60500);expired=Math.round(performance.now()-start);assert.equal(await history(),null)
  }
  unregister();unregister=null;assert.equal(await history(),null)
  const report={scope:"isolated DSH and two same-machine peers",physicalDevicesVerified:false,checks,successfulProbes:checks.reduce((s,r)=>s+r.count,0),
    issued,dataReads:reads,rejected,reconnected:true,expiredAfterMs:expired,actions:0}
  console.log(JSON.stringify(report))
  if(process.argv.includes("--record")){
    assert.ok(expired>=60000);const path=new URL("../../results/field-63/",import.meta.url);await mkdir(path,{recursive:true})
    await writeFile(new URL("host-clock.json",path),JSON.stringify(report,null,2)+"\n",{flag:"wx"})
  }
}finally{
  release?.resolve({});unregister?.();await Promise.all([host?.close(),primary?.close(),secondary?.close()])
  await rm(tmp,{recursive:true,force:true,maxRetries:4})
}
