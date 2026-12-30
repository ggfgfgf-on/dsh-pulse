import {PixelCompiler} from "../bridge.js"
export {sharedPixels,publishPixels} from "./program-shared.js"
import {pageBudget,programNumber} from "./program-budget.js"
import {clipOf,runStream,reviewStreams,withLease} from "./program-browser.js"
import {checkPrograms} from "./program.js"
import {yieldSuffix} from "./program-outcomes.js"
import {stageLedger} from "./program-recovery.js"
import {cadenceCoach} from "./program-cadence.js"

const sourcePages=new WeakMap(),runningPages=new WeakSet()

// Bind a caller-owned page to a fixed viewport region. A browser integration
// supplies its own approval and lifetime. Only screen pixels enter the machine.
export function pageSource(page,{clip,signal,gestures=[],limit=0,label="Browser",check,approve,subscribe,lookahead=true,pairedReview=false,streamReview=false,leaseMs,calibrationImages=8}={}){
  const rect=clipOf(clip),viewport=page.viewportSize()
  if(leaseMs!==undefined&&(!Number.isSafeInteger(leaseMs)||leaseMs<1||leaseMs>programNumber))throw Error("Invalid browser lease")
  if(!Number.isSafeInteger(calibrationImages)||calibrationImages<0||calibrationImages>programNumber)throw Error("Invalid image grant")
  const deadline=leaseMs===undefined?undefined:performance.now()+leaseMs
  if(typeof streamReview!=="boolean"||streamReview&&!subscribe||typeof pairedReview!=="boolean"||typeof lookahead!=="boolean"||!viewport||!Number.isSafeInteger(limit)||limit<0||limit>programNumber||!Array.isArray(gestures)||!gestures.every(g=>["tap","move"].includes(g))||
     subscribe!==undefined&&typeof subscribe!=="function"||!(signal instanceof AbortSignal)||typeof check!=="function"||limit>0&&typeof approve!=="function"||
     rect.x+rect.width>viewport.width||rect.y+rect.height>viewport.height)throw Error("Invalid browser binding")
  const stop=new AbortController(),life=AbortSignal.any([signal,stop.signal]);life.throwIfAborted()
  const timer=leaseMs===undefined?null:setTimeout(()=>detach(),leaseMs);timer?.unref?.()
  const detach=()=>{clearTimeout(timer);stop.abort();page.off("close",detach);page.off("crash",detach);signal.removeEventListener("abort",detach)}
  page.on("close",detach);page.on("crash",detach);signal.addEventListener("abort",detach,{once:true})
  // Runtime keys are monotonic within one attempt, including across pages.
  // Retain one high-water mark per attempt, never a growing per-frame log.
  let attempt,highest=0,reviewing=false,grant
  let consumed=0,busy=false,approved=0,rights=[]
  function valid(active){
    active.throwIfAborted();life.throwIfAborted();const v=page.viewportSize()
    if(deadline!==undefined&&performance.now()>=deadline||page.isClosed()||v?.width!==viewport.width||v?.height!==viewport.height||check()!==true){detach();throw Error("page-changed")}
  }
  async function acquire(active,clip,budget){
    valid(active)
    try{
      const data=await page.screenshot({clip,type:"png",scale:"css",timeout:budget??3000})
      valid(active);return data
    }catch(e){
      // A speculative timeout is a miss, never a usable picture. A page
      // change, cancellation or failure of a required read still stops us.
      valid(active)
      if(budget!==undefined&&e?.name==="TimeoutError")return null
      throw e
    }
  }
  const buttons=Object.freeze([...new Set(gestures)])
  const source=Object.freeze({clip:rect,expires:deadline,calibrationImages,signal:life,gestures:buttons,limit,label,close:detach,pairedReview,streamReview,lookahead:lookahead&&!subscribe,
    subscribe:subscribe?(push,active)=>{
      valid(active)
      return subscribe(frame=>{
        if(active.aborted)return false
        try{valid(active)}catch{detach();return false}
        return push(frame)
      },active,rect)
    }:undefined,
    async capture(active){return acquire(active,rect)},
    async captureAhead(active,ms){return acquire(active,rect,Math.max(1,Math.min(72,Math.floor(ms))))},
    async captureRegion(area,active){
      const r=clipOf(area)
      if(r.x+r.width>rect.width||r.y+r.height>rect.height)throw Error("out-of-zone")
      return acquire(active,{x:rect.x+r.x,y:rect.y+r.y,width:r.width,height:r.height})
    },
    async review(request,active){
      valid(active)
      if(busy||reviewing||grant&&!grant.aborted)return false
      reviewing=true;approved=0;rights=[]
      try{
        if(!Number.isSafeInteger(request.limit)||request.limit<0||request.limit>limit-consumed)return false
        const grants=structuredClone(request.stages.flatMap(s=>s.effects))
        if(request.limit&&await approve(structuredClone(request),active)!==true)return false
        valid(active);grant=active;attempt=undefined;highest=0;approved=request.limit;rights=grants;return true
      }finally{reviewing=false}
    },
    async input({key,x,y,gesture,hold,expires,paired=false,focus},active){
      valid(active)
      const held=Number.isInteger(hold)&&hold>=0&&hold<=1500
      if(paired&&(!pairedReview||!focus||gesture!=="tap"||hold!==0))throw Error("pair-scope")
      const serial=typeof key==="string"&&/^([0-9a-f-]{36}):([1-9][0-9]{0,9})$/.exec(key)
      const duplicate=!serial||attempt!==undefined&&serial[1]!==attempt||Number(serial[2])<=highest
      if(!grant||grant.aborted||!held||approved<=0||!buttons.includes(gesture)||busy||duplicate||consumed>=limit||!Number.isFinite(expires)||performance.now()>=expires||
        !Number.isInteger(x)||!Number.isInteger(y)||x<rect.x||y<rect.y||x>=rect.x+rect.width||y>=rect.y+rect.height)throw Error("scope")
      if(!rights.some(({action,region:[l,t,r,b],hold:ms,paired:pairOK,focus:expected})=>action===gesture&&hold===ms&&
          (expected??null)===(focus??null)&&(!paired||pairOK)&&
          x-rect.x>=Math.floor(l*rect.width/1000)&&x-rect.x<Math.ceil(r*rect.width/1000)&&
          y-rect.y>=Math.floor(t*rect.height/1000)&&y-rect.y<Math.ceil(b*rect.height/1000)))throw Error("out-of-zone")
      busy=true;approved--;consumed++
      attempt=serial[1];highest=Number(serial[2])
      try{
        await page.mouse.move(x,y);valid(active);if(performance.now()>=expires)throw Error("stale")
        if(gesture==="tap"){
          try{
            await page.mouse.down();valid(active)
            if(hold){
              await new Promise(resolve=>{
                let timer;const done=()=>{clearTimeout(timer);active.removeEventListener("abort",done);life.removeEventListener("abort",done);resolve()}
                active.addEventListener("abort",done,{once:true});life.addEventListener("abort",done,{once:true});timer=setTimeout(done,hold)
              })
            }
          }finally{await page.mouse.up()}
        }
        valid(active);return {key,applied:true}
      }finally{busy=false}
    }
  })
  sourcePages.set(source,page);return source
}

