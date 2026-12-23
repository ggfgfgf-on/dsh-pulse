// This fixture policy is guest code. Pulse never sees a built-in list of lane actions.
export function decide({observation:o,memory,meta}){
  const stop=reason=>({status:"handoff",reason})
  const valid=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi
  const fields=(v,names)=>v&&typeof v==="object"&&Object.keys(v).sort().join(",")===names
  if(!fields(o,"ack,action,atMs,frame,key,state") || !fields(o.state,"v,x") ||
    !valid(o.state.x,80,272)||!Number.isFinite(o.state.v)||!valid(Math.abs(o.state.v),50,240)||
    !valid(o.atMs,200,380)||typeof o.key!=="string"||!o.key)return stop("unavailable")
  const actions=["coast","brake","wait100","reverse"],id=actions.indexOf(o.action)
  if(id<0)return stop("unavailable")
  const {x,v}=o.state,t=o.atMs,begin=id===2?100:0,k=[0,1,1,2][id],lag=65.718
  const coast=u=>x+v*u/1000
  const projected=when=>coast(400)-k*v*Math.max(0,400-when)/1000
  const first=meta.seq===1
  if(!first && (!memory || memory.key!==o.key || memory.action!==o.action || memory.x!==x || memory.v!==v))return stop("identity")
  if(!first && !(t>memory.atMs))return stop("stale")
  const fixed={now:0,wait20:20,wait50:50,wait100:100}
  const policy=first?(memory?.policy??"adaptive"):memory.policy
  if(policy!=="adaptive" && !Object.hasOwn(fixed,policy))return stop("unavailable")
  const a=o.ack,f=o.frame
  if(a && (!fields(a,"key,receivedMs,value") || a.key!==o.key || !k))return stop("identity")
  if(a && (!valid(a.receivedMs,begin,t) || !["refused","applied"].includes(a.value)))return stop("stale")
  if(f && (!fields(f,"atMs,key,readyMs,x") || f.key!==o.key))return stop("identity")
  if(f && (!valid(f.atMs,0,t) || !valid(f.readyMs,f.atMs,t) || !valid(f.x,0,352) || f.readyMs-f.atMs>60 ||
    (!first && memory.frameAt!==null && f.atMs<=memory.frameAt)))return stop("stale")
  if(!first && a && memory.ack && a.value!==memory.ack.value)return stop("conflict")
  const ack=a??(!first?memory.ack:null)
  const seen=f && t-f.atMs<=80?f:null
  const displacement=seen?(coast(seen.atMs)-seen.x)*Math.sign(v):null
  if(seen && (displacement < -2 || displacement>k*Math.abs(v)*Math.max(0,seen.atMs-begin)/1000+2))return stop("conflict")
  const moved=seen && displacement>2
  const earlier=!first && memory.moved
  if((moved||earlier) && ack?.value==="refused")return stop("conflict")
  if(seen && !moved && (earlier||ack?.value==="applied" && seen.atMs-ack.receivedMs>65))return stop("conflict")
  if(first){
    let ms=0
    if(policy!=="adaptive")ms=fixed[policy]
    else if(k && ack?.value!=="refused"){
      if(!seen)ms=50
      else if(ack && seen.atMs-ack.receivedMs<35)ms=50
      else if(!ack && !moved)ms=100
      else if(moved && displacement<5)ms=20
    }
    if(ms)return {status:"again",afterMs:ms,memory:{key:o.key,action:o.action,x,v,policy,atMs:t,
      frameAt:seen?.atMs??null,ack,moved:!!moved}}
  }
  if(!ack && !seen)return stop("unavailable")
  let point=coast(400),visual=seen?"unchanged":"unavailable"
  if(moved){
    visual="change";point=seen.x+(1-k)*v*(400-seen.atMs)/1000
  }else if(ack?.value==="applied"){
    point=projected(Math.max(begin+lag,ack.receivedMs))
  }else if(k && !ack && seen && seen.atMs-begin<lag+20){
    point=projected(begin+lag)
  }
  if(!valid(point,0,352))return stop("unavailable")
  const outcome=!k?"coast":ack?.value??"unresolved"
  return {status:"done",value:{outcome,visual,estimateX:Math.round(point*1000)/1000,
    targetMs:400,observedMs:seen?.atMs??null,receiptMs:ack?.receivedMs??null,
    needsReview:outcome==="unresolved",verified:false}}
}
