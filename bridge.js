import { spawn, execFile } from "node:child_process"
import { promisify } from "node:util"
import { mkdtemp, readdir, rm, access } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createInterface } from "node:readline"

const root = fileURLToPath(new URL("./native/", import.meta.url))
const run = promisify(execFile)
export async function compile(fixture = false) {
  if (process.platform !== "win32") throw Error("Pulse 目前仅支持 Windows")
  const win = process.env.SystemRoot ?? "C:/Windows"
  const fx = join(win, "Microsoft.NET/Framework64/v4.0.30319")
  const gac = join(win,"Microsoft.NET/assembly/GAC_MSIL/System.Speech")
  const version = (await readdir(gac)).find(f=>f.startsWith("v4.0_4.0.0.0__"))
  if (!version) throw Error("需要 .NET Framework 4.8 System.Speech")
  const dir = await mkdtemp(join(tmpdir(),"dsh-pulse-"))
  const exe = join(dir,"Pulse.exe")
  const clear = () => rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100})
  const refs = [join(gac,version,"System.Speech.dll"), ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(fx,"WPF",n+".dll")),"System.Security.dll","System.IO.Compression.dll","System.Xml.Linq.dll","System.Web.Extensions.dll","System.Drawing.dll","System.Windows.Forms.dll"]
  try {
    const args = ["/nologo","/optimize+","/platform:x64","/codepage:65001","/out:"+exe,...refs.map(p=>"/r:"+p),... ["Servo.cs","WarmRead.cs","Vision.cs","Window.cs","RecordPreview.cs","GridPreview.cs","Studio.cs","ProcessClock.cs","FlowPlan.cs","FlowDesk.cs","FlowEvidence.cs","OfficeTextEvidence.cs","FlowStore.cs","FlowLocal.cs","FlowControls.cs","FlowRemainder.cs","FlowPages.cs","FlowWindows.cs","FlowRecovery.cs","FlowSaveAs.cs","FlowReceipts.cs","FlowList.cs","FlowBinding.cs","FlowFind.cs","FlowColumns.cs","FlowColumnPicker.cs","FlowVoice.cs","FlowCorrection.cs","FlowRowQueue.cs","FlowBatchState.cs","FlowGuideScan.cs","FlowGridSeek.cs","FlowScene.cs","FlowSceneLook.cs","FlowSceneBatch.cs","FlowCheckpoint.cs","CanvasTrigger.cs","CanvasSound.cs","ScopedInput.cs","CanvasDrag.cs","CanvasPursuit.cs","CanvasDrive.cs","CanvasSequenceDrive.cs","CanvasChoice.cs","FlowCanvas.cs","CanvasPatch.cs","CanvasRegions.cs","CanvasTimeline.cs",
      "ProgramCode.cs","ProgramMachine.cs","ProgramStream.cs","ProgramPixels.cs","ProgramFocus.cs","ProgramContinuity.cs","ProgramEnvironment.cs","ProgramMission.cs","ProgramCapture.cs","WindowReader.cs","ProgramSteering.cs","ProgramTimeline.cs","ProgramMotion.cs","ProgramFrames.cs","ProgramMetrics.cs","ProgramOverview.cs","ProgramWindows.cs","DesktopView.cs","ProgramSeries.cs","ProgramTracks.cs","ProgramSensors.cs","FlowProgram.cs",
      "FlowRoleMemory.cs","FlowSpeechGate.cs","FlowSteer.cs","FlowHandoff.cs","FlowRevision.cs","FlowSpeechPanel.cs","DuplexInput.cs","DuplexFilter.cs","VoiceFront.cs","FlowLesson.cs","FlowActions.cs","FlowDrift.cs","FlowMigration.cs","FlowChain.cs","FlowWeb.cs","FlowWebStage.cs","FlowWebAdvance.cs","FlowWebLesson.cs","FlowWebCoach.cs","InboxStore.cs","InboxForm.cs","FlowHybrid.cs","FlowRolePlan.cs","FlowRoleReview.cs","FlowLink.cs","FlowBusiness.cs","FlowData.cs","FlowBundle.cs","FlowTransfer.cs","FlowVault.cs","FlowSkills.cs","SheetReview.cs","Delivery.cs","DeliveryForm.cs","ReceiptHistory.cs","TurnGate.cs","Storyboard.cs","StoryOverview.cs","StorySequence.cs","Follow.cs","TrackEvidence.cs","FastColors.cs","PreviewPace.cs","FlashCamera.cs","FlashRun.cs","StagingRead.cs","PatchDelta.cs","TextureGuard.cs","Exemplar.cs"].map(n=>join(root,n))]
    args.push(join(root,"SessionWindow.cs"))
    args.push("/define:PULSE_LIVE_INPUT",join(root,"../authoring/sense/Wasapi.cs"))
    if (fixture) args.push(join(root,"../test/WindowCheck.cs"))
    if(fixture==="--window-session-check")args.push("/main:WindowSessionCheck",join(root,"../test/WindowSessionCheck.cs"))
    else if (fixture === "--record-check" || fixture === "--grid-check") {
      const entry=fixture === "--grid-check" ? "GridCheck" : "RecordCheck"
      args.push("/main:"+entry, join(root,"../test/"+entry+".cs"), "/r:System.Xaml.dll",
        ...["PresentationCore","PresentationFramework"].map(n=>"/r:"+join(fx,"WPF",n+".dll")))
    } else if (fixture === "--story-check") args.push("/main:StoryCheck",join(root,"../test/StoryCheck.cs"))
    else if (fixture === "--overview-check") args.push("/main:OverviewCheck",join(root,"../test/OverviewCheck.cs"))
    else if (fixture === "--action-window-check") args.push("/main:ActionWindowCheck",join(root,"../test/ActionWindowCheck.cs"))
    else if (fixture === "--clock-check") args.push("/define:CLOCK_CHECK","/main:ClockCheck",join(root,"../test/ClockCheck.cs"))
    else if (fixture === "--advisor-check") args.push("/define:CLOCK_CHECK","/main:AdvisorCheck",join(root,"../test/AdvisorCheck.cs"))
    else if (fixture === "--delivery-check") args.push("/r:Microsoft.CSharp.dll","/define:DELIVERY_CHECK","/main:DeliveryCheck",join(root,"../test/DeliveryCheck.cs"))
    else if (fixture === "--turn-check") args.push("/main:TurnCheck",join(root,"../test/TurnCheck.cs"))
    else if (fixture === "--adaptive-check") args.push("/define:CLOCK_CHECK","/main:AdaptiveCheck",join(root,"../test/AdaptiveCheck.cs"))
    else if (fixture === "--discovery-check") args.push("/define:CLOCK_CHECK","/main:DiscoveryCheck",join(root,"../test/DiscoveryCheck.cs"))
    else if (fixture === "--identity-check") args.push("/main:IdentityCheck",join(root,"../test/IdentityCheck.cs"))
    else if (fixture === "--motion-check") args.push("/main:MotionCheck",join(root,"../test/MotionCheck.cs"))
    else if (fixture === "--follow-check") args.push("/main:FollowCheck",join(root,"../test/FollowCheck.cs"))
    else if (fixture === "--raster-trial") args.push("/main:RasterTrial",join(root,"../test/RasterTrial.cs"))
    else if (fixture === "--search-trial") args.push("/main:SearchTrial",join(root,"../test/SearchTrial.cs"))
    else if (fixture === "--rate-trial") args.push("/main:RateTrial",join(root,"../test/RateTrial.cs"))
    else if (fixture === "--pace-trial") args.push("/main:PaceTrial",join(root,"../test/PaceTrial.cs"))
    else if (fixture === "--flash-trial") args.push("/main:FlashTrial",join(root,"../test/FlashTrial.cs"))
    else if (fixture === "--react-trial") args.push("/main:ReactTrial",join(root,"../test/ReactTrial.cs"))
    else if (fixture === "--integrity-trial") args.push("/main:IntegrityTrial",join(root,"../test/IntegrityTrial.cs"))
    else if (fixture === "--exemplar-trial") args.push("/main:ExampleTrial",join(root,"../test/ExampleTrial.cs"))
    else if (fixture === "--recovery-trial") args.push("/main:RecoveryTrial",join(root,"../test/RecoveryTrial.cs"))
    else if (fixture === "--budget-trial") args.push("/main:BudgetTrial",join(root,"../test/BudgetTrial.cs"))
    else if (fixture === "--policy-trial") args.push("/main:PolicyTrial",join(root,"../test/PolicyTrial.cs"))
    else if (fixture === "--context-trial") args.push("/main:ContextTrial",join(root,"../test/ContextTrial.cs"))
    else if (fixture === "--stage-trial") args.push("/main:StageTrial",join(root,"../test/StageTrial.cs"))
    else if (fixture === "--association-trial") args.push("/main:AssociationTrial",join(root,"../test/AssociationTrial.cs"))
    else if (fixture === "--track-trial") args.push("/main:TrackTrial",join(root,"../test/TrackTrial.cs"))
    else if (fixture === "--view-trial") args.push("/main:ViewTrial",join(root,"../test/ViewTrial.cs"))
    else if (fixture === "--scene-trial") args.push("/main:SceneTrial",join(root,"../test/SceneTrial.cs"))
    else if (fixture === "--event-trial") args.push("/main:EventTrial",join(root,"../test/EventTrial.cs"))
    else if (fixture === "--flow") args.push("/main:FlowCheck",join(root,"../test/FlowCheck.cs"))
    else if (fixture === "--fields") args.push("/main:FieldCheck",join(root,"../test/FieldCheck.cs"))
    else if (fixture === "--reaction") args.push("/main:ReactionCheck",join(root,"../test/ReactionCheck.cs"))
    else if (fixture === "--desktop-view-check") args.push("/main:DesktopViewCheck",join(root,"../test/DesktopViewCheck.cs"))
    else if (fixture) args.push("/main:WindowCheck")
    const extra=[]
    try{
      for(const name of ["System.Runtime","System.Runtime.InteropServices.WindowsRuntime"]){
        const assemblies=join(win,"Microsoft.NET/assembly/GAC_MSIL",name)
        const key=(await readdir(assemblies)).find(v=>v.startsWith("v4.0_4.0.0.0__"))
        if(!key)throw Error("Missing WinRT metadata")
        extra.push("/r:"+join(assemblies,key,name+".dll"))
      }
      for(const name of ["Foundation","Graphics","Storage","Globalization","Media"]){
        const path=join(win,"System32/WinMetadata/Windows."+name+".winmd")
        await access(path);extra.push("/r:"+path)
      }
      const winrt=join(fx,"System.Runtime.WindowsRuntime.dll")
      await access(winrt);extra.push("/r:"+winrt,"/define:WAKE_CAPTURE")
    }catch{extra.length=0}
    await run(join(fx,"csc.exe"),[...args,...extra],{cwd:dir,windowsHide:true,timeout:15000})
    return {exe, clear}
  } catch (e) { await clear(); throw Error(e.stdout || e.message) }
}

