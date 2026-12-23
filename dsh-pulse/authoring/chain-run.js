import {z} from "zod"
import {review,reviewSpec,checkDecision} from "./review.js"

const token=z.string().regex(/^[a-zA-Z0-9_.:-]{1,80}$/)
const index=z.number().int().safe().nonnegative()
const waitMs=z.union([z.literal(20),z.literal(50),z.literal(100)])
export const scene=z.string().regex(/^[0-9a-f]{64}$/)
export const name=z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
export const version=index.positive()
const child=z.strictObject({id:name,rev:version,expect:token,afterMs:waitMs.default(20)})
export const recipe=z.array(child).min(2).max(4)
export const pins=z.array(child.extend({uid:z.string().uuid()})).min(2).max(4)
const target=z.strictObject({key:token.refine(s=>!s.startsWith("local:")),instance:token,role:token})
const reading=target.extend({state:token,revision:index})
const proof=z.strictObject({number:version,events:z.array(reading).min(2).max(4)})
export const stream=reviewSpec.superRefine((s,ctx)=>{
  if(!target.safeParse(s.initial).success)ctx.addIssue({code:"custom",path:["initial"],message:"需要 key、instance 和 role。"})
  if(s.channels&&!(s.channels.length===1&&s.channels[0]==="structure"))ctx.addIssue({code:"custom",path:["channels"],message:"组合只读结构。"})
})
const same=(a,b)=>a.key===b.key && a.instance===b.instance && a.role===b.role
const stop=reason=>({value:{status:"handoff",reason}})

// Only the host can advance a stage. A child sees one scoped structure item,
// never a sibling’s source, expected state, receipt or examples.
export async function runChain({session,plan,bundle,spec,signal,guard,commit,practice=false}){
  if(spec.limit<plan.steps.length)throw Error("复查上限小于步骤数，请提高 limit（最多 4 次）。")
  const live=!spec.frames,initial=target.parse(spec.initial)
  const grant=live?session.feeds.list(session.owner,session.workspace).find(s=>s.source===spec.source):null
  if(live && (!grant||grant.scene!==plan.scene))throw Error("当前来源与组合场景不符或已失效，请重新选择来源。")
  if(practice && !grant?.practice)throw Error("练习需要带独立核验记录的应用来源。请先用 /pulse listen api 名称 history。")
  const options=live?{...spec,channels:["structure"]}:spec
  const completed=[];let sourceId,sourceVersion,last=-1,attempt=0,receipt=null
  const wrap=(step,feed)=>{
    if(live&&feed.readOnce?.scene!==plan.scene)throw Error("授权已切换。")
    return async({observation,memory,meta},stopSignal)=>{
      const s=observation?.values?.structure
      if(!s||s.truncated||!Array.isArray(s.items)||s.items.length>32)return stop("unavailable")
      if(!token.safeParse(s.sourceId).success||!token.safeParse(s.version).success)return stop("identity")
      sourceId??=s.sourceId;sourceVersion??=s.version
      if(sourceId!==s.sourceId||sourceVersion!==s.version)return stop("identity")
      if(!index.safeParse(s.revision).success||s.revision<last)return stop("stale")
      last=s.revision
      const rows=s.items.filter(r=>r?.key===initial.key)
      if(rows.length!==1||!same(rows[0],initial))return stop("identity")
      const item=rows[0]
      if(!token.safeParse(item.state).success)return stop("unknown")
      const n=completed.length,required=plan.steps[n]
      const previous=n?completed[n-1].state:null
      const input={observation:{...initial,revision:last,state:item.state},
        memory:attempt===0?{previous}:memory,meta:{...meta,step:n+1,seq:++attempt}}
      const result=await step(input,n);guard();stopSignal.throwIfAborted()
      if(result.error!==undefined)return result
      let response
      try{response=checkDecision(result.value)}catch{return {error:"invalid-update"}}
      if(response.status!=="done")return result
      if(response.value!==required.expect||item.state!==required.expect)return stop("conflict")
      completed.push({...initial,revision:last,state:item.state})
      if(n+1<plan.steps.length){
        attempt=0
        return {value:{status:"again",afterMs:required.afterMs,memory:null}}
      }
      if(live && feed.readOnce.attest){
        let checked
        try{
          checked=proof.safeParse(await feed.readOnce.attest({target:initial,revisions:completed.map(x=>x.revision),signal:stopSignal}))
        }catch{stopSignal.throwIfAborted();return stop("unavailable")}
        guard();stopSignal.throwIfAborted()
        if(!checked.success || checked.data.events.length!==completed.length)return stop("conflict")
        for(const [i,row] of checked.data.events.entries()){
          if(!same(row,initial)||row.revision!==completed[i].revision||row.state!==completed[i].state)return stop("conflict")
        }
        receipt=checked.data.number
      }
      return {value:{status:"done",value:{...initial,state:item.state,revision:last}}}
    }
  }
  return review(session,options,bundle.sources,signal,guard,project=>commit(()=>{
    const r=project()
    return {...r,completed:r.status==="done"?plan.steps.length:Math.min(completed.length,plan.steps.length-1),
      step:Math.min(completed.length+1,plan.steps.length),verified:false}
  },()=>receipt,!!grant?.practice),wrap)
}

// Fixed synthetic fixtures are rebuilt for every test, not copied from a live read.
export function fixtures(steps){
  const item={key:"sample",instance:"unit-1",role:"row"}
  const frames=steps.map(({expect},i)=>({atMs:i*120,observation:{values:{structure:{sourceId:"fixture",
    version:"v1",revision:i+1,items:[{...item,state:expect}]}}}}))
  const run={initial:item,frames,durationMs:700,limit:4}
  const changed=structuredClone(run),missing=structuredClone(run)
  changed.frames[1].observation.values.structure.items[0].instance="unit-2"
  missing.frames[1].observation.values.structure.items=[]
  return [{name:"ordered",stream:run,status:"done"},{name:"replaced",stream:changed,status:"handoff",reason:"identity"},
    {name:"missing",stream:missing,status:"handoff",reason:"identity"}]
}
