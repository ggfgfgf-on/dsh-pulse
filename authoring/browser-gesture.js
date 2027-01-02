import {observePress,verifyDuration} from "./hold-timing.js"

// One ordered input channel per Page. Finishing a run is not proof that the
// driver drained. A fresh binding must respect the same in-flight commands.
const channels=new WeakMap()
export function driverBusy(page){return channels.has(page)}
export const releaseGraceMs=120

export async function deliverGesture(page,valid,active,{key,x,y,gesture,hold,expires,finishBy,feedback,adapter}){
  if(driverBusy(page))throw Error("driver-busy")
  const channel={pending:0,closed:false,unsafe:false}
  channels.set(page,channel)
  const delivery={phase:"move",release:"not-needed"}
  const now=()=>performance.now()
  function drain(){
    if(channel.closed&&!channel.pending&&!channel.unsafe)channels.delete(page)
  }
  // Late driver completions only drain the fence. Never continue a timed-out
  // operation, retry a press, or interpret its late resolution as a receipt.
  function command(method,until,send,signal=active){
    const release=method==="up"
    if(!release){valid();signal.throwIfAborted();if(now()>=until)throw Error("driver-timeout")}
    const result=Promise.withResolvers()
    let timer,finished=false
    function settle(error){
      if(finished)return
      finished=true;clearTimeout(timer);signal.removeEventListener("abort",interrupt)
      if(error)result.reject(Error(error));else result.resolve()
    }
    function arm(ms){
      clearTimeout(timer);timer=setTimeout(()=>settle("driver-timeout"),Math.max(1,Math.ceil(ms)))
    }
    function interrupt(){
      if(release||method==="executor")arm(Math.min(releaseGraceMs,until-now()))
      else settle("interrupted")
    }
    arm(until-now())
    if(signal.aborted)interrupt();else signal.addEventListener("abort",interrupt,{once:true})
    channel.pending++
    function complete(ok){
      channel.pending--
      // A failed release cannot be disproved by reviewing the business result.
      if(!ok&&(release||method==="executor"))channel.unsafe=true
      drain();settle(!ok?"driver-error":now()>until?"driver-timeout":null)
    }
    try{Promise.resolve(send()).then(value=>complete(value!==false),()=>complete(false))}
    catch{complete(false)}
    return result.promise
  }
  // An executor owns both edges and the cancellation watchdog. Never send a
  // second, host-side release for a receiver-owned gesture.
  async function execute(timing){
    const local=new AbortController(),signal=AbortSignal.any([local.signal,active])
    const start=now(),latest=Math.min(expires,finishBy-hold)
    if(start>=latest)throw Error("hold-budget")
    let receipt
    const watch=setInterval(()=>{try{valid()}catch{local.abort()}},25)
    const cancel=()=>local.abort()
    try{
      delivery.phase="hold";delivery.press=delivery.release="unconfirmed"
      await command("executor",Math.min(finishBy,start+hold+800),async()=>{
        feedback?.commit()
        receipt=await adapter.execute({key,x,y,hold,startBy:latest,finishBy,signal})
        return receipt?.key===key&&(receipt.sent===false?receipt.released!==true&&receipt.pressedAtMs==null&&receipt.releasedAtMs==null:receipt.released===true)
      },signal)
      if(receipt.sent===false){
        delivery.press="not-sent";delivery.release="not-needed";throw Error("not-sent")
      }
      delivery.press=delivery.release="confirmed"
      valid();verifyDuration(timing,receipt.pressedAtMs,receipt.releasedAtMs,adapter.plan.toleranceMs,now()-start)
    }finally{clearInterval(watch);cancel()}
  }
  async function press(observer,timing){
    valid();active.throwIfAborted()
    if(now()>=expires)throw Error("stale")
    if(hold&&now()+hold>=finishBy)throw Error("hold-budget")
    delivery.phase="down";delivery.press="not-sent"
    const due=Promise.withResolvers()
    let timer,watch,ended=false,started
    function wake(reason){
      if(ended)return
      ended=true;clearTimeout(timer);clearInterval(watch);active.removeEventListener("abort",abort)
      due.resolve(reason)
    }
    const abort=()=>wake("interrupted")
    function check(){
      try{valid();active.throwIfAborted()}catch{abort()}
    }
    // Use a monotonic clock independent of the acknowledgement and of the
    // potentially expired trigger window. Arm before entering the driver.
    function tick(){
      const left=hold-Number(process.hrtime.bigint()-started)/1e6
      if(left>0)timer=setTimeout(tick,Math.ceil(left));else wake(null)
    }
    active.addEventListener("abort",abort,{once:true})
    if(hold>40)watch=setInterval(check,40)
    const dispatched=process.hrtime.bigint()
    const elapsed=()=>Number(process.hrtime.bigint()-dispatched)/1e6
    started=dispatched
    if(hold)timer=setTimeout(tick,hold)
    observer?.arm(()=>{
      // Only a receiver-side down event can rebase the scheduled release.
      // Do not extend the permission or try again if the event arrives late.
      if(ended||now()+hold>=finishBy)return
      started=process.hrtime.bigint();clearTimeout(timer);timer=setTimeout(tick,hold)
    })
    // Only an explicit no-dispatch response from the owner adapter proves
    // that nothing was submitted. An exception can occur after dispatch.
    let reply,refused=false
    feedback?.commit()
    try{delivery.pressAt=now();reply=page.mouse.down()}catch{reply=Promise.reject(Error("driver-error"))}
    delivery.press="unconfirmed";channel.pending++
    const acknowledgement=Promise.resolve(reply).then(value=>{
      if(value!==false)return elapsed()
      refused=true;wake("not-sent");return false
    },()=>false).finally(()=>{channel.pending--;drain()})
    if(hold)delivery.phase="hold";else wake(null)
    check()
    const interruption=await due.promise
    if(refused){delivery.press="not-sent";throw Error("not-sent")}
    // All exits after handoff converge here. No later response can send
    // a second up or restart an interrupted gesture.
    let normal=!interruption&&now()<finishBy
    try{valid();active.throwIfAborted()}catch{normal=false}
    delivery.phase="up";delivery.release="unconfirmed"
    const releasedAt=now()
    if(timing)timing.dispatchMs=Math.round(elapsed()*100)/100
    observer?.releasing()
    const release=command("up",Math.min(finishBy,releasedAt+800),()=>{delivery.releaseAt=now();return page.mouse.up()})
      .then(()=>{delivery.release="confirmed";return null},e=>e)
    // Observe the two replies in parallel, with no late mutation of the
    // returned record. Only the channel fence survives a missing reply.
    const limit=Promise.withResolvers()
    const cutoff=setTimeout(()=>limit.resolve(null),Math.max(1,Math.min(releaseGraceMs,Math.ceil(finishBy-releasedAt))))
    const stop=()=>limit.resolve(null)
    if(active.aborted)stop();else active.addEventListener("abort",stop,{once:true})
    const confirmed=await Promise.race([acknowledgement,limit.promise])
    clearTimeout(cutoff);active.removeEventListener("abort",stop)
    if(typeof confirmed==="number")delivery.press="confirmed"
    const failure=await release
    if(failure)throw failure
    if(confirmed===null)throw Error("driver-timeout")
    if(confirmed===false||!normal)throw Error("driver-error")
    if(!timing)return
    timing.replyMs=Math.round(confirmed*100)/100
    if(observer)await observer.verify(timing,finishBy,elapsed)
    // A late driver reply is ambiguous: it may be the input OR the reply
    // that was delayed. Neither driver success nor an ordinary click proves a hold.
    else if(confirmed>Math.min(80,hold/2)||timing.dispatchMs>hold+80)throw Error("hold-unverified")
  }
  try{
    await command("move",Math.min(expires,finishBy,now()+800),()=>{if(gesture==="move")feedback?.commit();return page.mouse.move(x,y)})
    valid()
    if(now()>=expires)throw Error("stale")
    if(gesture==="tap"){
      const timing=hold?delivery.timing={level:adapter?.plan.level??"dispatch",status:"unverified",requestedMs:hold}:null
      if(hold&&adapter?.plan.level==="executor")await execute(timing)
      else{
        const observer=hold&&adapter?observePress(adapter,{key,x,y,hold},active):null
        try{await press(observer,timing)}finally{observer?.close()}
      }
    }
    valid();return {key,applied:true,delivery:{...delivery,phase:"delivered"}}
  }catch(e){
    const reason=["driver-timeout","hold-budget","not-sent","hold-unverified","hold-mismatch"].includes(e?.message)?e.message:"input-uncertain"
    return {key,applied:false,reason,delivery}
  }finally{channel.closed=true;drain()}
}
