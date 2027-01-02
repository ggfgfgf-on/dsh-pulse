import {bindWindow} from "./window-driver.js"
import {observedSteps} from "./observed-steps.js"
export {observedSteps}
import {runController} from "./browser-controller.js"
import {driverBusy,deliverGesture} from "./browser-gesture.js"
import {actionWindow,sourcePages,lockReview,unlockReview,pendingReview,sendingInput,readBusy,canReview} from "./action-window.js"
import {bindFeedback} from "./app-feedback.js"
import {bindTiming} from "./hold-timing.js"
import {PixelCompiler} from "../bridge.js"
import {viewportPng} from "./viewport-png.js"
export {sharedPixels,publishPixels,pairedPublisher} from "./program-shared.js"
export {frameEncoder,adaptiveEncoder,imageGrid} from "./frame-encoder.js"
import {pageBudget,programNumber,timingWindow} from "./program-budget.js"
import {stat,pngInfo} from "./program-frames.js"
import {clipOf,runStream,reviewStreams,withLease,observationView,bindDelivery} from "./program-browser.js"
import {checkPrograms} from "./program.js"
import {yieldSuffix} from "./program-outcomes.js"
import {stageLedger} from "./program-recovery.js"
import {cadenceCoach} from "./program-cadence.js"

const sourceChecks=new WeakMap(),runningPages=new WeakSet(),regionReads=new WeakMap()
const timingSources=new WeakMap()

// Bind a caller-owned page to a fixed viewport region. A browser integration
// supplies its own approval and lifetime. Only screen pixels enter the machine.
export function pageSource(page,options){return bindSource(page,options,false)}

export async function windowSource({hwnd,pid,width,height,signal,check,approve,limit=0,leaseMs=180000,gestures=["move","tap"],label="Window"}){
  if(limit&&typeof approve!=="function")throw Error("Missing approval")
  const window=await bindWindow({hwnd,pid,width,height,signal,check,limit,leaseMs})
  try{
    return bindSource(window,{clip:{x:0,y:0,width,height},signal:AbortSignal.any([signal,window.signal]),
      check,approve,limit,leaseMs,gestures,label,lookahead:false},true)
  }catch(e){await window.close();throw e}
}

