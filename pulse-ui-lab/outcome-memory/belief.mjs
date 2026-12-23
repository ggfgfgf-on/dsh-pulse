// Normalized observations only. Returned probabilities are never a receipt.
export function belief({observation:o,memory:m,meta}){
  const stop=reason=>({status:"handoff",reason})
  const exact=(obj,fields)=>obj && typeof obj==="object" && Object.keys(obj).sort().join(",")===fields
  const id=s=>typeof s==="string" && s.trim().length>0 && s.length<=96
  const states=["queued","effectLate","effectSilent","refused"]
  const signals=["absent","beforeBusy","beforeIdle","after"]
  const grid=m?.model?.grid
  if(m?.model?.domain!=="pulse-queue-v1" || !Array.isArray(grid) || grid.length!==32 ||
    JSON.stringify(m.model.order)!==JSON.stringify(states) || JSON.stringify(m.model.symbol)!==JSON.stringify(signals))return stop("unavailable")
  if(!exact(o,"at,generation,receipt,request,seq,symbol,target") || !id(m.request) || !id(m.target) ||
    !Number.isSafeInteger(m.generation) || m.generation<1 || o.request!==m.request || o.target!==m.target ||
    o.generation!==m.generation)return stop("identity")
  const n=meta.seq
  if(n===1 && !exact(m,"generation,model,request,target"))return stop("identity")
  if(n>1 && (!Array.isArray(m.history) || m.history.length!==n-1))return stop("stale")
  if(!Number.isInteger(n)||n<1||n>4||o.seq!==n||o.at!==80+(n-1)*100 || (n>1 && m.seq!==n-1))return stop("stale")
  if(meta.elapsedMs!==undefined && meta.elapsedMs!==o.at)return stop("stale")
  const s=signals.indexOf(o.symbol);if(s<0)return stop("unavailable")
  const key=m.request,receipt=o.receipt
  const known={request:key,target:m.target,generation:m.generation,at:o.at,verified:false}
  if(receipt!==null){
    if(!exact(receipt,"request,result,target") || receipt.request!==key || receipt.target!==m.target)return stop("identity")
    if(!["applied","refused"].includes(receipt.result))return stop("conflict")
    return {status:"done",value:{...known,status:"reported",reported:receipt.result,order:states,needsAudit:true,history:m.history??[]}}
  }
  const row=grid[(n-1)*8+2*s+Number(m.matched===true)]
  if(!Array.isArray(row)||row.length!==4||!row.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
    Math.abs(row.reduce((a,b)=>a+b,0)-1)>.00001)return stop("unavailable")
  const history=[...(m.history??[]),{at:o.at,symbol:o.symbol,p:row}]
  if(n===4 || meta.checksLeft===0 || meta.remainingMs<=100){
    return {status:"done",value:{...known,status:"unresolved",needsAudit:true,order:states,history}}
  }
  return {status:"again",afterMs:100,memory:{...m,history,seq:n,matched:m.matched===true||s===3}}
}
