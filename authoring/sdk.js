import {clipOf} from "./program-browser.js"

export * from "./browser.js"
export {checkPrograms} from "./program.js"
export {opaquePixels} from "./frame-encoder.js"
export {pngInfo} from "./program-frames.js"
export {VisualTracks,RecoveryTracks} from "./visual-tracks.js"
export {sdkInfo} from "./sdk-info.js"
export {taskSession,localChoice,windowSession} from "./task-session.js"
export {verifiedTap} from "./verified-tap.js"
export {frameDelta,applyFrameDelta} from "./frame-delta.js"
export {summarizeStages} from "./stage-journal.js"

// Isolated, non-persistent context only. No navigation or page grant on launch.
export async function launchEdge({signal,viewport={width:1280,height:800},headless=true}={}){
  if(!(signal instanceof AbortSignal)||typeof headless!=="boolean")throw Error("Invalid Edge options")
  const {width,height}=clipOf({width:viewport.width,height:viewport.height,x:0,y:0})
  signal.throwIfAborted()
  const {chromium}=await import("playwright-core")
  signal.throwIfAborted()
  const browser=await chromium.launch({channel:"msedge",headless})
  let closing
  const close=()=>{
    signal.removeEventListener("abort",cancel)
    return closing??=browser.close()
  }
  const cancel=()=>{void close().catch(()=>{})}
  signal.addEventListener("abort",cancel,{once:true})
  try{
    signal.throwIfAborted()
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,acceptDownloads:false})
    const page=await context.newPage()
    signal.throwIfAborted()
    return {page,close}
  }catch(error){await close();throw error}
}
