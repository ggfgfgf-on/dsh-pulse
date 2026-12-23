// Only trusted, registered host adapters implement audit(). Neither the model
// nor a DOM projection can supply, edit or authorize a journal entry.
import {createHash} from "node:crypto"
import {z} from "zod"

const tag=z.string().regex(/^[a-zA-Z0-9_.:-]{1,80}$/)
const natural=z.number().int().nonnegative().safe()
const policy=z.enum(["uniform","auto","discover","periodic","duplex","event"])
const latency=z.number().int().min(0).max(300).nullable()
const comparison=z.strictObject({number:natural,target:tag,policy,uniformMs:latency,candidateMs:latency,
  budget:z.number().int().min(1).max(125),candidateReads:natural,uniformReads:natural})
const windowSchema=z.strictObject({policy,delta:z.array(z.number().int().min(-300).max(300)).max(32),
  timely:z.array(z.number().int().min(-1).max(1)).max(32)})
const timely=ms=>Number(ms!==null&&ms<=50)

// Caught-up application journal only. Never infer a comparison from operation success.
function append(state,row){
  const pair=row.comparison
  if(!pair){delete state.window;return}
  if(pair.policy==="uniform"||pair.number!==row.number||pair.target!==row.target||
    pair.uniformReads>pair.budget||pair.candidateReads>pair.budget||
    pair.uniformMs!==null&&!pair.uniformReads||pair.candidateMs!==null&&!pair.candidateReads)
    throw Error("同目标对照凭据无效，未更新经验。")
  if(state.window?.policy!==pair.policy)state.window={policy:pair.policy,delta:[],timely:[]}
  const w=state.window
  w.delta.push((pair.candidateMs??300)-(pair.uniformMs??300))
  w.timely.push(timely(pair.candidateMs)-timely(pair.uniformMs))
  if(w.delta.length>32){w.delta.shift();w.timely.shift()}
}

export function suggest(window,ready=true){
  if(!window)return null
  const {delta,timely,policy}=window,n=delta.length
  const empty=reason=>({suggested:null,compared:policy,count:n,reason,verified:false})
  if(!ready)return empty("incomplete")
  if(n<12||n!==timely.length)return empty("insufficient")
  const avg=a=>a.reduce((s,x)=>s+x,0)/a.length
  const early=avg(delta.slice(0,-6)),late=avg(delta.slice(-6))
  if(Math.abs(early-late)>65||early*late<0&&Math.abs(late)>15)return empty("drift")
  const d=avg(delta),se=Math.sqrt(delta.reduce((s,x)=>s+(x-d)**2,0)/(n*(n-1)))
  if(Math.abs(d)<Math.max(6,1.96*se)||d*avg(timely)>0)return empty("uncertain")
  return {suggested:d<0?policy:"uniform",compared:policy,count:n,reason:"paired-journal",
    costDeltaMs:Math.round(d*100)/100,timelyNet:timely.reduce((s,x)=>s+x,0),verified:false}
}

const stored=z.strictObject({generation:natural,version:tag,seq:natural,applied:natural,refused:natural,
  recent:z.array(z.number().int().min(0).max(1)).max(32),window:windowSchema.optional()})
const definition={name:"pulse_adapter_experience",version:1,layout:"per-record",tables:{counts:{valueSchema:stored}}}
const ack=z.strictObject({number:natural,target:tag,result:z.enum(["applied","refused"])})
const item=z.strictObject({number:natural,target:tag,attempts:z.literal(1),receipt:ack.nullable(),
  changes:natural,final:z.enum(["before","after","unknown"]),comparison:comparison.optional()})
const batch=z.strictObject({binding:z.strictObject({instance:tag,version:tag,context:tag}),
  generation:natural,after:natural,events:z.array(item).max(64)})
const id=parts=>createHash("sha256").update(JSON.stringify(parts)).digest("hex")

// A receipt sequence is the immutable operation number in this application
// journal. Never advance across a gap: an unresolved event can be retried
// on the next explicit read, but a side effect is never retried here.
function fold(current,events){
  const state={...current,recent:current.recent.slice()}
  if(current.window)state.window={...current.window,delta:current.window.delta.slice(),timely:current.window.timely.slice()}
  let reason="caught-up"
  for(const row of events){
    if(row.number!==state.seq+1)throw Error("对账编号不连续，未更新经验。")
    const r=row.receipt
    if(!r){reason="pending";break}
    const positive=r.result==="applied"
    if(r.target!==row.target||r.number!==row.number||row.changes!==Number(positive)||
       row.final!==(positive?"after":"before"))throw Error("独立记录不一致，未更新经验。")
    append(state,row)
    state.seq++;state[r.result]++;state.recent.push(Number(positive))
    if(state.recent.length>32)state.recent.shift()
  }
  if(reason==="caught-up"&&events.length===64)reason="batch-limit"
  return {state,reason}
}

function summary(state,reason){
  const n=state.recent.length,mean=v=>v.reduce((s,x)=>s+x,0)/v.length
  const change=n<32?null:mean(state.recent.slice(16))-mean(state.recent.slice(0,16))
  const drift=change!==null && Math.abs(change)>=.5
  return {basis:"adapter-journal",verified:false,reason,applied:state.applied,refused:state.refused,
    ...(state.window?{strategy:suggest(state.window,reason==="caught-up"&&!drift)}:{}),
    recentCount:n,change,drift,estimate:n>=8&&!drift&&reason==="caught-up"?(1+mean(state.recent)*n)/(n+2):null}
}

export class HistoryStore {
  #storage;#opening;#tail=Promise.resolve();#closed=false
  constructor(ctx){this.#storage=ctx?.storageDomain}
  async close(){
    this.#closed=true;await this.#tail
    if(this.#opening)await (await this.#opening).close()
  }
  read(args){
    if(this.#closed || !this.#storage)throw Error("当前宿主不支持持久对账。")
    const job=this.#tail.then(()=>this.#process(args))
    this.#tail=job.catch(()=>{});return job
  }
  async #process({workspace,name,reader,scope,signal,bounded}){
    signal.throwIfAborted()
    if(this.#closed)throw Error("经验库已关闭。")
    const {binding,operation,generation}=reader
    const partition=id([workspace,name,binding.context,tag.parse(operation)])
    natural.parse(generation)
    this.#opening??=this.#storage.open(definition).catch(e=>{this.#opening=undefined;throw e})
    const table=(await this.#opening).table("counts")
    const previous=table.get(partition)
    if(previous && (previous.generation>generation || (generation===previous.generation && previous.version!==binding.version)))
      throw Error("应用版本过期或冲突，请重新连接。")
    const current=previous?.generation===generation?previous:{generation,version:binding.version,seq:0,applied:0,refused:0,recent:[]}
    await scope(signal)
    const raw=await bounded(signal,()=>reader.audit({after:current.seq,limit:64,signal}))
    const data=batch.safeParse(raw)
    if(!data.success)throw Error("对账凭据格式不完整，未更新经验。")
    const packet=data.data
    if(packet.generation!==generation||packet.after!==current.seq||
       ["instance","context","version"].some(k=>binding[k]!==packet.binding[k]))throw Error("对账来源已改变。")
    const {state,reason}=fold(current,packet.events)
    await scope(signal);signal.throwIfAborted()
    if(this.#closed)throw Error("经验库已关闭。")
    if(previous!==current || state.seq!==current.seq)await table.put(partition,stored.parse(state))
    signal.throwIfAborted()
    return summary(state,reason)
  }
}
