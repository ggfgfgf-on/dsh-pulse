import {compile} from "../bridge.js"
import {makePlanner} from "../planner.js"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {setTimeout as sleep} from "node:timers/promises"
import assert from "node:assert/strict"

const {exe,clear}=await compile("--flow")
const child=spawn(exe,[],{windowsHide:true,stdio:["pipe","pipe","inherit"]})
const killed=new Promise(resolve=>child.once("close",resolve))
const timeout=setTimeout(()=>child.kill(),42000)
const output=createInterface({input:child.stdout})[Symbol.asyncIterator]()
const get=async()=>{const {value,done}=await output.next();if(done)throw Error("premature EOF");return value.trim()}
const put=op=>child.stdin.write(op+"\n")
const trials=[]
const chunks={single:[[50,"press 1\n"]],partial:[[5,"p"],[18,"ress "],[38,"1"],[50,"\n"]],slow:[[7,"p"],[48,"ress "],[105,"1"],[147,"\n"]]}
const cases=Object.keys(chunks), policies=["off","rule","net"]
async function shot(shape,policy){
  put("begin");assert.equal(await get(),"armed")
  const started=performance.now()
  const ctx={get:()=>({async *stream(){
    for(const [ms,text] of chunks[shape]){
      await sleep(Math.max(0,ms-(performance.now()-started)))
      yield {type:"text-delta",index:0,text}
    }
    await sleep(Math.max(0,350-(performance.now()-started)))
    yield {type:"finish",reason:{kind:"stop"}}
  }})}
  let warmed=false, fired=0
  const p=makePlanner(ctx,{id:"counter",model:{current:()=>({provider:"local",model:"replay"})}},m=>{
    if(m.kind==="warm"){put("warm");warmed=true}
    if(m.kind==="line"){assert.equal(m.line,"press 1");put("press");fired++}
    if(m.kind==="error")throw Error(m.text)
  },18000,policy)
  await p.receive({kind:"ask",mode:"window",id:1,text:"counter"});assert.equal(fired,1)
  const row=JSON.parse(await get());assert(row.submit>=row.preview && row.click>=row.submit-0.05)
  return {shape,policy,warmed,...row}
}
const q=(a,r)=>a.sort((x,y)=>x-y)[Math.ceil(a.length*r)-1]
try{
  assert.equal(await get(),"ready")
  for(const policy of policies)await shot("partial",policy)
  for(let i=0;i<16;i++) for(const name of cases) for(let j=0;j<3;j++){
    trials.push(await shot(name,policies[(j+i)%3]))
  }
  const table=[]
  for(const shape of cases)for(const policy of policies){
    const g=trials.filter(x=>x.shape===shape && x.policy===policy)
    const row={shape,policy,N:g.length,hints:g.filter(x=>x.warmed).length,hits:g.filter(x=>x.used).length}
    for(const k of ["complete","wait","preview","submit","click"])for(const pc of [50,95])row[k+pc]=q(g.map(x=>x[k]),pc/100)
    table.push(row)
  }
  console.log(JSON.stringify({method:"Synthetic text-delta schedule, real WinForms UIA counter, ms. Mock confirmation; no network.",chunks,table,trials}))
}finally{child.stdin.end();await killed;clearTimeout(timeout);await clear()}
