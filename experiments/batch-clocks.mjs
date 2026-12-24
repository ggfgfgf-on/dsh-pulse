import assert from "node:assert/strict"
import {Worker,isMainThread,parentPort,workerData} from "node:worker_threads"
import {randomUUID} from "node:crypto"
import {once} from "node:events"
import {ReaderRegistry} from "../authoring/sense/structured.js"
import {Verification} from "../authoring/sense/verification.js"

// Separate monotonic origins and message queues, not a physical-device drift test.
if(!isMainThread){
  const {index,group,offset}=workerData
  const binding={instance:"device-"+index,version:"1",context:"fixture"}
  const target={key:"record",instance:"s"+index,role:"row"}
  const intent={operation:"op-"+index,batch:{id:group,index,size:2},kind:"set",before:"new",wanted:"done",target,initialRevision:1,epoch:3}
  const streamId=randomUUID()
  let sequence=0
  parentPort.on("message",({challenge,read,inject})=>{
    const sampleMs=performance.now()+offset+(inject==="jump"?1000:0)
    const state={binding,owner:3,revision:2}
    const data=read?{...state,items:[{...target,state:"done"}]}:
      {...state,...intent,state:"applied",observed:"done",changes:1,challenge}
    parentPort.postMessage({...data,remoteMs:sampleMs,sampleMs,
      evidence:{challenge,sequence:inject==="repeat"?sequence:++sequence,streamId}})
  })
  parentPort.postMessage({binding,verification:{...intent,clock:"remote",streamId}})
}else{
  const registry=new ReaderRegistry(),workers=[],owner={id:"offline"},group=randomUUID()
  const ctx={workspaceFiles:{scopeOf:()=>({sessionId:owner.id,workspaceRoot:"isolated"})}}
  const checks=new Verification(ctx,registry)
  let fault="",saved=0
  const names=["alpha","beta"]
  try{
    for(const [i,name] of names.entries()){
      const channel=new Worker(new URL(import.meta.url),{workerData:{index:i+1,group,offset:i?20000:80000}})
      workers.push(channel)
      const [meta]=await once(channel,"message",{signal:AbortSignal.timeout(5000)})
      const request=async({signal,challenge},read)=>{
        const sentMs=performance.now(),wait=once(channel,"message",{signal})
        channel.postMessage({challenge,read,inject:i&&!read?fault:null})
        const [{sampleMs,remoteMs,...value}]=await wait
        return {...value,clock:{sampleMs,remoteMs,sentMs,receivedMs:performance.now()}}
      }
      registry.register({name,verification:true,open:()=>({...meta,read:o=>request(o,true),resolveOperation:o=>request(o,false)})})
    }
    const run=()=>checks.command("verify batch alpha,beta",owner,"isolated",AbortSignal.timeout(3000))
    for(let i=0;i<100;i++){
      assert.match(await run(),/2 项分别取得独立生效回执/);saved++
    }
    for(const [scenario,code] of [["jump","clock-stale"],["repeat","ordered-evidence"]]){
      fault=scenario;await assert.rejects(run(),err=>err.code===code)
    }
    console.log(JSON.stringify({kind:"same-machine-workers",checks:saved,clockJumpsRejected:1,repeatsRejected:1,realDevices:0}))
  }finally{
    checks.revoke(owner);registry.close();await Promise.all(workers.map(w=>w.terminate()))
  }
}