function bindSource(page,{clip,signal,gestures=[],limit=0,label="Browser",check,approve,feedback,holdTiming,subscribe,lookahead=true,pairedReview=false,choiceReview=false,streamReview=false,leaseMs,calibrationImages=8,allowStreamTiming=false,fastPng=false,sharedRead=false}={},native){
  const rect=clipOf(clip),viewport=page.viewportSize()
  const timing=bindTiming(holdTiming),journal=bindFeedback(feedback)
  if(!limit&&(timing||journal))throw Error("invalid-input-channel")
  if(typeof choiceReview!=="boolean"||choiceReview&&(!lookahead||subscribe||sharedRead||!limit))throw Error("choice-review-scope")
  const adaptive=fastPng==="auto"
  if(!adaptive&&typeof fastPng!=="boolean"||fastPng&&(!viewport||rect.x||rect.y||rect.width!==viewport.width||rect.height!==viewport.height||allowStreamTiming)||
     adaptive&&(limit!==0||gestures?.length||subscribe||sharedRead))throw Error("fast-png-scope")
  if(typeof sharedRead!=="boolean"||sharedRead&&(limit!==0||gestures?.length||subscribe||pairedReview||streamReview||allowStreamTiming||
    rect.width>1280||rect.height>900||rect.width*rect.height>1048576))throw Error("shared-read-scope")
  if(leaseMs!==undefined&&(!Number.isSafeInteger(leaseMs)||leaseMs<1||leaseMs>programNumber))throw Error("Invalid browser lease")
  if(!Number.isSafeInteger(calibrationImages)||calibrationImages<0||calibrationImages>programNumber)throw Error("Invalid image grant")
  const deadline=leaseMs===undefined?undefined:performance.now()+leaseMs
  if(typeof streamReview!=="boolean"||streamReview&&!subscribe||typeof pairedReview!=="boolean"||typeof lookahead!=="boolean"||!viewport||!Number.isSafeInteger(limit)||limit<0||limit>programNumber||!Array.isArray(gestures)||!gestures.every(g=>["tap","move"].includes(g))||
     subscribe!==undefined&&typeof subscribe!=="function"||!(signal instanceof AbortSignal)||typeof check!=="function"||limit>0&&typeof approve!=="function"||
     rect.x+rect.width>viewport.width||rect.y+rect.height>viewport.height)throw Error("Invalid browser binding")
  if(typeof allowStreamTiming!=="boolean"||allowStreamTiming&&(limit||gestures.length||subscribe||pairedReview||streamReview||
    rect.x||rect.y||rect.width!==viewport.width||rect.height!==viewport.height||!leaseMs))throw Error("stream-timing-scope")
  const stop=new AbortController(),life=AbortSignal.any([signal,stop.signal]);life.throwIfAborted()
  const timer=leaseMs===undefined?null:setTimeout(()=>detach(),leaseMs);timer?.unref?.()
  function detach(){
    clearTimeout(timer);stop.abort();signal.removeEventListener("abort",detach)
    if(native)return page.close()
    page.off("close",detach);page.off("crash",detach)
  }
  if(!native){page.on("close",detach);page.on("crash",detach)}
  signal.addEventListener("abort",detach,{once:true})
  // Runtime keys are monotonic within one attempt, including across pages.
  // Retain one high-water mark per attempt, never a growing per-frame log.
  let attempt,highest=0,reviewing=false,grant
  let consumed=0,busy=false,approved=0,rights=[]
  let appAck=false,required=false
  function valid(active){
    active.throwIfAborted();life.throwIfAborted();const v=page.viewportSize()
    if(deadline!==undefined&&performance.now()>=deadline||page.isClosed()||v?.width!==viewport.width||v?.height!==viewport.height||check()!==true){detach();throw Error("page-changed")}
  }
  const fast=fastPng?viewportPng(page,rect,valid,life):null
  // One measured trial per read-only grant. Use actual required reads only;
  // speculative timeouts and cropped images never train the decision.
  const costs=[],probe=[]
  let mode=adaptive?"standard":"fast",baseline=null,trialMs=null,reason=null
  const median=a=>a.slice().sort((a,b)=>a-b)[a.length>>1]
  function measured(elapsed,rapid){
    if(!adaptive||mode==="fallback"||mode==="fast")return
    if(!rapid){
      if(mode!=="standard")return
      costs.push(elapsed);if(costs.length>5)costs.shift()
      if(costs.length===5&&median(costs)>=40){
        baseline=median(costs);mode="trial";reason="repeated-slow-reads"
      }
      return
    }
    if(mode!=="trial")return
    probe.push(elapsed)
    if(probe.length===6){
      trialMs=median(probe.slice(1))
      mode=trialMs<baseline*.9?"fast":"fallback"
      reason=mode==="fast"?"faster":"no-gain"
    }
  }
  async function acquire(active,clip,budget,packet=false){
    valid(active)
    // Never enlarge a cropped request or substitute an earlier acquisition.
    if(fast?.available()&&clip===rect&&(mode==="fast"||mode==="trial"&&budget===undefined)){
      const start=performance.now(),data=await fast.read(active,{budget,packet});valid(active)
      if(data){if(budget===undefined)measured(performance.now()-start,true);return data}
      if(adaptive&&!fast.available()){mode="fallback";reason="unavailable"}
      if(budget!==undefined)return null
    }
    try{
      const start=performance.now(),data=native?await page.capture(active,clip):await page.screenshot({clip,type:"png",scale:"css",timeout:budget??3000})
      valid(active)
      if(clip===rect&&budget===undefined)measured(performance.now()-start,false)
      if(!packet)return data
      const shape=pngInfo(data)
      if(shape.width!==rect.width||shape.height!==rect.height)throw Error("viewport-size")
      valid(active);return Object.freeze({png:data.toString("base64")})
    }catch(e){
      // A speculative timeout is a miss, never a usable picture. A page
      // change, cancellation or failure of a required read still stops us.
      valid(active)
      if(budget!==undefined&&e?.name==="TimeoutError")return null
      throw e
    }
  }
  const buttons=Object.freeze([...new Set(gestures)])
  const source=Object.freeze({clip:rect,appSignal:journal?.value,appWaitMs:journal?.waitMs,requireFeedback:journal?.required,holdTiming:native?Object.freeze({level:"executor",toleranceMs:24}):timing?.plan,latest:lookahead&&!subscribe&&!sharedRead,expires:deadline,calibrationImages,signal:life,gestures:buttons,limit,label,close:detach,pairedReview,choiceReview,streamReview,lookahead:lookahead&&!subscribe&&!sharedRead,
    sharedRead,pngStats:()=>adaptive?{...fast.stats(),mode,baselineMs:baseline,trialMs,reason}:fast?.stats()??null,
    subscribe:subscribe?(push,active)=>{
      valid(active)
      return subscribe(frame=>{
        if(active.aborted)return false
        try{valid(active)}catch{detach();return false}
        return push(frame)
      },active,rect)
    }:undefined,
    async capture(active){return acquire(active,rect)},
    async capturePacket(active){return acquire(active,rect,undefined,true)},
    async captureAhead(active,ms){return acquire(active,rect,Math.max(1,Math.min(72,Math.floor(ms))))},
    async captureRegion(area,active,budget){
      const r=clipOf(area)
      if(r.x+r.width>rect.width||r.y+r.height>rect.height)throw Error("out-of-zone")
      return acquire(active,{x:rect.x+r.x,y:rect.y+r.y,width:r.width,height:r.height},budget===undefined?undefined:Math.max(1,Math.min(72,Math.floor(budget))))
    },
    async review(request,active){
      valid(active)
      if(readBusy(source)||busy||reviewing||pendingReview(source)||driverBusy(page)||grant&&!grant.aborted)return false
      reviewing=true;approved=0;rights=[]
      try{
        if(!Number.isSafeInteger(request.limit)||request.limit<0||request.limit>limit-consumed)return false
        const grants=structuredClone(request.stages.flatMap(s=>s.effects))
        if(request.limit&&await approve(structuredClone(request),active)!==true)return false
        appAck=!!(journal&&request.appAck?.value===journal.value)
        required=!!(appAck&&(journal.required||request.appAck.mode==="continue"||request.requireFeedback))
        valid(active);grant=active;attempt=undefined;highest=0;approved=request.limit;rights=grants;return true
      }finally{reviewing=false}
    },
    async input({key,x,y,gesture,hold,frameAt,expires,finishBy=Infinity,paired=false,choiceChecked=false,focus},active){
      valid(active)
      const held=Number.isInteger(hold)&&hold>=0&&hold<=1500
      if(paired&&(!pairedReview||!focus||gesture!=="tap"||hold!==0))throw Error("pair-scope")
      if(choiceChecked&&(!choiceReview||paired||focus||gesture!=="tap"||hold!==0))throw Error("choice-review-scope")
      const serial=typeof key==="string"&&/^([0-9a-f-]{36}):([1-9][0-9]{0,9})$/.exec(key)
      const duplicate=!serial||attempt!==undefined&&serial[1]!==attempt||Number(serial[2])<=highest
      if(!grant||grant.aborted||!held||approved<=0||!buttons.includes(gesture)||busy||readBusy(source)||pendingReview(source)||driverBusy(page)||duplicate||consumed>=limit||!Number.isFinite(expires)||performance.now()>=expires||
        !Number.isInteger(x)||!Number.isInteger(y)||x<rect.x||y<rect.y||x>=rect.x+rect.width||y>=rect.y+rect.height)throw Error("scope")
      if(!rights.some(({action,region:[l,t,r,b],hold:ms,paired:pairOK,choiceReview:choiceOK,focus:expected})=>action===gesture&&hold===ms&&
          (expected??null)===(focus??null)&&(!paired||pairOK)&&(!choiceChecked||choiceOK)&&
          x-rect.x>=Math.floor(l*rect.width/1000)&&x-rect.x<Math.ceil(r*rect.width/1000)&&
          y-rect.y>=Math.floor(t*rect.height/1000)&&y-rect.y<Math.ceil(b*rect.height/1000)))throw Error("out-of-zone")
      busy=true;approved--;consumed++
      attempt=serial[1];highest=Number(serial[2])
      const live=AbortSignal.any([active,life,grant])
      const watch=appAck?journal.arm(key,gesture,live):null
      try{
        if(required&&!watch?.available)return {key,applied:false,reason:"feedback-unavailable",
          delivery:{phase:"review",press:"not-sent",release:"not-needed"}}
        if(native)return await page.deliver({key,x,y,gesture,hold,frameAt,expires,finishBy:Math.min(finishBy,deadline)},live)
        const result=await deliverGesture(page,()=>valid(live),live,{key,x,y,gesture,hold,expires,
          finishBy:Math.min(finishBy,deadline??Infinity),feedback:watch,adapter:timing})
        if(watch&&result.applied){
          result.feedback=await watch.check(Math.min(finishBy,deadline??Infinity),required)
          valid(live)
          if(required&&!result.feedback)result.feedback={missing:true}
        }
        return result
      }finally{watch?.close();busy=false}
    }
  })
  if(allowStreamTiming)timingSources.set(source,valid)
  sourcePages.set(source,page);sourceChecks.set(source,valid);regionReads.set(source,acquire);return source
}

