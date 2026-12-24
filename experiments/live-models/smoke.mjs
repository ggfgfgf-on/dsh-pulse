import {launchInference} from "../../authoring/runtime/process.js"
import assert from "node:assert/strict"
const [pack,route="ltc",device="cpu"]=process.argv.slice(2)
const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),45000)
try{
  const worker=await launchInference(route,{device,pack,signal:ac.signal})
  try{
    const frames=[]
    for(let i=0;i<14;i++){
      const x=await worker.infer({at:80*i,grid:Array.from({length:16},(_,j)=>((j+i)%8)/8),work:4,rgb:Buffer.alloc(4608,120).toString("base64")})
      assert.equal(x.depth,i%12+1);frames.push(x.ms)
    }
    worker.reset();assert.equal((await worker.infer({at:1,grid:Array(16).fill(0),work:0,rgb:Buffer.alloc(4608).toString("base64")})).depth,1)
    console.log(JSON.stringify({route,device,startup:worker.startupMs,ms:frames,usage:worker.usage}))
  }finally{assert.equal(await worker.close(),true)}
}finally{clearTimeout(timer)}
