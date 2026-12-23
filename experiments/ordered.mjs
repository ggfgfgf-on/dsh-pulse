// Isolated in-memory exercise. The browser, microphone and desktop are never opened.
import assert from "node:assert/strict"
import {ReaderRegistry} from "../authoring/sense/structured.js"
import {Verification} from "../authoring/sense/verification.js"

const workspace="demo",agent={id:"local"},binding={instance:"jobs",version:"v1",context:"demo"}
const target={key:"row1",instance:"batch7",role:"row"}
const intent={operation:"op17",target,kind:"set",before:"Draft",wanted:"Ready",initialRevision:6,epoch:2}
const ctx={workspaceFiles:{scopeOf:async id=>({sessionId:id,workspaceRoot:workspace})}}
const registry=new ReaderRegistry(),check=new Verification(ctx,registry)
for(const mode of ["current","old","restart","unsupported"]){
  let sequence=0,first
  function sample(challenge){
    const sentMs=performance.now(),at=sentMs+60000,receivedMs=performance.now();sequence++
    if(sequence===1)first=challenge
    return {binding,revision:7,owner:2,clock:{sentMs,remoteMs:at,sampleMs:at,receivedMs},
      evidence:{sequence,streamId:mode==="restart"&&sequence>1?"B":"A",challenge:mode==="old"&&sequence===3?first:challenge}}
  }
  const remove=registry.register({name:"jobs",verification:true,open:async()=>({
    binding,verification:{...intent,clock:"remote",...(mode==="unsupported"?{}:{streamId:"A"})},
    read:async({challenge})=>({...sample(challenge),items:[{...target,state:"Ready"}]}),
    resolveOperation:async({challenge})=>({...intent,...sample(challenge),challenge,observed:"Ready",changes:1,state:"applied"})
  })})
  try{
    const result=check.command("verify api jobs ordered",agent,workspace,AbortSignal.timeout(3000))
    if(mode==="current")assert.match(await result,/已生效.*三次响应顺序已核对/)
    else await assert.rejects(result,{old:/不属于本次/,restart:/服务已重启/,unsupported:/不支持远端顺序/}[mode])
    assert.equal(sequence,{current:3,old:3,restart:2,unsupported:0}[mode])
    console.log(mode,"OK",sequence,"responses")
  }finally{remove()}
}
registry.close()
