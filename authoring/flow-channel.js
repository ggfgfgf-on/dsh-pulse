import {z} from "zod"

const nonce=z.string().regex(/^[a-f0-9]{32}$/)
const issuer=z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)
const ticket=z.string().uuid()
const operation=z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/)
const binding=z.strictObject({pid:z.number().int().positive(),birth:z.string().regex(/^[0-9]{1,20}$/),window:z.string().regex(/^-?[0-9]{1,20}$/)})
const button={issuer,owner:binding,control:z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/)}
const row=z.string().regex(/^[0-9a-f]{8}-[1-9][0-9]?$/)
const slot=z.number().int().min(1).max(4).optional()
const request=z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("batch-scope")}),
  z.strictObject({action:z.literal("scene-check"),lease:nonce,id:ticket,preflight:z.literal(true).optional(),
    part:z.number().int().min(0).max(15).optional(),previous:ticket.optional(),same:z.boolean().optional()}),
  z.strictObject({action:z.literal("task-proof-status"),id:ticket}),
  z.strictObject({action:z.literal("task-scope"),slot}),
  z.strictObject({action:z.literal("task-preview"),slot}),
  z.strictObject({action:z.literal("task-memory-preview"),scope:z.string().regex(/^[0-9a-f]{64}$/)}),
  z.strictObject({action:z.literal("task-memory-filter"),section:z.enum(["routes","effects","drafts"]),payload:z.string().min(1).max(34000),scope:z.string().regex(/^[0-9a-f]{64}$/)}),
  z.strictObject({action:z.literal("task-memory-clear"),scope:z.string().regex(/^[0-9a-f]{64}$/)}),
  z.strictObject({action:z.literal("task-memory-load"),scope:z.string().regex(/^[0-9a-f]{64}$/),payload:z.string().min(1).max(34000)}),
  z.strictObject({action:z.literal("task-arm"),slot,digest:z.string().regex(/^[a-f0-9]{64}$/),generation:nonce}),
  z.strictObject({action:z.literal("task-preflight"),slot,scope:z.string().regex(/^[0-9a-f]{64}$/),settled:z.union([ticket,z.literal("")]),generation:nonce,payload:z.string().min(1).max(42000),
    reservedStep:z.string().max(32),confirmed:z.boolean()}),
  z.strictObject({action:z.literal("task-restore"),slot,scope:z.string().regex(/^[0-9a-f]{64}$/),settled:z.union([ticket,z.literal("")]),generation:nonce,payload:z.string().min(1).max(42000),
    reservedStep:z.string().max(32),confirmed:z.boolean()}),
  z.strictObject({action:z.literal("web-list")}),
  z.strictObject({action:z.literal("web-read")}),
  z.strictObject({action:z.literal("web-navigate"),operation:nonce,page:z.string().regex(/^[a-f0-9]{64}$/),segment:z.string().regex(/^[a-f0-9]{64}$/),op:z.enum(["open","next","prev"]),row:z.string().regex(/^[0-9a-f]{8}-(?:page|[1-9][0-9]?)$/)}),
  z.strictObject({action:z.literal("web-plan"),rows:z.array(row).min(1).max(48)}),
  z.strictObject({action:z.literal("web-use"),ticket,slot:z.number().int().min(0).max(47)}),
  z.strictObject({action:z.literal("web-preview"),row}),
  z.strictObject({action:z.literal("web-check"),ticket}),
  z.strictObject({action:z.literal("issuers"),owner:binding.optional(),control:button.control.optional()}),
  z.strictObject({action:z.literal("prepare"),...button}),
  z.strictObject({action:z.literal("confirm"),...button,ticket}),
  z.strictObject({action:z.literal("resolve"),issuer,operation,seal:z.string().regex(/^[a-f0-9]{64}$/)})
 ])

// This private channel has no tool registration. The native panel originates all
// requests. Neither host replies nor adapter data can request a native action.
export function flowChannel(agent,life,send,invoke){
  let job,lease
  function cancel(){
    job?.abort();job=null
    if(lease)lease.abort()
  }
  async function receive(message){
    if(message.kind==="flow-link-abort"){cancel();return}
    const {nonce:id}=message
    if(!nonce.safeParse(id).success)return
    cancel();const ctl=job=new AbortController()
    const navigate=["web-read","web-navigate"].includes(message.request?.action)
    const signal=AbortSignal.any([ctl.signal,life,AbortSignal.timeout(navigate?6200:3900)])
    const reply=data=>{if(!life.aborted&&ctl===job)send({kind:"flow-link-result",nonce:id,...data})}
    try{
      const args=request.parse(message.request)
      const {data,watch}=await invoke(agent,args,signal)
      signal.throwIfAborted()
      if(watch){
        lease=ctl
        const revoke=()=>{
          if(lease!==ctl)return
          lease=null;ctl.abort()
          if(!life.aborted)send({kind:"flow-link-revoke",nonce:id})
        }
        watch.addEventListener("abort",revoke,{once:true});watch.throwIfAborted()
      }
      signal.throwIfAborted()
      if(data.issue){reply({ok:false,issue:data.issue});return}
      reply({ok:true,...data})
    }catch{
      if(lease===ctl)lease=null
      reply({ok:false})
    }finally{if(job===ctl)job=null;if(lease!==ctl)ctl.abort()}
  }
  return {receive,cancel}
}