// Bind once to a caller-owned, observation-only source. No path, device,
// stored frame or execution callback is accepted from a model.
export function bindFrameFeed(source,deliver,signal,{feedArea}={}){
  const {clip}=source
  if(!clip||source.limit!==0||source.gestures?.length||
    !(source.signal instanceof AbortSignal)||!(signal instanceof AbortSignal)||
    typeof source.capturePacket!=="function"||typeof deliver!=="function")throw Error("feed-scope")
  const life=AbortSignal.any([signal,source.signal]),size=clipOf(clip)
  const area=feedArea===undefined?undefined:Object.freeze({...feedArea})
  const sameRect=(a,b)=>!!a&&a.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height
  const matches=a=>area?sameRect(a,area)&&a.fullWidth===area.fullWidth&&a.fullHeight===area.fullHeight:a===undefined
  const width=area?.fullWidth??size.width,height=area?.fullHeight??size.height
  if(area){
    if(!sameRect(size,area)||![area.fullWidth,area.fullHeight].every(Number.isSafeInteger)||
       width>1280||height>900||size.x+size.width>width||size.y+size.height>height||
       Object.keys(area).some(k=>!["x","y","width","height","fullWidth","fullHeight"].includes(k)))throw Error("feed-area")
    const view=sourcePages.get(source)?.viewportSize()
    if(view&&(view.width!==width||view.height!==height))throw Error("feed-area")
  }else if(size.x||size.y)throw Error("feed-area")
  function within(s){
    return s?.width===width&&s.height===height&&(!area||s.coordinates==="original-image")&&
      Number.isSafeInteger(s.x)&&Number.isSafeInteger(s.y)&&s.x>=size.x&&s.y>=size.y&&
      s.x<size.x+size.width&&s.y<size.y+size.height&&["tap","move"].includes(s.gesture)
  }
  let busy=false,attempt,lastTurn=-1,used,ended=false,expected
  function scope(){
    life.throwIfAborted()
    if(!sameRect(source.clip,size)||
       source.limit!==0||source.gestures?.length)throw Error("feed-scope")
  }
  return async function next(request,applied){
    scope()
    if(busy||ended||request.phase!=="stream"||typeof request.token!=="string"||!request.token||
       typeof request.attempt!=="string"||!request.attempt||!Number.isFinite(request.replyWithinMs)||request.replyWithinMs<=0||
       !Number.isSafeInteger(request.turn)||request.turn<0||!matches(request.feedArea)||request.freshRequired&&!attempt||
       request.token===used||attempt&&attempt!==request.attempt||
       request.turn!==(request.freshRequired?lastTurn:lastTurn+1))throw Error("feed-order")
    // Persist only the exact next request, never an old picture or input.
    if(expected&&(request.turn!==expected.turn||request.token!==expected.token||
        request.next!==expected.next||!!request.freshRequired!==expected.refresh))throw Error("feed-order")
    if(!expected&&request.next!=="feed")throw Error("feed-order")
    const needsAck=request.next==="review-suggestion"
    if((!needsAck&&request.next!=="feed")||needsAck!==!!applied||
       needsAck&&(applied.applied!==true||applied.turn!==request.turn||applied.attempt!==request.attempt||
         !within(request.suggestion)||request.suggestion.x!==expected.x||request.suggestion.y!==expected.y||
         request.suggestion.gesture!==expected.gesture))throw Error("feed-receipt")
    const {turn,token,replyWithinMs}=request;attempt=request.attempt;used=token;lastTurn=turn;busy=true
    try{
      const at=performance.now(),due=Math.min(at+replyWithinMs,expected?.due??Infinity)
      if(at>=due)throw Error("feed-expired")
      const packet=await source.capturePacket(life)
      scope()
      if(typeof packet?.png!=="string"||packet.png.length<60||packet.png.length>5592408)throw Error("feed-geometry")
      const header=Buffer.from(packet.png.slice(0,32),"base64")
      if(header.length!==24||header.readUInt32BE(16)!==size.width||header.readUInt32BE(20)!==size.height)
        throw Error("feed-geometry")
      const captureMs=performance.now()-at
      if(performance.now()>=due)throw Error("feed-expired")
      const timing={captureMs,encodeMs:0}
      if(needsAck&&Number.isFinite(applied.dispatchMs)&&applied.dispatchMs>=0)timing.dispatchMs=applied.dispatchMs
      const reply=await deliver({action:"feed",attempt,turn,token,png:packet.png,timing,
        ...(area?{feedArea:area}:{}),...(needsAck?{applied:true}:{})})
      scope()
      if(!reply||reply.attempt!==attempt)throw Error("feed-binding")
      ended=reply.phase!=="stream"
      if(!ended){
        const refresh=!!reply.freshRequired,review=reply.next==="review-suggestion"
        if(!matches(reply.feedArea)||review&&!within(reply.suggestion)||
           !reply.token||reply.token===token||!Number.isFinite(reply.replyWithinMs)||reply.replyWithinMs<=0||
           reply.turn!==(refresh?turn:turn+1)||refresh&&(review||needsAck||request.freshRequired)||
           review!==!!reply.suggestion||!review&&reply.next!=="feed")throw Error("feed-order")
        expected={token:reply.token,turn:reply.turn,next:reply.next,refresh,
          ...(review?{x:reply.suggestion.x,y:reply.suggestion.y,gesture:reply.suggestion.gesture}:{}),
          due:Math.min(refresh?due:Infinity,performance.now()+reply.replyWithinMs)}
      }
      return reply
    }catch(error){ended=true;throw error}finally{busy=false}
  }
}

