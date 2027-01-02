import {randomUUID} from "node:crypto"
import {lockReview,unlockReview,pendingReview,sendingInput,canReview,sourcePages,readBusy,readOnce} from "./action-window.js"
import {defaultPageLeaseMs,pageBudget,programNumber} from "./program-budget.js"
import {clipOf,reviewStreams,runStream,withLease,observationView,bindDelivery} from "./program-browser.js"
import {pngInfo} from "./program-frames.js"
import {imageGrid} from "./frame-encoder.js"

// Only a trusted, owning Host integration can attach a page. An ID read by
// the model has no meaning outside the original Agent and workspace.
export class BrowserPorts {
  #ports=new Map();#runs=new WeakMap();#epoch=new WeakMap();#scope;#compiler;#closed=false;#all=new Set()
  #reviews=new WeakMap();#journals
  constructor(scope,compiler,journals){this.#journals=journals;this.#scope=scope;this.#compiler=compiler}
  async attach(agent,provider){
    if(this.#closed||!agent?.id||this.#scope.get("agents")?.get(agent.id)!==agent||!(provider.signal instanceof AbortSignal)||
      !Number.isInteger(provider.limit)||provider.limit<0||provider.limit>programNumber||!Array.isArray(provider.gestures)||
      !provider.gestures.every(g=>["tap","move"].includes(g))||typeof provider.capture!=="function"||typeof provider.review!=="function"||
      provider.limit>0&&typeof provider.input!=="function")throw Error("Invalid Pulse page integration")
    const epoch=this.#epoch.get(agent)
    const addr=await this.#scope.workspaceFiles.scopeOf(agent.id,provider.signal);provider.signal.throwIfAborted()
    if(this.#closed||epoch!==this.#epoch.get(agent)||!addr?.workspaceRoot||addr.sessionId!==agent.id||this.#scope.get("agents")?.get(agent.id)!==agent)throw Error("Missing page owner")
    const rows=this.#ports.get(agent)??new Map()
    if(rows.size>=6||[...rows.values()].some(r=>r.provider===provider))throw Error("Page already attached or full")
    const id=randomUUID(),stop=new AbortController(),signal=AbortSignal.any([provider.signal,stop.signal])
    const imageLimit=provider.calibrationImages??8
    if(!Number.isSafeInteger(imageLimit)||imageLimit<0||imageLimit>programNumber)throw Error("Invalid image grant")
    const now=performance.now(),expires=provider.expires??now+defaultPageLeaseMs
    if(!Number.isFinite(expires)||expires<=now||expires-now>programNumber)throw Error("Invalid page lease")
    const row={id,provider,signal,workspace:addr.workspaceRoot,clip:clipOf(provider.clip),expires,
      appSignal:provider.appSignal,appWaitMs:provider.appWaitMs,requireFeedback:provider.requireFeedback,holdTiming:provider.holdTiming,
      sharedRead:provider.sharedRead===true,latest:provider.latest===true&&provider.lookahead===true&&!provider.sharedRead&&!provider.subscribe&&typeof provider.captureAhead==="function",
      label:String(provider.label??"Browser").replace(/[\p{Cc}\p{Cf}]/gu,"").slice(0,80),gestures:[...new Set(provider.gestures)],limit:provider.limit,
      pairedReview:provider.pairedReview===true,streamReview:provider.streamReview===true&&!!provider.subscribe,lookahead:provider.lookahead===true,
      subscribe:typeof provider.subscribe==="function"?(push,s)=>provider.subscribe(push,s):undefined,
      captureAhead:typeof provider.captureAhead==="function"?(s,ms)=>provider.captureAhead(s,ms):undefined,
      captureRegion:typeof provider.captureRegion==="function"?(area,s,budget)=>provider.captureRegion(area,s,budget):undefined,
      captures:0,imageLimit,close:()=>stop.abort(),review:(r,s)=>provider.review(r,s),capture:s=>provider.capture(s),input:(cmd,s)=>provider.input(cmd,s)}
    const timer=setTimeout(row.close,Math.ceil(expires-now));timer.unref?.()
    signal.addEventListener("abort",()=>{
      clearTimeout(timer);row.last=null;rows.delete(id);if(!rows.size)this.#ports.delete(agent)
      try{provider.close?.()}catch{}
    },{once:true})
    rows.set(id,row);this.#ports.set(agent,rows)
    return {id,revoke:row.close,reviewed:attempt=>{
      const records=this.#reviews.get(agent),run=records?.get(attempt)
      if(!run||run.pending||!run.reviewSources.includes(id)||!canReview(row)||!unlockReview(row,attempt))return false
      run.resolved??=new Set();run.resolved.add(id)
      if(run.reviewSources.every(source=>run.resolved.has(source)))records.delete(attempt)
      return true
    }}
  }
  list(agent,workspace){
    return [...(this.#ports.get(agent)?.values()??[])].filter(p=>p.workspace===workspace&&!p.signal.aborted&&performance.now()<p.expires&&!p.used).map(p=>({
      source:p.id,label:p.label,clip:p.clip,stream:!!p.subscribe,sharedRead:p.sharedRead,latest:p.latest,pairedReview:p.pairedReview,streamReview:p.streamReview,lookahead:p.lookahead,region:!!p.captureRegion,gestures:p.gestures,limit:p.limit,remainingMs:Math.floor(p.expires-performance.now()),remainingImages:p.imageLimit-p.captures}))
  }
  #get({agent,workspace},id){
    const p=this.#ports.get(agent)?.get(id)
    if(!p||p.workspace!==workspace||p.signal.aborted||p.used||performance.now()>=p.expires)throw Error("页面来源已撤销或过期，请查 sources。")
    return p
  }
  async frame(a,ctx,signal){
    const p=this.#get(ctx,a.source)
    if(readBusy(p)||p.reading||p.captures>=p.imageLimit||!ctx.attachments)throw Error("画面读取忙或额度已用完。")
    p.reading=true;p.captures++;p.last=null
    try{
      const stop=AbortSignal.any([signal,p.signal,AbortSignal.timeout(4200)])
      const taken=performance.now()
      const data=Buffer.from(await withLease(stop,()=>readOnce(p,()=>p.capture(stop))));stop.throwIfAborted();const size=pngInfo(data)
      if(size.width!==p.clip.width||size.height!==p.clip.height)throw Error("页面尺寸已变化。")
      const grid=a.grid?imageGrid(data,size.width,size.height):null
      await ctx.verify();this.#get(ctx,a.source)
      const attachment=await ctx.attachments.saveImage({data,mediaType:"image/png",name:"Pulse-page.png"})
      await ctx.verify();stop.throwIfAborted();this.#get(ctx,a.source)
      p.last={id:randomUUID(),time:taken,data}
      // Compile during calibration only. Never start a worker or grant input here.
      if(p.captures===1){
        const prep=this.#compiler.prepare(p.signal).catch(()=>{});this.#all.add(prep)
        prep.finally(()=>this.#all.delete(prep))
      }
      return {frame:p.last.id,source:p.id,clip:p.clip,...(grid?{grid,ageMs:Math.ceil(performance.now()-taken),actionable:false}:{}),untrusted:true,dispatched:false,image:{type:"image",attachment},coordinates:"0..1000 relative to clip"}
    }finally{p.reading=false}
  }
  unreviewed(agent){return !!this.#reviews.get(agent)?.size}
  active(agent){return !!this.#runs.get(agent)?.pending}
  cancel(agent,clear=false){
    const r=this.#runs.get(agent);if(r?.pending)r.life.abort()
    if(clear){
      this.#epoch.set(agent,Symbol())
      for(const p of this.#ports.get(agent)?.values()??[])p.close()
      if(!r?.pending&&!this.unreviewed(agent))this.#runs.delete(agent)
    }
    return !!r?.pending
  }
  status(agent,workspace,run=this.#runs.get(agent)){
    if(!run||run.workspace!==workspace)return null
    const outstanding=[...(this.#reviews.get(agent)?.values()??[])].filter(r=>r.workspace===workspace).map(r=>r.id)
    const requiresReview=outstanding.includes(run.id)
    return {attempt:run.id,phase:run.phase,requiresReview,...(outstanding.length?{outstanding}:{}),
      next:run.pending?"pageStatus":requiresReview?"check-original-page":"inspect-result",
      recheck:run.pending?null:run.result?.chain?.recheck??null,
      ...(requiresReview?{notice:"请由 reviewSources 中列出的原提供方按原号核对，勿重发。"}:{}),
      totalMs:run.totalMs,totalInputs:run.totalInputs,
      leaseRemainingMs:run.pending?Math.max(0,Math.floor(run.deadline-performance.now())):0,reviewSources:(run.reviewSources??[]).filter(id=>!run.resolved?.has(id)),progress:run.latest??null,result:run.result??null,authorized:false}
  }
  async start(a,ctx,signal,check){
    signal.throwIfAborted();const agent=ctx.agent,workspace=ctx.workspace
    const records=this.#reviews.get(agent)??new Map()
    if(this.#closed||this.active(agent)||records.size>=32)throw Error("请先核对原操作，不能重复派发。")
    const ports=[],parts=[],stamp=performance.now()
    for(const entry of a.pages){
      const p=this.#get(ctx,entry.source)
      if(readBusy(p)||pendingReview(p)||sendingInput(p)||p.reading||!p.last||entry.frame!==p.last.id||stamp-p.last.time>=60000)throw Error("请用最新 pageFrame 核对每段。")
      if(!ports.includes(p))ports.push(p)
      parts.push({slot:ports.indexOf(p),program:entry.program,carry:entry.carry??[]})
    }
    const result=check(parts);if(!result.ok)return result
    const plan=reviewStreams(parts,ports)
    for(const part of parts)part.seed=ports[part.slot].last.data
    const view=a.framing?observationView(parts,ports,result.checks,check,plan):null
    bindDelivery(a.delivery,view?.parts??parts,view?.ports??ports,plan)
    let deadline
    try{({deadline}=pageBudget(parts,ports))}catch{throw Error("页面剩余授权时间不足，请缩短计划或重新取得授权。")}
    // Only positively distinct owner-bound pages can proceed independently.
    // A raw provider has no stable page identity, so preserve the global fence.
    const bound=ports.every(p=>sourcePages.has(p.provider))
    if(records.size&&(!bound||[...records.values()].some(x=>!x.bound)))throw Error("请先核对原页面操作。")
    this.#reviews.set(agent,records)
    const life=new AbortController(),id=randomUUID(),r={id,life,bound,phase:"review",pending:true,workspace,deadline,totalMs:result.totalMs,totalInputs:result.totalInputs,sources:ports.map(p=>p.id)}
    signal.throwIfAborted();this.#runs.set(agent,r)
    for(const p of ports){p.used=true;p.capturedAt=p.last.time;p.last=null}
    const live=AbortSignal.any([life.signal,...ports.map(p=>p.signal),AbortSignal.timeout(Math.max(1,Math.ceil(deadline-performance.now())))])
    const measured=this.#journals?.begin(agent,workspace,"page",ports.length===1?sourcePages.get(ports[0].provider):null)
    const verify=async s=>{
      const address=await withLease(s,()=>this.#scope.workspaceFiles.scopeOf(agent.id,s));s.throwIfAborted()
      if(address?.sessionId!==agent.id||address.workspaceRoot!==workspace||this.#runs.get(agent)!==r||this.#scope.get("agents")?.get(agent.id)!==agent)throw Error("workspace-changed")
    }
    const work=async()=>{
      try{
        for(const row of plan){
          await verify(live)
          if(await withLease(live,()=>ports[row.slot].review({...structuredClone(row),title:a.title},live))!==true){r.phase="declined";return}
        }
        await verify(live);if(ports.some(p=>performance.now()-p.capturedAt>=60000))throw Error("stale")
        pageBudget(parts,ports)
        r.phase="running"
        r.result=await runStream({delivery:a.delivery,ports:view?.ports??ports,parts:view?.parts??parts,compiler:this.#compiler,signal:live,verify,valid:()=>this.#runs.get(agent)===r,progress:v=>{r.latest=v}})
        if(view)r.result.transport.framing=view.choice
        if(view?.area)r.result.transport.captureArea=view.area
        r.phase=r.result.phase
      }catch(e){
        const started=r.phase==="running";r.phase="stopped"
        r.result={reason:live.aborted?"interrupted":e?.message==="stale"||e?.message==="page-lease"?e.message:started?"transport-unknown":"review-failed",
          attempted:started?r.latest?.sent??null:0,pending:started&&result.totalInputs>0}
      }
      finally{
        // On transport loss without a usable ledger, retain every original owner.
        const slots=r.result?.pendingSlots
        r.reviewSources=!r.result?.pending?[]:slots?.length?slots.map(i=>r.sources[i]):r.sources
        for(const p of ports)if(r.reviewSources.includes(p.id))lockReview(p,id)
        if(r.reviewSources.length)records.set(id,r)
        measured?.(r.result??{reason:r.phase,sent:0,seen:0})
        r.pending=false;for(const p of ports)p.close();life.abort()
      }
    }
    r.work=work();this.#all.add(r.work);r.work.then(()=>this.#all.delete(r.work),()=>this.#all.delete(r.work))
    return this.status(agent,workspace)
  }
  async request(a,ctx,signal,check){
    if(a.action==="pageFrame")return this.frame(a,ctx,signal)
    if(a.action==="pageRun")return this.start(a,ctx,signal,check)
    const current=this.#runs.get(ctx.agent)
    const r=current?.id===a.attempt?current:this.#reviews.get(ctx.agent)?.get(a.attempt)
    if(!r||r.id!==a.attempt||r.workspace!==ctx.workspace)throw Error("请核对页面程序原号。")
    if(a.action==="pageStop"&&r.pending&&current===r)this.cancel(ctx.agent)
    if(r.pending&&a.waitMs){
      let timer,done;const wait=new Promise(resolve=>{done=resolve;timer=setTimeout(resolve,a.waitMs)})
      signal.addEventListener("abort",done,{once:true})
      try{await Promise.race([r.work,wait])}finally{clearTimeout(timer);signal.removeEventListener("abort",done)}
    }
    await ctx.verify();return this.status(ctx.agent,ctx.workspace,r)
  }
  async close(){
    this.#closed=true;const jobs=[...this.#all]
    for(const a of [...this.#ports.keys()])this.cancel(a,true)
    await Promise.allSettled(jobs)
  }
}
