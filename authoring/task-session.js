import {browserRunner,windowSource} from "./browser.js"
import {sourcePages,readOnce} from "./action-window.js"
import {stageJournal,stageAdvice} from "./stage-journal.js"
import {frameDelta} from "./frame-delta.js"

// These are caller-authored predicates. An uncertain or conflicting visual state never selects an action.
export function localChoice(branches,{stableFrames=2,idleMs=3000}={}){
  if(!Array.isArray(branches)||branches.length<2||branches.length>6||!Number.isInteger(stableFrames)||
     stableFrames<2||stableFrames>8)throw Error("Expected 2–6 local branches and 2–8 fresh frames")
  const options=Array.from(branches,b=>{
    if(typeof b?.when!=="function"||typeof b.locate!=="function"||typeof b.confirm!=="function")
      throw Error("Each local branch needs when, locate and confirm")
    return {when:b.when,locate:b.locate,confirm:b.confirm}
  })
  let last=-1,selected,hits=0
  return {idleMs,
    async locate(frame){
      if(frame.frame<=last){hits=0;selected=undefined}
      last=frame.frame
      let unique
      for(const b of options){
        const match=await b.when(frame)
        if(typeof match!=="boolean"||match&&unique){hits=0;selected=undefined;return null}
        if(match)unique=b
      }
      hits=unique&&unique===selected?hits+1:unique?1:0;selected=unique
      return hits>=stableFrames?selected.locate(frame):null
    },
    confirm:(frame,input)=>selected?.confirm(frame,input)??false
  }
}

