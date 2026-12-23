// Reusable read-only review. The host provides a normalized, already authorized
// observation. Delays are evidence windows, never retry instructions.
export function reviewReceipt({observation:o,memory:m,meta}){
  const handoff=reason=>({status:"handoff",reason})
  const id=s=>typeof s==="string" && s.trim().length>0 && s.length<=96
  if(!o || !m || !id(m.request) || !id(m.target) || o.request!==m.request || o.target!==m.target)return handoff("identity")
  if(!Number.isSafeInteger(o.sequence) || o.sequence<1 || (m.sequence!==undefined && o.sequence<=m.sequence))return handoff("stale")
  if(!["none","matching","conflicting"].includes(o.readback))return handoff("unavailable")
  const r=o.receipt
  if(r!==null){
    if(!r || r.request!==m.request || r.target!==m.target)return handoff("identity")
    if(!["applied","refused"].includes(r.result))return handoff("unavailable")
    if(o.readback==="conflicting" || (r.result==="refused" && (o.readback==="matching" || m.matched)))return handoff("conflict")
    return {status:"done",value:{reported:r.result,sequence:o.sequence,readback:o.readback,verified:false}}
  }
  if(o.readback==="conflicting")return handoff("conflict")
  if(meta.checksLeft<=0)return handoff("unknown")
  const matched=o.readback==="matching" || !!m.matched
  const afterMs=matched?20:meta.seq===1?50:100
  return {status:"again",afterMs,memory:{target:m.target,request:m.request,sequence:o.sequence,matched}}
}
