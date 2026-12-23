import {z} from "zod"
import {setTimeout as delay} from "node:timers/promises"
import {jsonText,withStreamWorker} from "./isolate.js"

const bounds={durationMs:z.number().int().min(100).max(3000),limit:z.number().int().min(1).max(4),initial:z.json().optional()}
const time=z.number().finite().min(0).max(3000)
const sample=z.strictObject({atMs:time,readyMs:time.optional(),observation:z.json()})
export const reviewReplay=z.strictObject({...bounds,frames:z.array(sample).min(1).max(64)}).refine(({frames})=>
  frames.every(({atMs,readyMs=atMs},i)=>readyMs>=atMs && (!i || atMs>frames[i-1].atMs &&
    readyMs>=(frames[i-1].readyMs??frames[i-1].atMs))),"Expected ordered replay frames")
export const reviewSpec=z.union([reviewReplay,z.strictObject({...bounds,source:z.string().uuid(),
  channels:z.array(z.enum(["audio","vision","text","structure"])).min(1).max(4).optional()})])
const decision=z.discriminatedUnion("status",[
  z.strictObject({status:z.literal("again"),afterMs:z.union([z.literal(20),z.literal(50),z.literal(100)]),memory:z.json()}),
  z.strictObject({status:z.literal("done"),value:z.json()}),
  z.strictObject({status:z.literal("handoff"),reason:z.enum(["unknown","conflict","identity","unavailable","stale"])})
])
export function checkDecision(raw){
  const result=decision.safeParse(raw)
  if(!result.success)throw Error("Review must return {status:again,afterMs:20|50|100,memory}, {status:done,value} or {status:handoff,reason}")
  const v=result.data
  if(v.status!=="handoff")jsonText(v.status==="again"?v.memory:v.value,4096)
  return v
}

// A push-only feed keeps running. Check every envelope, even if the skill did
// not request its contents. Never queue an old payload for a later check.
function subscribe(feed,spec,started,fail){
  let waiting,prev,timer,closed=false,seen=0
  const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>fail("silence"),feed.maxGapMs)}
  function accept(event){
    if(closed)return
    if(event?.failure)return fail("unavailable")
    const now=performance.now()
    if(!Number.isSafeInteger(event?.seq)||event.seq<1||!Number.isFinite(event.at)||event.at<started||event.at>now||
       (prev && (event.seq!==prev.seq+1 || event.at<=prev.at)))return fail("order")
    if(prev && event.at-prev.at>=feed.maxGapMs)return fail("gap")
    const expiresAt=Math.min(event.at+feed.maxAgeMs,event.expiresAt??Infinity)
    if(!Number.isFinite(expiresAt)||now>=expiresAt)return fail("stale")
    prev={seq:event.seq,at:event.at};seen++;arm()
    if(!waiting)return fail("superseded")
    if(event.at<waiting.due)return
    const {resolve}=waiting;waiting=null
    resolve({at:event.at,ready:now,expiresAt,observation:event.observation})
  }
  let dispose
  return {
    read(due){
      const next=Promise.withResolvers();waiting={due,resolve:next.resolve}
      if(!dispose){
        arm();dispose=feed.subscribe(accept,spec.channels)
        if(typeof dispose!=="function")throw Error("Missing unsubscribe function")
      }
      return next.promise
    },
    count:()=>seen,
    stop(){closed=true;clearTimeout(timer);waiting=null;if(typeof dispose==="function")dispose()}
  }
}

