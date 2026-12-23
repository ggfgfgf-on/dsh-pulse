// All inputs are detached results from one controlled fixture. No commands, IDs or observations are inferred.
export function estimate(input){
  const exact=(value,fields)=>value && typeof value==="object" && Object.keys(value).sort().join(",")===fields
  const valid=(n,a,b)=>Number.isFinite(n) && n>=a && n<=b
  const reject=reason=>({status:"abstain",reason})
  const m=input?.model
  if(!exact(input,"cases,domain,model") || input.domain!=="pulse-lane-replay-v1" ||
    !exact(m,"domain,lagMs,radiusPx,trainingApplied") || m.domain!==input.domain ||
    !valid(m.lagMs,10,120) || !valid(m.trainingApplied,0,1) || !Array.isArray(m.radiusPx) ||
    m.radiusPx.length!==4 || !m.radiusPx.every(v=>valid(v,0,90)) ||
    !Array.isArray(input.cases) || !input.cases.length || input.cases.length>16)return reject("scope")
  const round=x=>Math.round(x*1000)/1000||0
  const actions=["coast","brake","wait100","reverse"]
  function one(q){
    if(!exact(q,"action,atMs,frames,key,receipt,state"))return reject("schema")
    const {action,atMs,frames,key,receipt,state:s}=q
    if(!exact(s,"status,v,x") || s.status!=="ready" || !valid(s.x,80,272) || !Number.isFinite(s.v) ||
       !valid(Math.abs(s.v),50,240))return reject("no-stable-prefix")
    const id=actions.indexOf(action),start=id===2?100:0,change=id===0?0:id===3?2:1
    if(id<0 || ![0,100,200].includes(atMs) || typeof key!=="string" || key.length<1 || key.length>96 ||
       !Array.isArray(frames) || frames.length>2)return reject("request")
    const speed=s.v/1000,free=t=>s.x+t*speed
    const on=t=>free(t)-change*speed*Math.max(0,t-start-m.lagMs)
    let ack=null,last=null,previous=-1
    if(receipt!==null){
      if(!exact(receipt,"key,receivedMs,value") || !valid(receipt.receivedMs,0,1000))return reject("receipt")
      if(receipt.receivedMs<=atMs){
        if(receipt.key!==key || receipt.receivedMs<start || !change || !["applied","refused"].includes(receipt.value))return reject("receipt-binding")
        ack=receipt.value
      }
    }
    for(const f of frames){
      if(!exact(f,"atMs,key,readyMs,x") || !valid(f.readyMs,0,1000))return reject("frame")
      if(f.readyMs>atMs)continue
      if(f.key!==key || !valid(f.atMs,0,f.readyMs) || f.atMs<=previous || !valid(f.x,0,352))return reject("frame-binding")
      if(f.readyMs-f.atMs>60)return reject("slow-frame")
      previous=f.atMs;last=f
    }
    if(last && atMs-last.atMs>80){
      if(!ack)return reject("stale")
      last=null // An independent bound receipt remains usable without a fresh frame.
    }
    let status=change?"pending":"coast",x=on(300)
    const gate=Math.max(2,1.5*m.radiusPx[0])
    if(last){
      const t=last.atMs,delta=(free(t)-last.x)*Math.sign(speed)
      const maxShift=change*Math.abs(speed)*Math.max(0,t-start)
      if(delta < -gate || delta>maxShift+gate)return reject("unexplained-motion")
      if(change && t>start){
        const moved=delta>gate
        if((moved && ack==="refused") || (!moved && ack==="applied" && t-receipt.receivedMs>=60))return reject("conflict")
        if(moved){
          // The observed displacement supplies the remaining correction; do not
          // keep extrapolating a pre-action trajectory when it has already changed.
          status="motion-change"
          x=last.x+(1-change)*speed*(300-t)
        }else if(t-start>=m.lagMs+20 && !ack){
          status="no-change-yet";x=free(300)
        }
      }
    }
    if(ack==="refused"){status="reported-refusal";x=free(300)}
    if(ack==="applied"){
      if(status!=="motion-change" && receipt.receivedMs>start+m.lagMs)
        x=free(300)-change*speed*Math.max(0,300-receipt.receivedMs)
      status="reported-effect"
    }
    if(!valid(x,0,352))return reject("edge")
    return {status,receipt:ack,observedAt:last?.atMs??null,estimateX:round(x),
      priorEffect:change?{trainingRate:m.trainingApplied,x:round(on(300)),radius:m.radiusPx[id]}:null,
      priorCoast:{x:round(free(300)),radius:m.radiusPx[0]}}
  }
  return {kind:"historical-estimates",verified:false,atMs:300,results:input.cases.map(one)}
}
