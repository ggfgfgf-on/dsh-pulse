import {randomUUID} from "node:crypto"
import {timingWindow,slowFrames,frameCosts,programBudget} from "./program-budget.js"
import {resultContract,resultEvidence} from "./program-recovery.js"
import {PixelCompiler} from "../bridge.js"

// Images originate in the caller’s already available transport. Never accept
// a host file path, a URL, a display handle or an input capability here.
function pngEnvelope(raw){
  if(typeof raw!=="string"||raw.length<60||raw.length>5592408||raw.length%4||!raw.startsWith("iVBORw0KGgo"))
    throw Error("需要一张不超过 4 MiB 的 PNG（base64）。")
  const length=raw.length/4*3-(raw.endsWith("==")?2:raw.endsWith("=")?1:0)
  if(length>4194304)throw Error("PNG 超过大小上限。")
  return length
}
function picture(raw){
  pngEnvelope(raw)
  const data=Buffer.from(raw,"base64")
  // Native decoding accepts whitespace and URL-safe symbols. Require a
  // canonical round trip before this frame can enter the equality cache.
  if(data.length>4194304||data.toString("base64")!==raw)throw Error("PNG 需要标准 base64 编码。")
  return {png:data,...pngInfo(data)}
}
export function pngInfo(data){
  if(data.length<45||data.length>4194304||data.subarray(0,16).toString("hex")!=="89504e470d0a1a0a0000000d49484452")throw Error("PNG 头无效。")
  const width=data.readUInt32BE(16),height=data.readUInt32BE(20)
  if(width<20||height<20||width>2560||height>1600||data[24]!==8||![2,6].includes(data[25])||data[26]||data[27]||data[28])throw Error("需要 8 位 RGB 或 RGBA 非交错截图，最大 2560 × 1600。")
  let offset=33,sawData=false,count=0
  while(offset+12<=data.length&&++count<=2048){
    const size=data.readUInt32BE(offset),kind=data.toString("latin1",offset+4,offset+8);offset+=12+size
    if(kind==="IEND"&&size===0&&sawData&&offset===data.length)return {width,height}
    if(kind==="IDAT")sawData=true
    else if(!["pHYs","sRGB","gAMA","cHRM","sBIT"].includes(kind)||size>64)break
  }
  throw Error("截图包含不支持的区块或不完整，请使用普通 PNG 截图。")
}

export function stat(values){
  if(!values.length)return null
  const recent=Array.isArray(values)?values:values.values
  const a=recent.toSorted((x,y)=>x-y),q=p=>Math.round(a[Math.ceil(p*a.length)-1]*100)/100
  return {n:values.length,...(values.length>a.length?{recent:a.length}:{}),p50:q(.5),p95:q(.95),p99:q(.99),
    max:values.peak==null?q(1):Math.round(values.peak*100)/100}
}

const areaFields=["x","y","width","height","fullWidth","fullHeight"]
const sameArea=(a,b)=>a===undefined&&b===undefined||!!a&&!!b&&areaFields.every(k=>a[k]===b[k])

// Preserve the native integer rectangle exactly: floor left/top, ceil
// right/bottom. A different pixel grid would change the anchor or action.
export function fitFrameArea(program,size,actions){
  if(program.capture||program.compare||program.code[0][0]==="pursue"||
     Object.values(program.watch).some(([kind])=>!["color","pixel","change","motion","diff"].includes(kind))||
     actions.some(a=>a.hold||a.dynamic||!["tap","move"].includes(a.gesture)))
    throw Error("局部供图只支持固定区域和固定点；动态目标或全图查找请用完整供图。")
  const {width:fullWidth,height:fullHeight}=size
  const dims=[fullWidth,fullHeight],edges=Object.entries(program.zones).map(([name,z])=>[name,
    z.map((p,i)=>Math.floor((p*dims[i%2]+(i<2?0:999))/1000))])
  if(!edges.length||edges.some(([,z])=>z[2]-z[0]<4||z[3]-z[1]<4))throw Error("请检查原图标定区域，宽高至少 4 像素。")
  const axis=i=>{
    const start=Math.min(...edges.map(([,z])=>z[i])),end=Math.max(...edges.map(([,z])=>z[i+2]))
    const length=Math.min(dims[i],Math.max(20,end-start+8))
    return [Math.max(0,Math.min(start-4,dims[i]-length)),length]
  }
  const [x,width]=axis(0),[y,height]=axis(1),origin=[x,y],extent=[width,height]
  const zones=Object.fromEntries(edges.map(([name,z])=>[name,z.map((p,i)=>{
    const d=extent[i%2],offset=p-origin[i%2]
    const v=i<2?Math.ceil(offset*1000/d):Math.floor(offset*1000/d)
    if(v<0||v>1000||Math.floor((v*d+(i<2?0:999))/1000)!==offset)
      throw Error("不能精确还原原取景区，请改用完整供图。")
    return v
  })]))
  if(width===fullWidth&&height===fullHeight)throw Error("取景已覆盖整图，请直接用完整供图。")
  const feedArea=Object.freeze({x,y,width,height,fullWidth,fullHeight})
  return {feedArea,program:{...program,zones}}
}

