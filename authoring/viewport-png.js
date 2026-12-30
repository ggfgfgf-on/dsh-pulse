import {pngInfo} from "./program-frames.js"

// The owner explicitly opts into full-viewport PNGs. No commands that inspect
// document state, modify the page or subscribe to page events are issued.
export function viewportPng(page,viewport,valid,life){
  let session,opening,closed=false,inFlight=false,optimized=0,unavailable=0,preloads=0,expired=0,directPackets=0,cutoffs=0,lateDecodeAvoided=0
  const detach=client=>client?.detach().catch(()=>{})
  const close=()=>{
    if(closed)return
    closed=true;life.removeEventListener("abort",close)
    const client=session;session=null;void detach(client)
  }
  life.addEventListener("abort",close,{once:true})
  async function connect(){
    const client=await page.context().newCDPSession(page)
    if(closed||life.aborted){await detach(client);return null}
    session=client;return client
  }
  async function read(active,{packet=false,budget}={}){
    valid(active)
    if(closed)return null
    if(inFlight)throw Error("concurrent-viewport-read")
    inFlight=true;const began=performance.now()
    let timer,deadline,retiring,miss=false
    const retire=client=>{
      if(miss||closed||session!==client)return
      session=opening=null;miss=true;expired++;cutoffs++
      // A failed detach cannot be treated as successful cancellation.
      retiring=Promise.resolve().then(()=>client.detach()).then(()=>true,()=>false)
    }
    const late=()=>budget!==undefined&&performance.now()-began>=budget
    if(budget!==undefined)preloads++
    try{
      const task=(async()=>{
        const client=session??await (opening??=connect())
        valid(active);if(closed||!client)return null
        if(late()){expired++;return null}
        if(budget!==undefined){
          // Retire only the hook we opened. The caller waits for both the
          // original send and detach; a stale callback can never win a retry.
          const expire=()=>{
            const remaining=budget-(performance.now()-began)
            if(remaining>0){deadline=setTimeout(expire,Math.ceil(remaining));return}
            retire(client)
          }
          deadline=setTimeout(expire,Math.ceil(Math.max(1,budget-(performance.now()-began))))
        }
        const shot=await client.send("Page.captureScreenshot",{format:"png",optimizeForSpeed:true,
          fromSurface:true,captureBeyondViewport:false})
        clearTimeout(deadline);valid(active);if(closed||miss)return null
        if(late()){expired++;lateDecodeAvoided++;return null}
        if(typeof shot.data!=="string"||shot.data.length>5592408)throw Error("viewport-size")
        const bytes=Buffer.from(shot.data,"base64"),size=pngInfo(bytes)
        if(size.width!==viewport.width||size.height!==viewport.height)throw Error("viewport-size")
        return packet?Object.freeze({png:shot.data}):bytes
      })()
      const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("viewport-timeout")),3000)})
      const bytes=await Promise.race([task,timeout]);valid(active)
      if(!bytes)return null
      // The screenshot must settle before a fallback is started. A missed
      // speculative deadline never returns pixels or launches a second read.
      if(late()){expired++;return null}
      if(packet)directPackets++
      optimized++;return bytes
    }catch(e){
      valid(active)
      if(miss&&e?.message!=="viewport-timeout")return null
      unavailable++;close()
      if(e?.message==="viewport-timeout")throw e
      return null
    }finally{
      clearTimeout(timer);clearTimeout(deadline)
      try{
        if(retiring&&!closed){
          const shutdown=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("viewport-drain")),650)})
          try{
            const retired=await Promise.race([retiring,shutdown]);valid(active)
            if(!retired)throw Error("viewport-detach")
          }catch(error){close();throw error}
        }
      }finally{clearTimeout(timer);inFlight=false}
    }
  }
  return {read,available:()=>!closed,stats:()=>({optimized,unavailable,preloads,expired,directPackets,cutoffs,lateDecodeAvoided})}
}
