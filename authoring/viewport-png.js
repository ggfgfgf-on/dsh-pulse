import {pngInfo} from "./program-frames.js"

// The owner explicitly opts into full-viewport PNGs. No commands that inspect
// document state, modify the page or subscribe to page events are issued.
export function viewportPng(page,viewport,valid,life){
  let session,opening,closed=false,inFlight=false,optimized=0,unavailable=0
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
  async function read(active){
    valid(active)
    if(closed)return null
    if(inFlight)throw Error("concurrent-viewport-read")
    inFlight=true
    let timer
    try{
      const task=(async()=>{
        const client=session??await (opening??=connect())
        valid(active);if(closed||!client)return null
        const shot=await client.send("Page.captureScreenshot",{format:"png",optimizeForSpeed:true,
          fromSurface:true,captureBeyondViewport:false})
        valid(active);if(closed)return null
        if(typeof shot.data!=="string"||shot.data.length>5592408)throw Error("viewport-size")
        const bytes=Buffer.from(shot.data,"base64"),size=pngInfo(bytes)
        if(size.width!==viewport.width||size.height!==viewport.height)throw Error("viewport-size")
        return bytes
      })()
      const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("viewport-timeout")),3000)})
      const bytes=await Promise.race([task,timeout]);valid(active)
      if(bytes)optimized++
      return bytes
    }catch(e){
      valid(active);unavailable++;close()
      if(e?.message==="viewport-timeout")throw e
      return null
    }finally{clearTimeout(timer);inFlight=false}
  }
  return {read,stats:()=>({optimized,unavailable})}
}