// Policy is opt-in. Coverage is relative to the original authorized clip;
// this chooses a way to observe an existing program, never new effects.
export function checkTrackingArea(program,size){
  if(!size)return
  for(const [name,[kind,key]] of Object.entries(program.watch)){
    if(kind!=="track")continue
    const [l,t,r,b]=program.zones[key]
    const w=Math.ceil(r*size.width/1000)-Math.floor(l*size.width/1000)
    const h=Math.ceil(b*size.height/1000)-Math.floor(t*size.height/1000)
    if(w<20||h<20||w>640||h>400)
      throw Error(`跟踪区域 ${name} 为 ${w}×${h} 像素，需在 20×20 至 640×400 内。请按最新图重新标定区域，不能直接缩放。`)
  }
}

export function chooseFraming(program,size,actions){
  checkTrackingArea(program,size)
  const full=reason=>({mode:"full",reason})
  if(!size||size.width>1280||size.height>900)return full("original-grid")
  const probes=Object.entries(program.watch)
  if(!probes.length||program.compare||program.capture||program.code[0][0]==="pursue")return full("whole-program")
  if(probes.some(([,v])=>v[0]==="track")){
    if(probes.length!==1||actions.length||program.limit||program.anchor||program.guard||program.veto||
       program.entry||program.finish||program.sync||program.also||program.proof||program.on)return full("needs-context")
    const [name,[,key]]=probes[0],zone=program.zones[key]
    if(!zone||JSON.stringify([program.code,program.fn]).includes(name+".count"))return full("needs-global-count")
    const [l,t,r,b]=zone,w=Math.ceil(r*size.width/1000)-Math.floor(l*size.width/1000),
      h=Math.ceil(b*size.height/1000)-Math.floor(t*size.height/1000)
    if(w<96||h<96||w>640||h>400)return full("track-geometry")
    return {mode:"follow",signal:name,readOnly:true,zone:key,initial:"full"}
  }
  if(actions.some(a=>a.dynamic||a.hold))return full("dynamic-input")
  try{
    const {feedArea}=fitFrameArea(program,size,actions)
    if(feedArea.width*feedArea.height*5>size.width*size.height*4)return full("low-saving")
    return {mode:"fixed",feedArea}
  }catch{return full("requires-full-frame")}
}

function nextArea(region,size){
  if(region==null)return undefined
  const {x,y,width,height}=region
  if(![x,y,width,height].every(Number.isSafeInteger)||x<0||y<0||width<20||height<20||
     x+width>size.width||y+height>size.height)throw Error("跟踪取景越界，请重新标定。")
  return Object.freeze({x,y,width,height,fullWidth:size.width,fullHeight:size.height})
}

// Estimate the cost of one replacement from observed non-input turns.
// This is a scheduling estimate, never a new deadline or an age allowance.
function refreshReserve(r){
  if(r.recentReads.length<5)return r.freshLimit
  const a=r.recentReads.toSorted((x,y)=>x-y)
  return Math.min(r.freshLimit,Math.ceil(a[Math.ceil(.9*a.length)-1]*1.25)+5)
}