// Telemetry only. A lossy preview never enters a program, input check or receipt.
function previewSize(data,width,height){
  if(!Buffer.isBuffer(data)||data.length<16||data.length>4194304||data.readUInt16BE(0)!==0xffd8)return false
  for(let i=2;i+9<data.length&&i<65536;){
    if(data[i++]!==255)return false
    const marker=data[i++],n=data.readUInt16BE(i)
    if(n<2||i+n>data.length||marker===0xda||marker===0xd9)return false
    if(marker===0xc0||marker===0xc1||marker===0xc2)return n>=8&&data.readUInt16BE(i+3)===height&&data.readUInt16BE(i+5)===width
    i+=n
  }
  return false
}

export async function pageStreamTiming(source,{durationMs=1500,signal}={}){
  const valid=timingSources.get(source),page=sourcePages.get(source)
  if(!valid||typeof page?.screencast?.start!=="function"||!(signal instanceof AbortSignal)||
     !Number.isInteger(durationMs)||durationMs<100||durationMs>5000||runningPages.has(page))throw Error("stream-timing-scope")
  const live=AbortSignal.any([signal,source.signal]),{width,height}=source.clip
  valid(live);const begin=performance.now(),end=begin+durationMs
  if(end>source.expires)throw Error("stream-timing-lease")
  const done=Promise.withResolvers(),stop=()=>done.resolve(),ages=timingWindow(),gaps=timingWindow()
  let session,closed=false,problem,last=-1,prior,received=0,rejected=0,changes=0,bytes=0,arrival
  function onFrame(frame){
    if(closed||live.aborted||problem)return
    try{
      valid(live);const now=performance.now()
      if(now>=end){stop();return}
      if(frame.viewportWidth!==width||frame.viewportHeight!==height||!previewSize(frame.data,width,height))throw Error("stream-timing-geometry")
      received++
      const at=frame.timestamp-performance.timeOrigin,age=now-at
      if(!Number.isFinite(frame.timestamp)||!Number.isFinite(at)||at<begin||at<=last||age<0||age>80){rejected++;return}
      if(arrival!==undefined)gaps.push(now-arrival)
      last=at;arrival=now;ages.push(age);bytes+=frame.data.length
      if(!prior||!prior.equals(frame.data)){changes++;prior=Buffer.from(frame.data)}
    }catch(e){problem=e;stop()}
  }
  runningPages.add(page);timingSources.delete(source)
  live.addEventListener("abort",stop,{once:true});const timer=setTimeout(stop,durationMs)
  try{
    session=await page.screencast.start({size:{width,height},quality:92,fps:30,onFrame})
    await done.promise;valid(live);if(problem)throw problem
    return {kind:"timing-only",width,height,durationMs,received,rejected,accepted:ages.length,bytes,
      byteChanges:changes,ageMs:stat(ages),callbackGapMs:stat(gaps)}
  }finally{
    closed=true;prior=undefined;clearTimeout(timer);live.removeEventListener("abort",stop)
    try{await session?.dispose()}finally{runningPages.delete(page)}
  }
}

