import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {decide} from "./policy.mjs"
const get=async n=>JSON.parse(await readFile(n+".json"))
const counts={trials:0,firstDecisions:0,wrongFrame:0,wrongReceipt:0,changedKey:0,conflict:0,contradictoryReply:0,incomplete:0}
const stop=(r,reason)=>assert.deepEqual(r,{status:"handoff",reason})
const call=(o,m=null)=>decide({observation:o,memory:m,meta:{seq:m?2:1}})
for(const name of ["first","second"]){
  const data=await get(name+"-inputs"),saved=await get(name+"-decisions")
  for(const [i,group] of data.entries())for(const [j,row] of group.entries()){
    const first=row[0].observation,actual=saved.batches[i][j].adaptive
    if(first.action==="coast")continue
    counts.trials++
    const step=call(first)
    const expected=step.status==="again"?[0,step.afterMs]:[0]
    assert.deepEqual(expected,actual.times);counts.firstDecisions++
    const p=row.find(s=>s.atMs===expected.at(-1)).observation
    const result=step.status==="again"?call(p,step.memory):step
    assert.deepEqual(result.value??null,actual.value)
    stop(call({...first,ack:{key:"foreign",value:"applied",receivedMs:123}}),"identity");counts.wrongReceipt++
    if(first.frame){
      stop(call({...first,frame:{...first.frame,key:"foreign"}}),"identity");counts.wrongFrame++
      const masked={...first,ack:null},x=first.state.x+first.state.v*first.frame.atMs/1000
      if((x-first.frame.x)*Math.sign(first.state.v)>2){
        stop(call({...masked,ack:{key:first.key,value:"refused",receivedMs:150}}),"conflict");counts.conflict++
      }
    }
    if(step.status==="again"){
      stop(call({...p,key:"replaced"},step.memory),"identity");counts.changedKey++
      if(step.memory.ack){
        stop(call({...p,ack:{key:p.key,value:"refused",receivedMs:p.atMs}},step.memory),"conflict");counts.contradictoryReply++
      }else{
        stop(call({...p,frame:null,ack:null},step.memory),"unavailable");counts.incomplete++
      }
    }
  }
}
if(process.argv[2]==="record")await writeFile("stress.json",JSON.stringify(counts,null,2),{flag:"wx"})
else assert.deepEqual(counts,await get("stress"))
console.log(counts)