const reviewNotice="请先核对原图与目标。来不及核对就不要派发；已派发但超时请查原结果，勿重发。"
const scopeInfo={external:true,advisory:true,authorized:false,dispatched:false,businessConfirmed:false}
// Advice for an external producer; never substitute a stale picture,
// change a bound area, or use caller timing to authorize an action.
function noteCaller(r,elapsed,timing){
  const clear=()=>{r.stalls=r.healthy=0;r.bottleneck=null;r.sourceHint=null}
  if(!r.turn||r.pending||!timing){clear();return}
  const {captureMs,readMs=0,encodeMs}=timing
  const costs=[captureMs,readMs,encodeMs]
  if(!costs.every(n=>Number.isFinite(n)&&n>=0)||captureMs+readMs+encodeMs>elapsed+2){
    r.invalidTimings=(r.invalidTimings??0)+1;clear();return
  }
  const peak=Math.max(...costs),i=costs.indexOf(peak)
  if(peak<45||peak<elapsed*.70){
    r.stalls=0;r.healthy=(r.healthy??0)+1
    if(r.healthy>=3)clear()
    return
  }
  const kind=["capture","read","encode"][i]
  if(r.bottleneck!==kind){clear();r.bottleneck=kind}
  r.healthy=0;r.stalls++
  if(r.stalls===3&&!r.sourceHint){
    r.delayEpisodes[kind]++
    r.sourceHint={reason:kind+"-bound",next:["check-same-scope-source","check-image-transport","check-png-encoder"][i],
      areaChangeAllowed:false,mayReplay:false,authorized:false}
  }
}