// One source, one permission budget and one outstanding candidate. Never run a planner inside
// the input lane. A hint is a label from the caller’s finite set, not executable operations.
export function taskSession({source,signal,visual=false}){
  if(!sourcePages.has(source)||!(signal instanceof AbortSignal)||typeof visual!=="boolean")
    throw Error("Expected a bound pageSource and owner signal")
  const owner=AbortSignal.any([signal,source.signal]);owner.throwIfAborted()
  const runner=browserRunner(),journal=stageJournal(),encoder=visual?frameDelta():null
  let closing,active=false,draft,epoch=0,forceFull=false,job=null
  function cancelDraft(){
    epoch++
    const d=draft;draft=undefined
    if(d){clearTimeout(d.timer);d.stop.abort()}
  }
  function invalidate(){cancelDraft();encoder?.clear()}
  function prepare(spec,run,version){
    if(!spec||run.aborted||version!==epoch||job)return
    const stop=new AbortController(),life=AbortSignal.any([stop.signal,run])
    const d=draft={stop,life,expires:performance.now()+spec.ttlMs,ready:false,committed:false}
    d.timer=setTimeout(()=>{if(draft===d)cancelDraft()},spec.ttlMs);d.timer.unref?.()
    const work=Promise.resolve().then(()=>{life.throwIfAborted();return spec.prepare({signal:life})})
      .then(id=>{
        if(draft!==d||life.aborted||performance.now()>=d.expires)return
        if(!spec.ids.includes(id)){cancelDraft();return}
        d.id=id;d.ready=true
      }).catch(()=>{if(draft===d)cancelDraft()})
    job=work;void work.then(()=>{if(job===work)job=null})
  }
  function hint(){
    if(draft&&(draft.life.aborted||performance.now()>=draft.expires))cancelDraft()
    if(!draft?.ready||!draft.committed||source.expires!==undefined&&performance.now()>=source.expires||closing||owner.aborted||active)return null
    return {id:draft.id,authorized:false,dispatched:false,requiresFreshCheck:true}
  }
  async function runStage({name,steps,effects,signal:cancel,anticipate,ms,tick,maxAgeMs,requireHoldTiming,appAck,reserveMs,verifyOutcome}){
    if(closing||active||runner.status().reviewIds?.length)throw Error("Session busy, closed or awaiting original review")
    owner.throwIfAborted()
    if(!Array.isArray(steps)||!steps.length||steps.length>256||steps.some(s=>
       typeof s?.locate!=="function"||typeof s.confirm!=="function"))throw Error("Expected 1–256 verified steps")
    if(verifyOutcome!==undefined&&typeof verifyOutcome!=="function")throw Error("Invalid stage outcome check")
    const run=cancel===undefined?owner:AbortSignal.any([owner,cancel]);run.throwIfAborted()
    let plan
    if(anticipate!==undefined){
      const {ids,prepare,ttlMs=5000}=anticipate
      if(typeof prepare!=="function"||!Array.isArray(ids)||!ids.length||ids.length>16||
        !ids.every(s=>typeof s==="string"&&/^[A-Za-z0-9_-]{1,48}$/.test(s))||new Set(ids).size!==ids.length||
        !Number.isSafeInteger(ttlMs)||ttlMs<50||ttlMs>30000)throw Error("Invalid candidate planning options")
      plan={ids:[...ids],prepare,ttlMs}
    }
    active=true;cancelDraft()
    const version=epoch,start=performance.now()
    let last,started=false,outcomeMatched=false
    try{
      const wrapped=Array.from(steps,({locate,confirm,idleMs,progress},i)=>({idleMs,progress,
        locate,
        async confirm(frame,input){
          // Launch only once the backend actually dispatched and delivered a fresh readback.
          if(!started){started=true;prepare(plan,run,version)}
          const final=i===steps.length-1
          if(await confirm(frame,input)!==true)return false
          if(final){
            if(verifyOutcome&&await verifyOutcome(frame,input)!==true)return false
            outcomeMatched=!!verifyOutcome
            if(encoder)last={pixels:Buffer.from(frame.pixels),width:frame.width,height:frame.height}
          }
          return true
        }
      }))
      const result=await runner.runJS({source,signal:run,name,effects,steps:wrapped,limit:wrapped.length,
        ms,tick,maxAgeMs,requireHoldTiming,appAck,reserveMs})
      const efficiency=journal.finish(source,start,result)
      const verified=result.observedComplete&&result.sequence?.confirmed===wrapped.length&&
        result.applied===wrapped.length&&!result.pending&&!run.aborted&&!closing&&version===epoch
      if(!verified)invalidate()
      else if(draft)draft.committed=true
      let delta
      if(verified&&last){delta=encoder.encode(last,{keyframe:forceFull});forceFull=false}
      const effectConfirmed=verified&&outcomeMatched
      const level=effectConfirmed?"effect-confirmed":verified?"steps-confirmed":result.pending?"unresolved":result.applied?"delivered":"unconfirmed"
      return {...result,level,effectConfirmed,efficiency,advice:stageAdvice(efficiency),...(delta?{delta}:{})}
    }catch(error){invalidate();throw error}
    finally{active=false}
  }
  function stop(){invalidate();runner.stop()}
  function close(){
    if(closing)return closing
    owner.removeEventListener("abort",close);stop();journal.clear()
    return closing=runner.close().finally(()=>{invalidate();journal.clear()})
  }
  owner.addEventListener("abort",close,{once:true})
  return {runStage,hint,stop,close,
    status:()=>({...runner.status(),efficiency:journal.metrics(),planning:!!draft&&!draft.ready}),
    pause(){invalidate();return runner.pause()},resume:()=>runner.resume(),
    reviewed:id=>runner.reviewed(id),resetVisual(){encoder?.clear();forceFull=true},
    records:()=>journal.rows(),clearHistory(){journal.clear();runner.clearHistory()}}
}


// A caller-owned SDK session, not an implicit grant from a Host tool.
export async function windowSession({visual=false,...options}){
  const {signal}=options
  const source=await windowSource(options)
  try{
    const session=taskSession({source,signal,visual})
    const close=async()=>{const done=session.close();await Promise.all([done,source.close()])}
    const capture=()=>{
      const {phase}=session.status()
      if(phase!=="idle"&&phase!=="review-required")throw Error("Wait for the active stage")
      return readOnce(source,()=>source.capture(source.signal))
    }
    return {...session,capture,close}
  }catch(e){await source.close();throw e}
}
