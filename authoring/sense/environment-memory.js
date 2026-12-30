import {createHash} from "node:crypto"
import {z} from "zod"
import {noEffect} from "./fusion.js"

// A workspace stores only bounded response ratios, indexed by the trusted
// simulator family and its contract. Never persist observations or authority.
const ratio=z.number().min(.25).max(1)
const entry=z.strictObject({response:ratio,count:z.number().int().min(1).max(64)})
const stored=z.strictObject({actions:z.array(entry.nullable()).max(12)})
const spec={name:"pulse_simulation_response",version:1,layout:"per-record",tables:{models:{valueSchema:stored}}}
const digest=data=>createHash("sha256").update(JSON.stringify(data)).digest("hex")

export function rememberSample(samples,step,actual){
  const response=(actual-step.before)/(step.target-step.before)
  if(!Number.isFinite(response)||response<.25-1e-8||response>1+1e-8)return false
  const previous=samples.get(step.action)??{total:0,count:0}
  samples.set(step.action,{total:previous.total+Math.max(.25,Math.min(1,response)),count:previous.count+1})
  return true
}

export function responseModel(samples,prior={}){
  const model=Object.create(null)
  for(const [k,v] of Object.entries(prior??{}))model[k]=v
  for(const [k,v] of samples)model[k]=Math.max(.25,Math.min(1,v.total/v.count))
  return model
}

export class EnvironmentMemory {
  #storage;#opening;#closed=false;#tail=Promise.resolve()
  constructor(storage){this.#storage=storage}
  async close(){
    this.#closed=true;await this.#tail
    if(this.#opening)await (await this.#opening).close()
  }
  access(row,operation,check){
    if(!row.simulator?.memoryKey||!this.#storage)throw Error("environment-memory-unavailable")
    const job=this.#tail.then(async()=>{
      if(this.#closed)throw Error("environment-memory-closed")
      await check()
      this.#opening??=this.#storage.open(spec).catch(e=>{this.#opening=null;throw e})
      const table=(await this.#opening).table("models")
      await check()
      if(this.#closed)throw Error("environment-memory-closed")
      const {fields,actions}=row.contract
      const id=digest([row.workspace,row.simulator.memoryKey,fields,actions])
      const out={...noEffect,kind:"simulation",physicalDispatch:false,historical:true,mayReplay:false}
      if(operation==="clear"){
        if(table.get(id))await table.delete(id)
        return {...out,cleared:true}
      }
      const previous=table.get(id)
      if(previous&&previous.actions.length!==actions.length)throw Error("environment-memory-mismatch")
      const records=actions.map((a,i)=>{
        const old=previous?.actions[i]??null
        const add=operation==="save"?row.samples.get(a.name):null
        if(!add)return old
        const weight=Math.min(old?.count??0,64-add.count)
        const response=((old?.response??0)*weight+add.total)/(weight+add.count)
        return {count:weight+add.count,response:Math.min(1,Math.max(.25,response))}
      })
      if(operation==="save")await table.put(id,stored.parse({actions:records}))
      return {...out,saved:operation==="save",coefficients:records.flatMap((r,i)=>r?[{action:actions[i].name,...r}]:[])}
    })
    this.#tail=job.catch(()=>{})
    return job
  }
}