export class FrameRuns {
  #runs=new Map();#workers=new Set();#closed=false
  compiler=new PixelCompiler()
  status(agent,workspace){
    const r=this.#runs.get(agent)
    return r&&r.workspace===workspace?this.#status(r):null
  }
  #status(r){
    const pending=r.pending||(r.proposed??0)>r.seen,stream=r.phase==="stream"
    const evidence=r.applied&&!stream?resultEvidence(r.resultCheck,r.report?.outcome):null
    const needsResultCheck=!!r.applied&&!stream&&(r.report?.reason!=="complete"||evidence!=="new-result")
    const next=r.phase==="starting"||r.processing?"wait":stream?r.pending?"review-suggestion":"feed":
      pending?"check-original":needsResultCheck?"inspect-result-signal":r.phase==="finished"?"inspect-result":"closed"
    const notice=r.reason==="capture-stalled"?"未及时得到新画面，已停止。核对来源后重新观察，不补发已执行输入。":
      next==="review-suggestion"?reviewNotice:
      next==="check-original"?(r.applied>r.seen?"调用方报告已派发，尚缺对应画面反馈。请查原结果，勿重发。":"建议没有派发证明。先核对外部通道记录，勿补发。"):
      stream&&(r.applied??0)>r.seen?"已记录派发，请只给新图等待反馈。":undefined
    return {...scopeInfo,attempt:r.id,phase:r.phase,replyWithinMs:this.#timeLeft(r),...(r.framing?{framing:r.framing}:{}),...(r.feedArea?{feedArea:r.feedArea}:{}),transfer:r.caller?{freshness:{...r.freshness},captureStalls:r.delayEpisodes.capture,delayEpisodes:{...r.delayEpisodes},invalidTimings:r.invalidTimings??0,byPayload:r.costs.report(stat),callerMs:stat(r.caller),nextImageMs:stat(r.nextImage),afterSuggestionMs:stat(r.afterSuggestion),decodeMs:stat(r.decode),workerMs:stat(r.worker),verifyMs:stat(r.verify),pixels:r.pixels??null,slowTurns:r.slow?.report()??null,
      ...(r.timings?{reportedMs:{capture:stat(r.timings.capture),read:stat(r.timings.read),encode:stat(r.timings.encode),dispatch:stat(r.timings.dispatch)}}:{})}:null,pending,proposed:r.proposed??0,applied:r.applied??0,processing:!!r.processing,frames:r.frames,seen:r.seen,turn:r.turn,
      startupMs:r.child?.startupMs,warm:r.child?.warm,bytes:r.bytes??0,wireBytes:r.wireBytes??0,identical:r.identical??0,parseSaved:r.parseSaved??0,next,...(notice?{notice}:{}),
      stageBudget:r.report?.stageBudget??(r.phase==="stream"?this.#budget(r):null),
      freshRequired:!!r.retrying&&stream,needsResultCheck,evidence,resultCheck:r.resultCheck,...(r.report?{report:r.report}:{}),reason:r.reason}
  }
  active(agent){return ["starting","stream"].includes(this.#runs.get(agent)?.phase)}
  #settleRefresh(r,accepted){
    if(!r.retrying)return
    r.freshness[accepted?"recovered":"notAccepted"]++
    r.retrying=false
  }
  #end(r,reason){
    if(!r||r.life.signal.aborted)return
    this.#settleRefresh(r,false)
    clearTimeout(r.timer);r.life.abort();r.reason=reason
    r.processing=false;r.phase=r.report?"finished":"closed";r.program=null;r.token=null;r.lastImage=null;r.lastEncoded=null
    if(r.wait){const done=r.wait;r.wait=null;done.reject(Error("画面会话结束："+reason+"。若已有输入，核对原结果，勿重发。"))}
  }
  cancel(agent,forget=false){
    const r=this.#runs.get(agent),was=this.active(agent);if(was)this.#end(r,"interrupted")
    if(forget)this.#runs.delete(agent);return was
  }
  async close(){
    this.#closed=true;for(const a of this.#runs.keys())this.cancel(a,true)
    await Promise.allSettled([...this.#workers]);await this.compiler.close()
  }
  #expiry(r,ms){
    clearTimeout(r.timer);r.replyBy=performance.now()+Math.max(0,ms)
    r.timer=setTimeout(()=>this.#end(r,"expired"),Math.max(1,Math.ceil(ms)));r.timer.unref?.()
  }
  #timeLeft(r){return r.phase==="stream"&&!r.processing?Math.max(0,Math.floor(r.replyBy-performance.now())):0}
  #budget(r){
    const remainingMs=r.until?Math.max(0,Math.floor(r.until-900-performance.now())):r.ms
    return {ms:r.ms,limit:r.limit,remainingMs,remainingInputs:Math.max(0,r.limit-(r.proposed??0))}
  }
  #retryDeadline(r){return Math.min(r.replyBy,r.until-900,r.nativeDue??Infinity)}
  #reply(r){
    const available=r.turn?Math.max(0,Math.floor(this.#retryDeadline(r)-performance.now())):this.#timeLeft(r)
    return {...scopeInfo,phase:r.phase,attempt:r.id,replyWithinMs:r.retrying?available:this.#timeLeft(r),...(r.framing?{framing:r.framing}:{}),...(r.feedArea?{feedArea:r.feedArea}:{}),turn:r.turn,token:r.token,next:"feed",frames:r.frames,seen:r.seen,
      ...(r.sourceHint&&!r.pending?{sourceHint:r.sourceHint}:{}),
      ...(Number.isFinite(r.freshLimit)&&!r.pending&&(r.applied??0)===r.seen?{frameWaitMs:Math.min(r.freshLimit,available,this.#budget(r).remainingMs)}:{}),stageBudget:this.#budget(r)}
  }
  async begin(program,context,signal,feedArea,framing,original,maxFrameWaitMs){
    if(maxFrameWaitMs!==undefined&&(!Number.isInteger(maxFrameWaitMs)||maxFrameWaitMs<60||maxFrameWaitMs>320))throw Error("invalid frame wait budget")
    const {agent,workspace,verify}=context
    signal.throwIfAborted()
    if(this.#closed||this.active(agent)||this.#workers.size>=3)throw Error("请先结束前一个画面会话。")
    if(program.capture)throw Error("供图模式不选择窗口采集后端。")
    if(Object.values(program.watch).some(s=>s[0]==="sound"))throw Error("供图模式没有音频或采集权限。")
    const r={id:randomUUID(),life:new AbortController(),workspace,program,resultCheck:resultContract(program),feedArea,framing,original,ms:programBudget(program).ms,limit:program.limit??0,phase:"starting",frames:0,seen:0,turn:0,pending:false,
      freshLimit:maxFrameWaitMs===undefined&&!program.limit?Infinity:Math.min(maxFrameWaitMs??180,program.gap??450),
      recentReads:[],freshness:{dropped:0,recovered:0,repeated:0,notAccepted:0,peakWaitMs:0,decodeSkipped:0,shortRetries:0,budgetStops:0},retrying:false,delayEpisodes:{capture:0,read:0,encode:0},costs:frameCosts(),decode:timingWindow(),worker:timingWindow(),verify:timingWindow()}
    this.#runs.set(agent,r)
    const abort=()=>this.#end(r,"cancelled");signal.addEventListener("abort",abort,{once:true})
    const started=this.compiler.start("--program-frames",msg=>{
      if(r.life.signal.aborted||!r.wait)return
      if(msg.kind==="finished"||msg.kind==="failed")r.receivedFinal=true
      const done=r.wait;r.wait=null;done.resolve(msg)
    },r.life.signal)
    const settled=started.then(async child=>{await child.finished;if(!r.receivedFinal)this.#end(r,"worker-closed")},()=>this.#end(r,"startup")).catch(()=>this.#end(r,"worker-closed"))
    this.#workers.add(settled);settled.finally(()=>this.#workers.delete(settled))
    try{
      r.child=await started;await verify();signal.throwIfAborted();r.life.signal.throwIfAborted()
      r.slow=slowFrames(r.life.signal);r.phase="stream";r.token=randomUUID();r.offeredAt=performance.now();r.caller=timingWindow();r.nextImage=timingWindow();r.afterSuggestion=timingWindow();this.#expiry(r,15000)
      return {...this.#reply(r),warm:r.child.warm,startupMs:r.child.startupMs,notice:"仅处理调用方提供的图像，不会采集或输入。建议不代表授权或成功。"}
    }catch(error){this.#end(r,"startup");throw error}finally{signal.removeEventListener("abort",abort)}
  }
  async advance(a,context,signal){
    const {agent,workspace,verify}=context,r=this.#runs.get(agent)
    if(!r||r.workspace!==workspace||a.attempt!==r.id)throw Error("画面会话不匹配。")
    if(a.action==="endFrames"){this.cancel(agent);if(r.child)await r.child.finished;return this.#status(r)}
    signal.throwIfAborted()
    if(r.phase!=="stream"||r.processing||r.wait||!r.token||a.turn!==r.turn||a.token!==r.token)throw Error("帧序号或一次性令牌已失效；请勿重放。")
    if(performance.now()>=(r.retrying?this.#retryDeadline(r):r.replyBy)){
      this.#end(r,"expired");throw Error("本轮供图已过期。若已操作，请查原结果，勿重发。")
    }
    if(r.pending!==(a.applied===true)){this.#end(r,"unconfirmed");throw Error("上次建议缺少独立派发记录或收到多余确认，已停。")}
    const abort=()=>this.#end(r,"cancelled");signal.addEventListener("abort",abort,{once:true})
    try{
      r.processing=true;r.token=null
      if(a.applied)r.applied=(r.applied??0)+1
      // Caller timings are observations, never clock or receipt authority.
      if(a.timing){
        const t=r.timings??={capture:timingWindow(),read:timingWindow(),encode:timingWindow(),dispatch:timingWindow()}
        t.capture.push(a.timing.captureMs);t.encode.push(a.timing.encodeMs)
        if(a.timing.readMs!==undefined)t.read.push(a.timing.readMs)
        if(a.applied&&a.timing.dispatchMs!==undefined)t.dispatch.push(a.timing.dispatchMs)
      }
      if(!sameArea(r.feedArea,a.feedArea)){this.#end(r,"area-changed");throw Error("供图位置或原图尺寸已改变。已停，请重新标定。")}
      const opened=performance.now()
      const callerMs=opened-r.offeredAt;r.caller.push(callerMs)
      noteCaller(r,callerMs,a.timing)
      if(r.turn>0)(a.applied?r.afterSuggestion:r.nextImage).push(callerMs)
      // Ignore caller-supplied timings for freshness. Only the local monotonic
      // request-to-arrival interval is authoritative. Never discard an ack,
      // spend the same input twice or move an existing deadline forward.
      if(r.turn>0&&!r.pending&&(r.applied??0)===r.seen&&callerMs>r.freshLimit){
        // Reject before base64 roundtrip or comparison of the whole image.
        // Invalid geometry still terminates the original attempt. Never cache a late body.
        const length=pngEnvelope(a.png),header=Buffer.from(a.png.slice(0,40),"base64")
        if(header.length!==30||header.readUInt32BE(16)!==r.width||header.readUInt32BE(20)!==r.height)
          throw Error("迟到画面的尺寸已改变，重新观察和标定。")
        r.bytes=(r.bytes??0)+length;r.freshness.decodeSkipped++
        const f=r.freshness;f.dropped++;f.peakWaitMs=Math.max(f.peakWaitMs,Math.ceil(callerMs))
        const reserve=refreshReserve(r),deadline=this.#retryDeadline(r)
        if(r.retrying||performance.now()+reserve>=deadline){
          if(r.retrying)f.repeated++;else f.budgetStops++
          this.#end(r,"capture-stalled");await r.child.finished;return this.#status(r)
        }
        await verify();signal.throwIfAborted();r.life.signal.throwIfAborted()
        const remaining=deadline-performance.now()
        if(remaining<=reserve){f.budgetStops++;this.#end(r,"capture-stalled");await r.child.finished;return this.#status(r)}
        if(remaining<=r.freshLimit)f.shortRetries++
        r.retrying=true;r.processing=false;r.token=randomUUID();r.offeredAt=performance.now()
        r.stalls=r.healthy=0;r.sourceHint=r.bottleneck=null
        return {...this.#reply(r),freshRequired:true,discarded:"late-picture",
          notice:"本帧到达太晚，未判定、未派发。用新令牌按相同范围重新取图一次，禁止重发输入。"}
      }
      // Only bypass PNG parsing after a full byte-for-byte base64 comparison.
      // The caller still supplies a complete image and a new one-use token.
      const encodedSame=r.lastEncoded!==undefined&&a.png===r.lastEncoded
      const data=encodedSame?{png:r.lastImage,width:r.width,height:r.height}:picture(a.png)
      if(encodedSame)r.parseSaved=(r.parseSaved??0)+1
      r.bytes=(r.bytes??0)+data.png.length
      if(r.feedArea&&(data.width!==r.feedArea.width||data.height!==r.feedArea.height)){this.#end(r,"area-size");throw Error("局部 PNG 尺寸不符，本次供图已停止。核对尺寸后重新标定；若已派发请查原结果，勿重发。")}
      const expected=r.feedArea??r.original
      if(expected&&(data.width!==expected.width||data.height!==expected.height))throw Error("取景尺寸改变，重新观察和标定。")
      if(r.width&&(r.width!==data.width||r.height!==data.height))throw Error("画面尺寸改变，重新观察和标定。")
      // An offered replacement is not a recovery until the native frame count advances.
      if(r.turn===0){checkTrackingArea(r.program,data);r.width=data.width;r.height=data.height;r.until=performance.now()+r.ms+900}
      if(performance.now()>=(r.retrying?this.#retryDeadline(r):r.until))throw Error("画面会话已到期。")
      this.#expiry(r,Math.min(6500,r.until-performance.now()))
      const wait=Promise.withResolvers()
      // picture() accepts exactly one canonical spelling per byte sequence.
      // Different strings cannot decode to the same PNG, so no second scan.
      const same=encodedSame
      r.lastEncoded=a.png
      const fields={turn:r.turn,width:data.width,height:data.height}
      if(same){fields.same=true;r.identical=(r.identical??0)+1}
      else {r.wireBytes=(r.wireBytes??0)+data.png.length;r.lastImage=data.png}
      if(r.program){
        fields.program=r.program
        if(r.framing?.mode==="follow")fields.followView=true
      }
      if(a.applied)fields.applied=true
      const sent=performance.now();r.decode.push(sent-opened)
      r.child.writePacket(fields,same?undefined:data.png);r.wait=wait;r.program=null
      const m=await wait.promise,arrived=performance.now();r.worker.push(arrived-sent)
      await verify();signal.throwIfAborted();r.life.signal.throwIfAborted()
      const done=performance.now();r.verify.push(done-arrived)
      const ms=x=>Math.round(x*100)/100
      r.costs.add(data.png.length,done-r.offeredAt,a.timing?.captureMs)
      r.slow.add(r.offeredAt,done,{turn:r.turn,frameBefore:r.frames,frameAfter:(m.report??m).frames??null,
        kind:m.kind,initial:r.turn===0,afterInput:!!a.applied,same,bytes:data.png.length,
        callerMs:ms(callerMs),reportedCaptureMs:a.timing?.captureMs??null,reportedReadMs:a.timing?.readMs??null,
        reportedEncodeMs:a.timing?.encodeMs??null,reportedDispatchMs:a.applied?a.timing?.dispatchMs??null:null,
        packetMs:ms(sent-opened),workerMs:ms(arrived-sent),verifyMs:ms(done-arrived)})
      const proposed=r.proposed??0,receipt=m.report??m
      if(m.kind!=="failed"||m.report){
        if(!Number.isSafeInteger(receipt.frames)||receipt.frames<r.frames||!Number.isSafeInteger(receipt.seen)||
           receipt.seen<r.seen||receipt.seen>(r.applied??0)||receipt.seen>proposed)throw Error("帧数或反馈计数不连续。")
      }
      if(m.kind==="finished"||m.kind==="failed"){
        r.pixels=m.pixels
        if(m.kind==="finished"&&!m.report||m.report&&(m.report.sent!==proposed||m.report.pending!==(proposed!==m.report.seen)))
          throw Error("终态计数不符，先核对原号。")
        this.#settleRefresh(r,m.kind==="finished"&&m.report?.frames>r.frames)
        if(m.report){r.report=m.report;r.pending=m.report.pending;r.frames=m.report.frames;r.seen=m.report.seen}
        this.#end(r,m.report?.reason??m.reason??"stopped");await r.child.finished;return this.#status(r)
      }
      if(!["frame","suggestion"].includes(m.kind)||m.turn!==r.turn+1||m.kind==="suggestion"&&(m.seen!==proposed||proposed>=r.limit))throw Error("画面回报不连续。")
      // The native frame gap can expire before the stage. Do not spend it
      // twice on a late non-receipt picture and its single replacement.
      if(m.kind==="frame"&&m.remainingGapMs!==undefined&&
         (!Number.isSafeInteger(m.remainingGapMs)||m.remainingGapMs<0||m.remainingGapMs>2000))throw Error("帧预算无效。")
      r.nativeDue=m.kind==="frame"&&m.remainingGapMs!==undefined?arrived+m.remainingGapMs:undefined
      if(r.turn>0&&!r.pending&&!a.applied&&!r.retrying&&(r.applied??0)===r.seen&&m.frames>r.frames){
        if(r.recentReads.length===24)r.recentReads.shift()
        r.recentReads.push(done-r.offeredAt)
      }
      if(r.framing?.mode==="follow"){
        if(m.kind!=="frame"||r.limit!==0)throw Error("自适应跟踪通道只读。")
        const next=nextArea(m.region,r.original)
        // A shifted crop may have the same size and even the same bytes.
        // It cannot refer to a different location in either cache.
        if(!sameArea(r.feedArea,next)){
          r.feedArea=next;r.lastEncoded=r.lastImage=undefined;r.recentReads.length=0
          r.stalls=r.healthy=0;r.sourceHint=r.bottleneck=null
          const target=next??r.original;r.width=target.width;r.height=target.height
        }
      }else if(m.region!=null)throw Error("本次程序未约定动态取景。")
      this.#settleRefresh(r,m.frames>r.frames)
      r.pending=m.kind==="suggestion";r.turn=m.turn;r.frames=m.frames;r.seen=m.seen;r.processing=false;r.token=randomUUID();r.slow.start();r.offeredAt=performance.now()
      const left=r.until-performance.now()
      if(r.pending&&left<=900){
        // No suggestion was returned to the caller; do not count it as sent.
        r.pending=false;this.#end(r,"expired");await r.child.finished;return this.#status(r)
      }
      if(r.pending)r.proposed=(r.proposed??0)+1
      this.#expiry(r,r.pending?Math.min(1800,left-900):Math.min(4500,left))
      if(!r.pending)return this.#reply(r)
      if(!["tap","move"].includes(m.gesture)||![m.x,m.y].every(Number.isSafeInteger)||m.x<0||m.y<0||m.x>=r.width||m.y>=r.height)throw Error("未知建议或坐标越界。")
      const area=r.feedArea
      return {...this.#reply(r),next:"review-suggestion",notice:reviewNotice,suggestion:{gesture:m.gesture,
        x:m.x+(area?.x??0),y:m.y+(area?.y??0),zone:m.zone,width:area?.fullWidth??r.width,height:area?.fullHeight??r.height,
        ...(area?{coordinates:"original-image"}:{})}}
    }catch(error){this.#end(r,"interrupted");throw error}finally{signal.removeEventListener("abort",abort)}
  }
}
