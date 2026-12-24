// Transport-independent newline-delimited time probes. No actions, credentials or local wall clock are transmitted.
import {createInterface} from "node:readline"
import {randomUUID} from "node:crypto"
import {spawn} from "node:child_process"
import {once} from "node:events"
import {fileURLToPath} from "node:url"
import {mkdir,writeFile} from "node:fs/promises"
import {setTimeout as delay} from "node:timers/promises"
import assert from "node:assert/strict"
import {GrantClock} from "../../authoring/field.js"

const monotonic=()=>Number(process.hrtime.bigint())/1e6
if(process.argv.includes("--peer")){
  const generation=randomUUID();let sequence=0
  const input=createInterface({input:process.stdin})
  for await(const line of input){
    if(!/^[a-f0-9-]{36}$/.test(line)||sequence>=2048)break
    const stamp=monotonic();console.log(JSON.stringify({id:line,generation,sequence:++sequence,stamp}))
  }
}else{
  const remote=process.argv.includes("--ssh"),dest=process.argv[process.argv.indexOf("--ssh")+1]
  if(remote)assert.match(dest,/^[A-Za-z0-9][a-zA-Z0-9_-]{0,63}$/, "Use an explicit, preconfigured SSH alias")
  const open=async()=>{
    const proc=remote?spawn("ssh",["-T","-o","BatchMode=yes","-o","StrictHostKeyChecking=yes",dest,"node experiments/field/clock-peer.mjs --peer"],{windowsHide:true}):spawn(process.execPath,[fileURLToPath(import.meta.url),"--peer"],{windowsHide:true})
    const ended=once(proc,"close");proc.stderr.resume();proc.stdin.on("error",()=>{})
    const reader=createInterface({input:proc.stdout});let seq=0
    async function probe(){
      const id=randomUUID(),wait=once(reader,"line",{signal:AbortSignal.timeout(4500)})
      const start=monotonic();proc.stdin.write(id+"\n");const [line]=await wait,end=monotonic()
      const msg=JSON.parse(line);assert.equal(msg.id,id);assert.equal(msg.sequence,++seq)
      return {start,end,generation:msg.generation,clock:{sentMs:start,receivedMs:end,remoteMs:msg.stamp,sampleMs:msg.stamp}}
    }
    async function close(){proc.stdin.end();const timer=setTimeout(()=>proc.kill(),3000);try{await ended}finally{clearTimeout(timer);reader.close()}}
    try{await probe();return {probe,close}}catch(e){await close();throw e}
  }
  const old=new GrantClock(),latencies=[];let last
  function read(g,q){return g.read(q.clock,q.start,q.end,q.generation)}
  const rejected=[]
  const peer=await open()
  try{
    for(let i=0;i<60;i++){const q=await peer.probe();read(old,q);last=q;latencies.push(q.end-q.start);await delay(18)}
    for(const fault of ["jump","rollback","delayed","disconnect"]){
      const g=new GrantClock();read(g,last);const q=await peer.probe()
      if(fault==="jump"){q.clock.remoteMs+=90;q.clock.sampleMs+=90}
      if(fault==="rollback"){q.clock.remoteMs-=90;q.clock.sampleMs-=90}
      if(fault==="delayed"){q.clock.receivedMs+=100;q.end+=100}
      if(fault==="disconnect"){q.start+=1600;q.end+=1600;q.clock.sentMs+=1600;q.clock.receivedMs+=1600;q.clock.remoteMs+=1600;q.clock.sampleMs+=1600}
      assert.throws(()=>read(g,q));rejected.push(fault)
    }
  }finally{await peer.close()}
  const next=await open()
  try{const q=await next.probe();assert.notEqual(q.generation,last.generation);assert.throws(()=>read(old,q));rejected.push("reconnect");read(new GrantClock(),q)}finally{await next.close()}
  const sorted=latencies.slice().sort((a,b)=>a-b)
  const result={transport:remote?"provided-alias":"same-machine-process",physicalDevicesVerified:false,checks:latencies.length,rejected,reopened:true,p95Ms:+sorted[Math.ceil(.95*sorted.length)-1].toFixed(3)}
  console.log(JSON.stringify(result))
  if(process.argv.includes("--record")){const d=new URL("../../results/field-62/",import.meta.url);await mkdir(d,{recursive:true});await writeFile(new URL(remote?"clock-external.json":"clock.json",d),JSON.stringify(result,null,1)+"\n",{flag:"wx"})}
}