export function browserRunner(){
  const owners=new WeakMap();let ownerNumber=0
  const compiler=new PixelCompiler(),coach=cadenceCoach(),reviews=new Map()
  let active,closing=false,settled,preparing,gate
  let singleRuns=new WeakMap()
  function remember(result,ports){
    if(result.pending){
      const id=result.reviewId=crypto.randomUUID()
      const retained=result.pendingSlots?.length?result.pendingSlots.map(i=>ports[i]):ports
      reviews.set(id,retained)
      for(const port of retained)lockReview(port,id)
    }
    return result
  }
  function checkOwners(ports){
    if(!reviews.size)return
    const bound=p=>sourcePages.has(p)
    if(!ports.every(bound)||[...reviews.values()].some(row=>!row.every(bound)))throw Error("Busy: original review required")
  }
  function begin(signal){
    if(active||closing||reviews.size>=32||!(signal instanceof AbortSignal))throw Error("Busy or missing signal")
    signal.throwIfAborted()
    settled=Promise.withResolvers()
    const cancel=active=new AbortController()
    const life=AbortSignal.any([signal,cancel.signal])
    gate=actionWindow(life)
    return {cancel,life}
  }
  return {
    async prepare(signal){
      if(closing||!(signal instanceof AbortSignal))throw Error("Closed or missing signal")
      signal.throwIfAborted()
      if(!preparing)preparing=compiler.prepare(signal).finally(()=>{preparing=null})
      const value=await preparing;signal.throwIfAborted();return value
    },
    clearHistory(){coach.clear();singleRuns=new WeakMap()},
    async runJS({source,signal,step,steps,...options}){
      if(steps!==undefined){
        if(step!==undefined||!Array.isArray(steps)||options.limit!==steps.length||options.appAck==="finish")
          throw Error("Use steps with one approved input per step and a fresh receipt")
        step=observedSteps(steps)
      }
      const page=sourcePages.get(source)
      checkOwners([source])
      if(pendingReview(source))throw Error("Busy: original review required")
      if(!page||readBusy(source)||runningPages.has(page)||driverBusy(page))throw Error("Missing pageSource or page already in use")
      const {cancel,life}=begin(signal)
      runningPages.add(page)
      try{
        const began=performance.now()
        const result=await runController(source,sourceChecks.get(source),life,step,options,gate)
        if(steps!==undefined){
          const state=step.status()
          result.sequence={total:state.total,confirmed:Math.min(state.confirmed,result.seen),stalled:state.stalled}
          if(state.stalled&&result.reason==="step-error")result.reason="sequence-stalled"
        }
        // Only compare completed single-input calls on this page and runner.
        // Expose the gap to the caller without touching action or approval policy.
        if(result.observedComplete&&result.applied===1&&options.limit===1){
          const last=singleRuns.get(page),count=(last?.count??0)+1
          if(last)result.scheduling={singleRuns:count,betweenRunsMs:Math.round(began-last.end),next:"runJS.steps"}
          singleRuns.set(page,{count,end:performance.now()})
        }else singleRuns.delete(page)
        return remember(result,[source])
      }finally{cancel.abort();runningPages.delete(page);active=null;settled.resolve()}
    },
    async run({sources,stages,signal,progress,tune=false,zoneCapture=false,framing,delivery,requireHoldTiming=false}){
      if(typeof requireHoldTiming!=="boolean"||typeof zoneCapture!=="boolean"||framing!==undefined&&(framing!=="auto"||zoneCapture))throw Error("Invalid capture scope")
      if(reviews.size&&(!sources||!stages))throw Error("Busy: original review required")
      const {cancel,life}=begin(signal),held=[]
      try{
        const parts=structuredClone(stages),ports=Array.from(sources)
        if(parts.some(p=>Object.keys(p).some(k=>!["slot","program","carry"].includes(k))))throw Error("Unknown stage fields")
        const checked=checkPrograms(parts);if(!checked.ok)return checked
        if(!ports.length||ports.length>6||new Set(ports).size!==ports.length)throw Error("Invalid source group")
        checkOwners(ports)
        const pages=new Set(ports.map(p=>sourcePages.get(p)??p))
        if([...pages].some(p=>runningPages.has(p)||driverBusy(p))||ports.some(readBusy)||ports.some(sendingInput)||ports.some(pendingReview))throw Error("Page already in use")
        for(const p of pages){runningPages.add(p);held.push(p)}
        const groupSignal=AbortSignal.any([life,...ports.map(p=>p.signal)])
        pageBudget(parts,ports)
        const original=parts.length===1?parts[0].program:null
        const port=original&&ports[parts[0].slot]
        const owner=port&&(sourcePages.get(port)??port)
        if(owner&&!owners.has(owner))owners.set(owner,++ownerNumber)
        const binding=port?[owners.get(owner),port.label,port.clip,!!port.subscribe,!!port.sharedRead,!!port.lookahead,framing??zoneCapture,delivery??"default"]:null
        const cadence=binding?coach.suggest(original,binding):null
        if(tune===true&&cadence?.eligible){
          parts[0].program={...original,tick:cadence.suggestedTick}
          const tuned=checkPrograms(parts);if(!tuned.ok)return tuned
        }
        const plan=reviewStreams(parts,ports)
        if(requireHoldTiming&&plan.some(row=>row.holdTiming&&
            (!sourcePages.has(ports[row.slot])||row.holdTiming.level==="dispatch")))throw Error("hold-timing-required")
        if(framing&&port&&!sourcePages.has(port))throw Error("自动取景需要绑定的 pageSource。")
        const view=zoneCapture||framing?observationView(parts,ports,checked.checks,checkPrograms,plan,regionReads.get(port),zoneCapture):null
        if(delivery&&!sourcePages.has(port))throw Error("连续取图需要原始页面绑定。")
        bindDelivery(delivery,view?.parts??parts,view?.ports??ports,plan)
        for(const row of plan){groupSignal.throwIfAborted();if(await withLease(groupSignal,()=>ports[row.slot].review(structuredClone(row),groupSignal))!==true)return {reason:"declined",attempted:0,dispatched:false}}
        groupSignal.throwIfAborted();pageBudget(parts,ports)
        const result=await runStream({parts:view?.parts??parts,ports:view?.ports??ports,delivery,compiler,signal:groupSignal,verify:async s=>s.throwIfAborted(),valid:()=>active===cancel,progress,gate})
        if(view?.area)result.transport.captureArea=view.area
        if(framing)result.transport.framing=view.choice
        if(binding&&(result.pending||!result.programComplete)){
          coach.issue(original,binding,result)
          result.cadence={...coach.suggest(original,binding),applied:tune===true&&cadence?.eligible===true}
        }
        if(binding&&!result.pending&&result.observedComplete){
          if(parts[0].program===original)coach.note(original,binding,result.report)
          result.cadence={...cadence,applied:parts[0].program!==original}
        }
        // Only a real, single-stage read-only yield may produce a standalone
        // remainder. Its next invocation still needs a new source and review.
        if(original&&!original.limit&&result.reason==="yield"&&!result.pending&&result.report?.point){
          const ledger=stageLedger(parts,result.report)
          if(ledger){
            const cut=yieldSuffix(original,result.report,ledger,checkPrograms)
            if(cut.ok){
              const program={...cut.program,init:{...cut.program.init,...result.report.point.memory}}
              // A populated checkpoint may exceed the original program size.
              // Keep the actual yield result even when no new draft can fit.
              if(Buffer.byteLength(JSON.stringify(program))<=24000){
                const test=checkPrograms([{program}])
                if(test.ok)result.remainder={...cut,program,needsNewFrame:true,readOnly:true}
              }
            }
          }
        }
        return remember(result,ports)
      }finally{cancel.abort();for(const page of held)runningPages.delete(page);active=null;settled.resolve()}
    },
    reviewed(id){
      const ports=reviews.get(id)
      if(!ports||!ports.every(canReview))return false
      for(const port of ports)unlockReview(port,id)
      reviews.delete(id);return true
    },
    status(){
      const state=active?gate.status():{phase:closing?"closed":reviews.size?"review-required":"idle",pauseRequested:false}
      return reviews.size?{...state,reviewIds:[...reviews.keys()]}:state
    },
    pause(){return !!active&&gate.pause()},
    resume(){return !!active&&gate.resume()},
    stop(){active?.abort()},
    async close(){closing=true;active?.abort();coach.clear();await Promise.allSettled([settled?.promise,preparing]);await compiler.close()}
  }
}