// Reuse a compiled helper, never a worker, its image, or a previous input grant.
export class PixelCompiler {
  #build;#users=0;#timer;#disposed=false;#retiring=Promise.resolve()
  prepare(signal){return this.#lease(null,null,signal)}
  start(mode,onEvent,signal){
    if(!["--program-frames","--program-stream"].includes(mode))throw Error("图像运行器不可用。")
    return this.#lease(mode,onEvent,signal)
  }
  async #lease(mode,onEvent,signal){
    if(this.#disposed)throw Error("图像运行器不可用。")
    signal?.throwIfAborted();clearTimeout(this.#timer);this.#users++
    const warm=!!this.#build,start=performance.now()
    const build=this.#build??=compile()
    let released=false
    const done=async()=>{
      if(released)return;released=true
      if(--this.#users)return
      if(this.#disposed){await this.#retire();return}
      this.#timer=setTimeout(()=>this.#retire(),60000);this.#timer.unref?.()
    }
    try{
      const {exe}=await build
      if(this.#disposed||signal?.aborted)throw Error("已停止。")
      if(!mode){await done();return {warm,prepareMs:Math.round(performance.now()-start)}}
      const worker=await launchPanel({exe,clear:done},mode,onEvent,signal)
      return {...worker,warm,startupMs:Math.round(performance.now()-start)}
    }catch(error){
      await build.catch(()=>{if(this.#build===build)this.#build=null})
      await done();throw error
    }
  }
  #retire(){
    if(this.#users||!this.#build)return this.#retiring
    const old=this.#build;this.#build=null
    this.#retiring=Promise.allSettled([this.#retiring,old.then(v=>v.clear())]).then(()=>{});return this.#retiring
  }
  async close(){this.#disposed=true;clearTimeout(this.#timer);await this.#retire()}
}

export async function launch(mode, onEvent, signal) {
  return launchPanel(await compile(),mode,onEvent,signal)
}

export async function launchPanel({exe,clear},mode,onEvent,signal){
  let child
  try {
    signal?.throwIfAborted()
    child = spawn(exe, [mode], {cwd:root, windowsHide:true, stdio:["pipe","pipe","pipe"]})
  } catch (err) { await clear(); throw err }
  const send = m => { if (child.stdin.writable) child.stdin.write(JSON.stringify(m)+"\n") }
  const ready = Promise.withResolvers()
  const close = () => { if (child.exitCode === null) child.kill() }
  const timer = setTimeout(()=>{ready.reject(Error("面板启动超时"));close()},12000)
  const reader = createInterface({input:child.stdout,crlfDelay:Infinity})
  let lastError = ""
  child.stderr.on("data", b=> {lastError = (lastError+b.toString()).slice(-900)})
  child.stdin.on("error", close)
  signal?.addEventListener("abort",close,{once:true})
  const finished = new Promise(res=>{
    child.once("error",e=>{ ready.reject(e) })
    child.once("close",code=>{
      clearTimeout(timer); reader.close(); signal?.removeEventListener("abort",close)
      ready.reject(Error(lastError||"面板在就绪前退出"))
      clear().then(()=>res(code),()=>res(-1))
    })
  })
  reader.on("line",line=>{
    try {
      const msg = JSON.parse(line.replace(/^\uFEFF/,""))
      if (msg.kind === "ready") {clearTimeout(timer); ready.resolve()}
      Promise.resolve(onEvent(msg,send)).catch(close)
    } catch { close() }
  })
  try { await ready.promise } catch (e) { close(); await finished; throw e }
  const writePacket=(header,bytes)=>{
    if((mode!=="--program-stream"&&mode!=="--program-frames")||!child.stdin.writable||signal?.aborted)throw Error("图像通道已关闭。")
    const h=JSON.stringify(header),length=Buffer.byteLength(h),size=bytes?.length??0
    if(length>128000||size>4194304)throw Error("画面或程序超限。")
    // One allocation for a receipt or small frame. Large payloads remain
    // separate and are owned until the worker requests its next image.
    const inline=length+size<=4096
    const packet=Buffer.allocUnsafe(8+length+(inline?size:0))
    packet.writeUInt32LE(length,0);packet.writeUInt32LE(size,4);packet.write(h,8,length,"utf8")
    if(inline){if(size)packet.set(bytes,8+length);child.stdin.write(packet);return}
    child.stdin.cork();try{child.stdin.write(packet);child.stdin.write(bytes)}finally{child.stdin.uncork()}
  }
  return {send,writePacket,finished,close,pid:child.pid}
}

export async function bench(mode="--bench") {
  if (!["--bench","--check","--fixture","--fields","--reaction"].includes(mode)) throw Error("Unknown test mode")
  const {exe,clear} = await compile(["--reaction","--fields"].includes(mode) ? mode : mode === "--fixture")
  try {
    const {stdout} = await run(exe,[mode],{cwd:root,windowsHide:true,timeout:mode === "--reaction" ? 60000 : 25000})
    return JSON.parse(stdout.replace(/^\uFEFF/,""))
  } finally { await clear() }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (["--bench","--check","--fixture","--fields","--reaction"].includes(process.argv[2])) console.log(JSON.stringify(await bench(process.argv[2]),null,2))
  else if (!process.argv[2]) {
    const app = await launch("--offline",()=>{})
    process.once("SIGINT",app.close)
    process.exitCode = await app.finished ?? 0
  } else { console.error("Use node bridge.js [--bench|--check|--fixture|--fields|--reaction], or node test/replay.js"); process.exitCode = 2 }
}
