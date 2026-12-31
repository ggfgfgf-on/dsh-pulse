import {execFile} from "node:child_process"
import {existsSync,readdirSync} from "node:fs"
import {createRequire} from "node:module"
import {isAbsolute,join} from "node:path"
import {tmpdir} from "node:os"
import {promisify} from "node:util"
import {inspectPack} from "./runtime/pack.mjs"

const resolve=createRequire(import.meta.url).resolve
const run=promisify(execFile)
const libs=["@deepseek-ai/schemastery","zod","quickjs-emscripten-core","@jitl/quickjs-wasmfile-release-sync","playwright-core"]
function service(ctx,name){try{return ctx.get?.(name)}catch{return undefined}}

// Probe the same Python environment as the optional sampler, without importing models or installing anything.
async function pythonModules(python,signal){
  if(python!=="python"&&!isAbsolute(python))return "PULSE_MODEL_PYTHON 必须为绝对路径"
  try{
    const snippet="from importlib.util import find_spec; import sys; print(str(sys.version_info.major)+'.'+str(sys.version_info.minor),int(find_spec('numpy')!=None),int(find_spec('torch')!=None),int(find_spec('cv2')!=None))"
    const {stdout}=await run(python,["-I","-B","-c",snippet],{cwd:tmpdir(),windowsHide:true,timeout:3500,maxBuffer:4096,signal})
    const [version,np,torch,cv]=stdout.trim().split(/\s+/u)
    if(!/^3[.]\d+$/u.test(version))return "未识别 Python 3"
    return {version,np:np==="1",torch:torch==="1",cv:cv==="1"}
  }catch{signal?.throwIfAborted();return "未找到可用的 Python 3 或检查超时"}
}

export async function dependencies(ctx,agent,signal,pack,screenProvider){
  const missing=libs.filter(n=>{try{resolve(n);return false}catch{return true}})
  const win=process.env.SystemRoot??"C:/Windows"
  const fx=join(win,"Microsoft.NET/Framework64/v4.0.30319")
  const speech=join(win,"Microsoft.NET/assembly/GAC_MSIL/System.Speech")
  const components=["csc.exe","WPF/UIAutomationClient.dll","WPF/UIAutomationTypes.dll","WPF/WindowsBase.dll"].filter(n=>!existsSync(join(fx,n)))
  let speechFound=false
  try{speechFound=readdirSync(speech).some(n=>n.startsWith("v4.0_4.0.0.0__")&&existsSync(join(speech,n,"System.Speech.dll")))}catch{}
  if(!speechFound)components.push("System.Speech")
  const services=["workspaceFiles","storageDomain","attachments"].filter(n=>!service(ctx,n))
  const ready=!!service(ctx,"llm")&&!!agent?.model?.current?.()
  const edge=[process.env.PROGRAMFILES,process.env["PROGRAMFILES(X86)"],process.env.LOCALAPPDATA].some(dir=>dir&&existsSync(join(dir,"Microsoft/Edge/Application/msedge.exe")))
  const python=process.env.PULSE_MODEL_PYTHON||"python"
  const [model,py]=await Promise.all([inspectPack(pack),pythonModules(python,signal)])
  const vision=python==="python"?py:await pythonModules("python",signal)
  const mods=(runtime,key,title)=>typeof runtime==="string"?runtime:
    `Python ${runtime.version}，NumPy ${runtime.np?"已找到":"未找到"}，${title} ${runtime[key]?"已找到":"未找到"}`
  return ["Pulse 依赖自检 · 不需要额外的屏幕插件",
    `基础：${process.platform}/${process.arch} · Node ${process.versions.node}（需 Windows x64、Node 22+） · DSH 命令和工具已挂载`,
    `面板：${components.length?"缺少 "+components.join("、"):"已找到 .NET Framework 编译器、UI Automation 和语音组件"}`,
    `随包运行库：${missing.length?"未找到 "+missing.join("、"):"已找到配置库、Zod、QuickJS、WASM 和 Playwright Core"}`,
    `设置 → 屏幕共享：${screenProvider==="external"?"已有独立桌面工具，沿用其设置":"Pulse 内置 · /dsh-screen 查看等级"}`,
    `临时整屏与选窗：${services.length?"未检测到 DSH 服务 "+services.join("、"):"所需 DSH 服务已挂载"} · /pulse screen`,
    `模型规划：${ready?"有会话模型及 llm 服务":"请检查会话模型和 llm 服务"}（未发出请求）`,
    `独立浏览器（可选）：${edge?"已找到 Edge":"标准路径未找到 Edge"}`,
    `本地采样（可选）：模型包 ${model} · ${mods(py,"torch","PyTorch")}`,
    `图案找回（可选）：${mods(vision,"cv","OpenCV")}`,
    "本机预读不需要 Python。仅检查组件和服务，不截图、不运行推理。"].join("\n")
}