export function browserRunner(){
  const owners=new WeakMap();let ownerNumber=0
  const compiler=new PixelCompiler(),coach=cadenceCoach();let active,closing=false,outstanding,settled,preparing
  return {
    async prepare(signal){
      if(closing||!(signal instanceof AbortSignal))throw Error("Closed or missing signal")
      signal.throwIfAborted()
      if(!preparing)preparing=compiler.prepare(signal).finally(()=>{preparing=null})
      const value=await preparing;signal.throwIfAborted();return value
    },
    clearHistory(){coach.clear()},
    async run({sources,stages,signal,progress,tune=false}){
      if(active||closing||outstanding||!(signal instanceof AbortSignal))throw Error("Busy or missing signal")
      settled=Promise.withResolvers()
      const cancel=active=new AbortController(),held=[];const life=AbortSignal.any([signal,cancel.signal])
      try{
        const parts=structuredClone(stages),ports=Array.from(sources)
        if(parts.some(p=>Object.keys(p).some(k=>!["slot","program","carry"].includes(k))))throw Error("Unknown stage fields")
        const checked=checkPrograms(parts);if(!checked.ok)return checked
        if(!ports.length||ports.length>6||new Set(ports).size!==ports.length)throw Error("Invalid source group")
        const pages=new Set(ports.map(p=>sourcePages.get(p)??p))
        if([...pages].some(p=>runningPages.has(p)))throw Error("Page already in use")
        for(const p of pages){runningPages.add(p);held.push(p)}
        const groupSignal=AbortSignal.any([life,...ports.map(p=>p.signal)])
        pageBudget(parts,ports)
        const original=parts.length===1?parts[0].program:null
        const port=original&&ports[parts[0].slot]
        const owner=port&&(sourcePages.get(port)??port)
        if(owner&&!owners.has(owner))owners.set(owner,++ownerNumber)
        const binding=port?[owners.get(owner),port.label,port.clip,!!port.subscribe,!!port.lookahead]:null
        const cadence=binding?coach.suggest(original,binding):null
        if(tune===true&&cadence?.eligible){
          parts[0].program={...original,tick:cadence.suggestedTick}
          const tuned=checkPrograms(parts);if(!tuned.ok)return tuned
        }
        const plan=reviewStreams(parts,ports)
        for(const row of plan){groupSignal.throwIfAborted();if(await withLease(groupSignal,()=>ports[row.slot].review(structuredClone(row),groupSignal))!==true)return {reason:"declined",attempted:0,dispatched:false}}
        groupSignal.throwIfAborted();pageBudget(parts,ports)
        const result=await runStream({parts,ports,compiler,signal:groupSignal,verify:async s=>s.throwIfAborted(),valid:()=>active===cancel,progress})
        if(binding&&(result.pending||!result.observedComplete)){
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
        if(result.pending)outstanding=result.reviewId=crypto.randomUUID()
        return result
      }finally{cancel.abort();for(const page of held)runningPages.delete(page);active=null;settled.resolve()}
    },
    reviewed(id){if(!outstanding||id!==outstanding)return false;outstanding=null;return true},
    stop(){active?.abort()},
    async close(){closing=true;active?.abort();coach.clear();await Promise.allSettled([settled?.promise,preparing]);await compiler.close()}
  }
}
