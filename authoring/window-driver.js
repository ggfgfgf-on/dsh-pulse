import {launch} from "../bridge.js"
import {pngInfo} from "./program-frames.js"
import {verifyDuration} from "./hold-timing.js"

const bound=new Set()
const refused=()=>Error("Window session closed, stale or no longer owns its client area")

// Keep the native helper private. The public source uses the same one-shot
// approvals, counters, pending locks and frame checks as a page.
export async function bindWindow({hwnd,pid,width,height,limit,leaseMs,check,signal}){
  if(process.platform!=="win32"||process.arch!=="x64"||!(signal instanceof AbortSignal)||
    typeof check!=="function"||![pid,hwnd,width,height,limit,leaseMs].every(Number.isSafeInteger)||
    pid<=0||pid>2147483647||hwnd<=0||width<20||width>1280||height<20||height>900||width*height>1048576||
    limit<0||limit>1000000||leaseMs<1||leaseMs>1800000)throw Error("Invalid window binding")
  signal.throwIfAborted()
  if(check()!==true||bound.has(hwnd))throw Error("Window unavailable or already in use")
  bound.add(hwnd)
  const owner=new AbortController(),size=Object.freeze({width,height})
  let worker,pending,closing,serial=0,stamp=0
  function receive(reply){
    if(reply.kind==="ready")return
    if(!pending||reply.id!==pending.id||reply.kind==="stopped"){
      pending?.reject(Error("Window session rejected: "+(reply.phase??"protocol")))
      pending=null;void close();return
    }
    const current=pending;pending=null;current.resolve(reply)
  }
  function close(){
    if(closing)return closing
    const closingTask=Promise.withResolvers();closing=closingTask.promise
    signal.removeEventListener("abort",close);owner.abort()
    pending?.reject(refused());pending=null
    worker.send({op:"close"})
    // The receiver owns both edges. Let it release even if the caller aborts.
    const timer=setTimeout(worker.close,4000);timer.unref?.()
    worker.finished.finally(()=>{clearTimeout(timer);bound.delete(hwnd);closingTask.resolve()})
    return closing
  }
  async function ask(data,active){
    if(closing||pending||signal.aborted||active.aborted||check()!==true)throw refused()
    const id=++serial,call=Promise.withResolvers();pending={id,...call}
    const timer=setTimeout(close,3500);timer.unref?.()
    active.addEventListener("abort",close,{once:true})
    try{
      worker.send({...data,id})
      const reply=await call.promise
      if(closing||active.aborted||signal.aborted||check()!==true)throw refused()
      return reply
    }finally{clearTimeout(timer);active.removeEventListener("abort",close)}
  }
  try{
    worker=await launch("--window-session",receive)
    worker.finished.then(close)
    signal.addEventListener("abort",close,{once:true});signal.throwIfAborted()
    const res=await ask({op:"bind",hwnd,pid,width,height,limit,leaseMs},signal)
    if(res.kind!=="bound")throw refused()
  }catch(e){if(worker)await close();else bound.delete(hwnd);throw e}
  return {
    signal:owner.signal,close,isClosed:()=>!!closing,viewportSize:()=>size,
    async capture(active,clip){
      if(clip.x||clip.y||clip.width!==width||clip.height!==height)throw Error("Window requires a full client frame")
      const r=await ask({op:"snap"},active)
      if(r.kind!=="frame"||typeof r.png!=="string"||r.png.length>5592408)throw refused()
      const data=Buffer.from(r.png,"base64"),image=pngInfo(data)
      if(image.width!==width||image.height!==height)throw refused()
      stamp=r.id;return data
    },
    async deliver({key,x,y,gesture,hold,frameAt,expires,finishBy},active){
      const frame=stamp;stamp=0
      const maxAge=Math.floor(expires-frameAt),stopBy=Math.floor(finishBy-frameAt)
      if(!frame||!Number.isInteger(maxAge)||maxAge<1||maxAge>250||!Number.isSafeInteger(stopBy)||
         stopBy<1||performance.now()>=expires)throw refused()
      const r=await ask({op:gesture,x,y,hold,frame,maxAge,stopBy},active)
      if(r.kind==="expired")return {key,applied:false,reason:"not-sent",delivery:{phase:"expired",press:"not-sent",release:"not-needed"}}
      if(gesture==="move"&&r.kind==="moved")return {key,applied:true,delivery:{phase:"moved",release:"not-needed"}}
      if(gesture!=="tap"||r.kind!=="released"||!Number.isFinite(r.down)||!Number.isFinite(r.up)||r.up<r.down)throw refused()
      const delivery={phase:"delivered",press:"confirmed",release:"confirmed",pressAgeMs:r.down,releaseAgeMs:r.up}
      if(r.cancelled)return {key,applied:false,reason:"interrupted",delivery}
      if(hold){
        const timing=delivery.timing={level:"executor",requestedMs:hold,status:"unverified"}
        try{verifyDuration(timing,r.down,r.up,24,performance.now()-frameAt)}
        catch(e){return {key,applied:false,reason:e.message,delivery}}
      }
      return {key,applied:true,delivery}
    }
  }
}