async function reviewFrames(feed,spec,step,signal,guard,scope){
  const mode=spec.frames?"replay":feed.readOnce?"pull":"stream"
  const live=mode!=="replay",started=performance.now()
  const deadline=live?Math.min(started+spec.durationMs,feed.expires):spec.durationMs
  const ending=new AbortController(),stop=AbortSignal.any([signal,ending.signal])
  const fail=reason=>ending.abort(reason)
  const timer=live?setTimeout(()=>fail("deadline"),Math.max(0,deadline-started)):null
  const stream=mode==="stream"?subscribe(feed,spec,started,fail):null
  const origin=live?started:0,trace=[]
  let due=origin,memory=spec.initial??null,previous=origin,index=0,reads=0
  const cancelled=Promise.withResolvers()
  const interrupt=()=>cancelled.resolve(null)
  stop.addEventListener("abort",interrupt,{once:true})
  const wait=async work=>{
    const result=await Promise.race([work,cancelled.promise]);stop.throwIfAborted();return result
  }
  function finish(reason,value=null,frame){
    const seen=stream?.count()??reads
    return ()=>{
      // The worker lifetime ends before publication. The outer grant and
      // revision are checked again by the commit callback.
      guard()
      const now=live?performance.now():previous
      if(live && now>=deadline)reason="deadline"
      else if(frame && live && now>=frame.expiresAt)reason="stale"
      return {source:feed.source,label:feed.label,mode,verified:false,
        status:reason==="skill"?"done":"handoff",reason,checks:trace.length,seen,trace,
        elapsedMs:Math.max(0,Math.round(now-origin)),value:reason==="skill"?value:null}
    }
  }
  async function read(){
    if(!live){
      while(index<spec.frames.length && spec.frames[index].atMs<due)index++
      const row=spec.frames[index++]
      if(!row)return null
      reads++;return {at:row.atMs,ready:row.readyMs??row.atMs,observation:row.observation}
    }
    if(stream)return wait(stream.read(due))
    while(performance.now()<due)await delay(Math.max(1,Math.ceil(due-performance.now())),null,{signal:stop})
    await wait(scope(stop));guard();stop.throwIfAborted()
    const at=performance.now()
    if(at>=deadline)return null
    if(reads && at-previous>=feed.maxGapMs){fail("gap");stop.throwIfAborted()}
    // Only a trusted producer can provide readOnce. The guest cannot send it
    // arguments, paths or new channels, and the lease covers the actual read.
    reads++
    let observation
    try{observation=await wait(feed.readOnce(stop))}
    catch{stop.throwIfAborted();fail("unavailable");stop.throwIfAborted()}
    const expiresAt=Math.min(at+feed.maxAgeMs,feed.readOnce.validUntil?.()??Infinity)
    if(!Number.isFinite(expiresAt)){fail("stale");stop.throwIfAborted()}
    return {at,ready:performance.now(),observation,expiresAt}
  }
  try{
    for(let n=1;n<=spec.limit;n++){
      guard();stop.throwIfAborted()
      if(due>=deadline || (live && performance.now()>=deadline))return finish("deadline")
      if(mode!=="pull")await wait(scope(stop))
      guard();stop.throwIfAborted()
      const frame=await read()
      if(!frame)return finish(live?"deadline":"exhausted")
      if(frame.ready>=deadline)return finish("deadline")
      if(live && performance.now()>=frame.expiresAt)return finish("stale")
      if(frame.observation===undefined)return finish("unavailable")
      const meta={seq:n,elapsedMs:Math.round(frame.ready-origin),deltaMs:n===1?null:Math.round(frame.ready-previous),
        remainingMs:Math.floor(deadline-frame.ready),checksLeft:spec.limit-n}
      previous=frame.ready
      trace.push({atMs:Math.round(frame.at-origin),readyMs:meta.elapsedMs})
      const result=await wait(step({observation:frame.observation,memory,meta},stop))
      guard();stop.throwIfAborted()
      if(live && performance.now()>=deadline)return finish("deadline")
      if(live && performance.now()>=frame.expiresAt)return finish("stale")
      if(result.error!==undefined)return finish("invalid-update")
      let request
      try{request=checkDecision(result.value)}catch{return finish("invalid-update")}
      if(request.status==="done")return finish("skill",request.value,frame)
      if(request.status==="handoff")return finish(request.reason)
      if(n===spec.limit)return finish("limit")
      trace.at(-1).afterMs=request.afterMs
      if(mode==="pull" && request.afterMs>=feed.maxGapMs)return finish("gap")
      due=frame.ready+request.afterMs;memory=request.memory
    }
  }catch(e){
    signal.throwIfAborted()
    if(ending.signal.aborted)return finish(ending.signal.reason)
    throw e
  }finally{
    clearTimeout(timer);memory=null;stop.removeEventListener("abort",interrupt)
    ending.abort();stream?.stop()
  }
}

export function review(session,spec,sources,signal,guard,commit,wrap){
  const scope=session.checkScope??(async()=>{})
  return session.feeds.use(session.owner,session.workspace,spec,signal,async(feed,stop)=>{
    const present=await withStreamWorker(sources,stop,(step,inner)=>
      reviewFrames(feed,spec,wrap?wrap(step,feed):step,inner,guard,scope))
    await scope(stop);stop.throwIfAborted()
    return commit(()=>{stop.throwIfAborted();guard();return present()})
  })
}
