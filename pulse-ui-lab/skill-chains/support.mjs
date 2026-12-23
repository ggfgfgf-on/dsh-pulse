import {mkdtemp,rm} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {randomUUID} from "node:crypto"
import assert from "node:assert/strict"
import {open} from "../authoring/host.mjs"

export async function hostAt(dir,workspace="lab:chain",session=randomUUID()){
  const host=await open(dir,workspace,session),{ctx,agent}=host
  const tool=async(name,args,signal=AbortSignal.timeout(10000))=>{
    const calls=[{type:"tool-call",id:randomUUID(),name,arguments:JSON.stringify(args)}]
    const row=(await ctx.tools.execute({agent,signal,calls})).results[0].result
    if(row.isError)throw Error(row.error?.message??"tool rejected")
    return row.value
  }
  const command=rawInput=>ctx.commands.find(agent,"pulse").handler({agent,rawInput,signal:AbortSignal.timeout(5000)})
  const chain=(args,signal)=>tool("pulse_chain",args,signal)
  const grant=async kind=>{const msg=await command("listen "+kind);assert.equal(msg.kind,"success",msg.text)
    const response=await chain({action:"list"});assert.equal(response.sources.length,1);return response.sources[0]}
  return {...host,chain,tool,command,grant}
}
export const target={key:"sample",instance:"unit-1",role:"row"}
export const steps=[{id:"locate",rev:1,expect:"loading"},{id:"settle",rev:1,expect:"ready"}]
export const action=(row,action,extra={})=>({action,id:row.id,base:row.tag,rev:row.head,...extra})
export const stage=(state,number=1,extra={})=>({atMs:(number-1)*60,observation:{values:{structure:{
  sourceId:"source-a",version:"v1",revision:number,items:[{...target,state,...extra}]}}}})
export const sample=()=>({frames:[stage("loading"),stage("ready",2)],durationMs:600,limit:4,initial:{...target}})
export function child(id,expected,previous=null,opts={}){
  const input={observation:{...target,state:expected,revision:previous?2:1},memory:{previous},meta:{seq:1,step:previous?2:1}}
  return {action:"draft",base:"new",id,description:"read selected row",kind:"skill",
    source:"({observation:o,memory:m})=>m.previous!=="+JSON.stringify(previous)+"?{status:'handoff',reason:'conflict'}:"+
      "o.state==='pending'?{status:'again',afterMs:20,memory:m}:{status:'done',value:o.state}",
    examples:[{name:"sample",input,expected:{status:"done",value:expected}}],...opts}
}
export async function adopt(call,draft){
  const row=await call(draft),verified=await call(action(row,"test"));assert.equal(verified.lastCheck.failed,null)
  return call(action(verified,"activate"))
}
export async function twoSkills(host){
  const first=await adopt(host.call,child("locate","loading"))
  const second=await adopt(host.call,child("settle","ready","loading"))
  return [first,second]
}
export async function withTemp(task){
  const dir=await mkdtemp(join(tmpdir(),"pulse-chain-"))
  try{return await task(dir)}finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}
