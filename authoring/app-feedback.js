// Trusted local binding only. The journal must correlate the original command
// with a revision. The independent read receives neither that command nor
// the expected value. A bare driver return or DOM click never qualifies.
export function bindFeedback(binding){
  if(binding===undefined)return null
  const {value,listen,read,waitMs=80,required=false}=binding??{}
  if(typeof value!=="string"||!/^[a-zA-Z0-9_-]{1,40}$/.test(value)||
     !Number.isInteger(waitMs)||waitMs<10||waitMs>500||typeof required!=="boolean"||
     typeof listen!=="function"||typeof read!=="function")throw Error("invalid-feedback")
  let latest=0
  return {value,waitMs,required,arm(key,gesture,signal){
    const local=new AbortController(),live=AbortSignal.any([signal,local.signal])
    const ready=Promise.withResolvers()
    let sent=false,revision=0,conflict=false,available=true
    function notify(event){
      if(live.aborted||!sent||event?.key!==key)return
      if(!Number.isSafeInteger(event.revision)||event.revision<=latest||event.value!==value||
         event.rejected===true||revision&&revision!==event.revision)conflict=true
      else revision=event.revision
      ready.resolve()
    }
    try{
      const setup=listen({key,gesture,signal:live},notify)
      // Registration is synchronous; use the signal for disposal.
      if(setup?.then){available=false;Promise.resolve(setup).catch(()=>{})}
    }catch{available=false}
    return {
      commit(){sent=true},
      close(){local.abort()},
      async check(until){
        if(!available||live.aborted)return
        if(conflict)return {conflict:true}
        // Collection begins at dispatch, but the independent evidence window
        // starts only AFTER delivery/release. Never borrow a prior image tick.
        const deadline=Math.min(until,performance.now()+waitMs)
        const budget=deadline-performance.now()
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
          if(actual.rejected===true||actual.key!==key||actual.revision!==revision||actual.value!==value)return {conflict:true}
          latest=revision;return {revision,value}
        }catch{return conflict?{conflict:true}:undefined}
        finally{clearTimeout(timer);live.removeEventListener("abort",cancel)}
      }
    }
  }}
}
