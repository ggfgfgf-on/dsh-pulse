import { spawn, execFile } from "node:child_process"
import { promisify } from "node:util"
import { mkdtemp, readdir, rm, access } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createInterface } from "node:readline"

const root = fileURLToPath(new URL("../../dsh-pulse-github/native/", import.meta.url))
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
  const refs = [join(gac,version,"System.Speech.dll"), ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(fx,"WPF",n+".dll")),"System.Web.Extensions.dll","System.Drawing.dll","System.Windows.Forms.dll"]
  try {
    const args = ["/nologo","/optimize+","/platform:x64","/codepage:65001","/out:"+exe,...refs.map(p=>"/r:"+p),... ["Servo.cs","WarmRead.cs","Vision.cs","Window.cs","RecordPreview.cs","GridPreview.cs","Studio.cs","Storyboard.cs","Follow.cs","FastColors.cs","PreviewPace.cs","FlashCamera.cs","FlashRun.cs","StagingRead.cs","PatchDelta.cs","TextureGuard.cs","Exemplar.cs"].map(n=>join(root,n))]
    if (fixture) args.push(join(root,"../test/WindowCheck.cs"))
    if (fixture === "--record-check" || fixture === "--grid-check") {
      const entry=fixture === "--grid-check" ? "GridCheck" : "RecordCheck"
      args.push("/main:"+entry, join(root,"../test/"+entry+".cs"), "/r:System.Xaml.dll",
        ...["PresentationCore","PresentationFramework"].map(n=>"/r:"+join(fx,"WPF",n+".dll")))
    } else if (fixture === "--story-check") args.push("/main:StoryCheck",join(root,"../test/StoryCheck.cs"))
    else if (fixture === "--clock-check") args.push("/define:CLOCK_CHECK","/main:ClockCheck",join(root,"../test/ClockCheck.cs"))
    else if (fixture === "--advisor-check") args.push("/define:CLOCK_CHECK","/main:AdvisorCheck",join(root,"../test/AdvisorCheck.cs"))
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
    else if (fixture === "--event-trial") args.push("/main:EventTrial",fileURLToPath(new URL("./Canvas.cs",import.meta.url)))
    else if (fixture === "--flow") args.push("/main:FlowCheck",join(root,"../test/FlowCheck.cs"))
    else if (fixture === "--reaction") args.push("/main:ReactionCheck",join(root,"../test/ReactionCheck.cs"))
    else if (fixture) args.push("/main:WindowCheck")
    const extra=[]
    try{
      for(const name of ["System.Runtime","System.Runtime.InteropServices.WindowsRuntime"]){
        const assemblies=join(win,"Microsoft.NET/assembly/GAC_MSIL",name)
        const key=(await readdir(assemblies)).find(v=>v.startsWith("v4.0_4.0.0.0__"))
        if(!key)throw Error("Missing WinRT metadata")
        extra.push("/r:"+join(assemblies,key,name+".dll"))
      }
      for(const name of ["Foundation","Graphics","Storage","Globalization"]){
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

