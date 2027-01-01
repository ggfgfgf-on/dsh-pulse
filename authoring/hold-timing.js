// Privileged owner adapters only. Receipt times must come from one receiver
// clock. Only the difference is comparable to a local duration.
export function bindTiming(input){
  if(input===undefined)return null
  const {observe,execute,toleranceMs=24}=input??{}
  if((observe===undefined)===(execute===undefined)||typeof (observe??execute)!=="function"||
     !Number.isInteger(toleranceMs)||toleranceMs<0||toleranceMs>100)throw Error("invalid-hold-timing")
  const level=typeof execute==="function"?"executor":"receiver"
  return {observe,execute,plan:Object.freeze({level,toleranceMs})}
}

export function verifyDuration(timing,down,up,toleranceMs,elapsed){
  if(![down,up].every(v=>Number.isFinite(v)&&v>=0)||up<down||up-down>elapsed+2)throw Error("hold-unverified")
  timing.actualMs=Math.round((up-down)*100)/100
  const slack=Math.min(toleranceMs,timing.requestedMs/4)
  const match=Math.abs(up-down-timing.requestedMs)<=slack
  timing.status=match?"verified":"mismatch"
  if(!match)throw Error("hold-mismatch")
}

// One-shot local subscription. No navigation, page script or DOM access.
export function observePress(adapter,request,active){
  const scope=new AbortController(),signal=AbortSignal.any([scope.signal,active])
  const done=Promise.withResolvers()
  let releasing=false,armed=false,onDown,down,up,conflict=false
  function notify(event){
    if(!armed||signal.aborted||event?.key!==request.key)return
    const {phase,atMs}=event
    if(Number.isFinite(atMs)&&atMs>=0){
      if(phase==="down"&&down===undefined&&up===undefined){down=atMs;onDown();return}
      if(phase==="up"&&releasing&&down!==undefined&&up===undefined&&atMs>=down){up=atMs;done.resolve();return}
    }
    conflict=true;done.resolve()
  }
  try{
    const result=adapter.observe({...request,signal},notify)
    if(result?.then){Promise.resolve(result).catch(()=>{});throw Error("asynchronous-registration")}
    if(result===false)throw Error("unavailable")
  }catch{scope.abort();throw Error("hold-unverified")}
  return {
    arm(callback){onDown=callback;armed=true},
    releasing(){releasing=true},
    async verify(timing,finishBy,elapsed){
      let timer
      const stop=()=>done.resolve()
      try{
        if(!signal.aborted&&up===undefined){
          signal.addEventListener("abort",stop,{once:true})
          timer=setTimeout(stop,Math.max(0,Math.min(100,finishBy-performance.now())))
          await done.promise
        }
        if(signal.aborted||conflict||performance.now()>=finishBy)throw Error("hold-unverified")
        verifyDuration(timing,down,up,adapter.plan.toleranceMs,elapsed())
      }finally{clearTimeout(timer);signal.removeEventListener("abort",stop)}
    },
    close(){scope.abort()}
  }
}
