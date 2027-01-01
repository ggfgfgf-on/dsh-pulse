// Trusted local binding only. The journal must correlate the original command
// with a revision. The independent read receives neither that command nor
// the expected value. A bare driver return or DOM click never qualifies.
export function bindFeedback(binding){
  if(binding===undefined)return null
  const {value,listen,read,waitMs=80,required=false,instance}=binding??{}
  if(typeof value!=="string"||!/^[a-zA-Z0-9_-]{1,40}$/.test(value)||
     instance!==undefined&&(typeof instance!=="string"||!/^[a-zA-Z0-9_-]{1,80}$/.test(instance))||
     !Number.isInteger(waitMs)||waitMs<10||waitMs>500||typeof required!=="boolean"||
     typeof listen!=="function"||typeof read!=="function")throw Error("invalid-feedback")
  let latest=0
  return {value,waitMs,required,arm(key,gesture,signal){
    const local=new AbortController(),live=AbortSignal.any([signal,local.signal])
    const ready=Promise.withResolvers(),veto=Promise.withResolvers()
    let sent=false,revision=0,conflict=false,available=true
    // The provider may bind an opaque object instance. Keep it out of
    // public receipts, and compare both the event and independent read.
    let observedInstance=instance
    function notify(event){
      if(live.aborted||!sent||event?.key!==key)return
      if(observedInstance!==undefined&&event.instance!==observedInstance||!Number.isSafeInteger(event.revision)||event.revision<=latest||event.value!==value||
         event.rejected===true||revision&&revision!==event.revision)conflict=true
      else{revision=event.revision;observedInstance=event.instance}
      if(conflict)veto.resolve()
      ready.resolve()
    }
    try{
      const setup=listen({key,gesture,signal:live},notify)
      if(setup===false)available=false
      // Registration is synchronous; use the signal for disposal.
      if(setup?.then){available=false;Promise.resolve(setup).catch(()=>{})}
    }catch{available=false}
    return {
      commit(){sent=true},
      get available(){return available&&!live.aborted},
      close(){local.abort()},
      async check(until,guard=false){
        if(!available||live.aborted)return
        if(conflict)return {conflict:true}
        // Collection begins at dispatch, but the independent evidence window
        // starts only AFTER delivery/release. Never borrow a prior image tick.
        const now=performance.now(),deadline=Math.min(until,now+waitMs)
        if(guard&&deadline<now+waitMs)return
        const budget=deadline-now
        if(budget<=0)return
        const cancel=()=>ready.resolve()
        live.addEventListener("abort",cancel,{once:true})
        const timer=setTimeout(()=>local.abort(),Math.ceil(budget))
        try{
          await ready.promise
          if(conflict)return {conflict:true}
          if(live.aborted||!revision||performance.now()>=deadline)return
          const interrupted=Promise.withResolvers()
          live.addEventListener("abort",()=>interrupted.resolve(),{once:true})
          const actual=await Promise.race([read({signal:live}),interrupted.promise])
          if(conflict)return {conflict:true}
          if(live.aborted||performance.now()>=deadline||actual==null)return
          if(actual.instance!==observedInstance||actual.rejected===true||actual.key!==key||actual.revision!==revision||actual.value!==value)return {conflict:true}
          // In a guarded chain, an early affirmative can be followed by a
          // same-operation veto. Hold the gate through the declared window.
          if(guard){
            clearTimeout(timer)
            let close
            try{
              const end=new Promise(resolve=>{close=setTimeout(resolve,Math.ceil(deadline-performance.now()))})
              await Promise.race([end,veto.promise,interrupted.promise])
            }finally{clearTimeout(close)}
            if(conflict)return {conflict:true}
            if(live.aborted||performance.now()>=until)return
          }
          latest=revision;return {revision,value}
        }catch{return conflict?{conflict:true}:undefined}
        finally{clearTimeout(timer);live.removeEventListener("abort",cancel)}
      }
    }
  }}
}
