import {z} from "zod"
import {takeoverPreview,inspectTakeover} from "./takeover-preview.js"

const label=z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/)
const count=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const snapshot=takeoverPreview.shape.sample
const reply=z.strictObject({request:label,version:count,serverTime:count,detailsUntil:count.nullable(),dedupUntil:count.nullable(),
  remote:snapshot.shape.remote.unwrap()})
export const networkPreview=z.strictObject({action:z.literal("networkProbe"),sample:z.strictObject({
  local:snapshot.omit({remote:true}),request:label,minVersion:count,reply:reply.nullable()
})})

const notes={
  offline:"查询没有收到完整回复。只能重新查询原操作号，不得重送写入。",
  stale_reply:"本次查询编号不符或版本落后。丢弃这条回复，不推进检查点。",
  expired:"完整回执已过期，去重标记仍在。不能凭现值确认成功或重新执行。",
  forgotten:"结果与去重标记均已过期。必须另查业务流水，不再派发。",
  lifetime:"保留期信息不完整或次序相反，交还复核。",
  changed_owner:"服务端未确认本次持有者和代次，暂停交接。"
}
// A transport failure, a missing operation and an expired receipt are different facts.
export function inspectNetwork(input){
  const {sample:{local,request,minVersion,reply:r}}=networkPreview.parse(input)
  const stop=(result,reason,retention="unknown")=>({simulation:true,result,reason,retention,prefix:0,
    verified:local.intents.filter(t=>t.verified).length,total:local.plan.length,signal:local.signal,
    next:null,actionable:false,canResend:false,notice:notes[reason]})
  if(!r)return stop("unknown","offline")
  if(r.request!==request||r.version<minVersion)return stop("unknown","stale_reply")
  const remote=r.remote
  if(remote.owner!==local.owner||remote.fence!==local.fence)return stop("fenced","changed_owner")
  const verdict=inspectTakeover({action:"takeoverProbe",sample:{...local,remote}})
  if(verdict.reason==="binding")return {...verdict,retention:"unknown"}
  if((r.detailsUntil===null)!==(r.dedupUntil===null)||r.detailsUntil!==null&&r.detailsUntil>r.dedupUntil)return stop("review","lifetime")
  if(r.detailsUntil!==null&&r.serverTime>=r.detailsUntil){
    if(r.serverTime>=r.dedupUntil)return stop("unknown","forgotten","gone")
    return stop("unknown","expired","marker")
  }
  if(r.detailsUntil===null&&remote.entries.some(t=>["applied","skipped","denied"].includes(t.state)))return stop("review","lifetime")
  const retention=r.detailsUntil===null?"none":"within_window"
  if(verdict.reason==="grant")return {...verdict,retention,reason:"needs_confirmation",notice:"仍需新的单步确认，未授权，不得直接派发。"}
  return {...verdict,retention}
}
