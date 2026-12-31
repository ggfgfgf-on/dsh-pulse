import {mkdir,stat} from "node:fs/promises"
import {spawn} from "node:child_process"
import {randomUUID} from "node:crypto"
import {fileURLToPath} from "node:url"
import {join,basename} from "node:path"
import {tmpdir} from "node:os"
import schema from "@deepseek-ai/schemastery"
import {z} from "zod"

// The desktop half of the author's dsh-mdl-screen extension. The four levels
// are profile settings, never inferred from a window lease or a model request.
export const levels=["off","share","control","full"]
export const Config=schema.object({screenMode:schema.union(levels).default("off").volatile()})
const labels={off:"关闭",share:"仅共享截图",control:"截图、鼠标和文本输入",full:"完整接管（含组合键）"}
const windowName=z.string().trim().min(1).max(160).regex(/^[^\p{Cc}]+$/u).optional()
const name=z.string().min(1).max(96).optional()
const specs={
  desktop_status:z.strictObject({}),
  desktop_screen:z.strictObject({window:windowName,output:name}),
  desktop_mouse:z.strictObject({window:windowName,x:z.number().int().min(-65535).max(65535),y:z.number().int().min(-65535).max(65535),
    click:z.enum(["none","left","right"]).optional(),scroll:z.number().int().min(-12000).max(12000).optional()}),
  desktop_type:z.strictObject({window:windowName,text:z.string().min(1).max(2000).refine(t=>t.isWellFormed()&&!t.includes("\0"))}),
  desktop_key:z.strictObject({window:windowName,combo:z.string().trim().min(1).max(256)})
}
const needed={desktop_status:"off",desktop_screen:"share",desktop_mouse:"control",desktop_type:"control",desktop_key:"full"}
const win={type:"string",description:"仅限唯一匹配的窗口标题片段。不指定时使用整屏或当前焦点。"}
const text={type:"string"},integer={type:"integer"}
const output={schema:text,render:(_,value)=>[{type:"text",text:value}]}
export function screenTools(call){
  const tool=(name,description,properties,required=[])=>({name,description,parameters:{type:"object",properties,required,additionalProperties:false},output,timeoutMs:20000,
    execute:(args,{signal}={})=>call(name,args,signal)})
  return [
    tool("desktop_status","查看当前屏幕共享档位和桌面范围，不截图。",{}),
    tool("desktop_screen","按需截图，需 share 或以上。默认全部显示器；可指定窗口。返回本机 PNG 路径。",{window:win,output:{...text,description:"可选文件名提示，不接受路径。"}}),
    tool("desktop_mouse","操作真实桌面，需 control 或 full。x,y 为相应截图的原像素；click 默认 none；scroll 正上负下，120 为一格。",{window:win,x:integer,y:integer,click:{type:"string",enum:["none","left","right"]},scroll:integer},["x","y"]),
    tool("desktop_type","真实桌面输入文字（含中文，最多 2000 个 UTF-16 单元），需 control 或 full。",{window:win,text},["text"]),
    tool("desktop_key","发送按键或组合键，仅 full。^=Ctrl %=Alt +=Shift #=Win，如 ^s、%{F4}、{ENTER}、alt+tab。",{window:win,combo:text},["combo"])
  ]
}

const keyMap={ENTER:13,TAB:9,ESC:27,ESCAPE:27,BACKSPACE:8,BS:8,DELETE:46,DEL:46,INSERT:45,HOME:36,END:35,PGUP:33,PAGEUP:33,PGDN:34,PAGEDOWN:34,UP:38,DOWN:40,LEFT:37,RIGHT:39,SPACE:32,PLUS:187,MINUS:189,COMMA:188,PERIOD:190,SLASH:191,SEMICOLON:186,BACKSLASH:220,PRINTSCREEN:44,PAUSE:19}
const modifiers={"^":17,"%":18,"+":16,"#":91,CTRL:17,CONTROL:17,ALT:18,SHIFT:16,WIN:91}
export function parseCombo(combo){
  const chords=combo.trim().toUpperCase().split(/\s+/u)
  if(chords.length>16)throw Error("一次最多 16 组按键。")
  return chords.map(chord=>{
    const codes=[]
    while(chord&&"^%+#".includes(chord[0])){codes.push(modifiers[chord[0]]);chord=chord.slice(1)}
    const parts=chord.split("+")
    const key=parts.pop().replace(/^\{([A-Z0-9]+)\}$/u,"$1")
    for(const part of parts)codes.push(modifiers[part])
    const code=/^[A-Z0-9]$/u.test(key)?key.charCodeAt(0):/^F(?:[1-9]|1[0-2])$/u.test(key)?111+Number(key.slice(1)):keyMap[key]
    if(!code||codes.some(c=>!c)||new Set(codes).size!==codes.length)throw Error("无法识别组合键，请使用 ^s、Alt+Tab 或 {ENTER} 等格式。")
    return [...codes,code]
  })
}

const script=fileURLToPath(new URL("./desktop.ps1",import.meta.url))
export async function windows(action,input,signal){
  if(process.platform!=="win32"||process.arch!=="x64")throw Error("屏幕工具需要 Windows x64 交互式桌面。")
  const payload={...input,action}
  if(action==="desktop_screen"){
    const dir=join(tmpdir(),"pulse-desktop")
    await mkdir(dir,{recursive:true})
    const stem=basename(input.output??"screen").replace(/\.png$/i,"").replace(/[^A-Za-z0-9_-]/g,"_").slice(0,48)
    payload.output=join(dir,`${stem}-${randomUUID()}.png`)
  }
  signal.throwIfAborted()
  // Pass window names, key codes and text as data. Nothing from the model enters a PS command line.
  const exe=join(process.env.SystemRoot??"C:/Windows","System32/WindowsPowerShell/v1.0/powershell.exe")
  const value=await new Promise((resolve,reject)=>{
    const child=spawn(exe,["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",script],
      {stdio:["pipe","pipe","pipe"],windowsHide:true,timeout:15500,signal})
    let answer=""
    child.stderr.resume()
    child.stdout.on("data",chunk=>{if(answer.length<1024)answer+=chunk.toString("ascii")})
    child.on("error",reject)
    child.on("close",code=>code===0?resolve(answer.trim()):reject(Error("桌面操作中断或目标不可用；请先核对现场，不要自动重试。")))
    child.stdin.on("error",()=>{})
    child.stdin.end(Buffer.from(JSON.stringify(payload),"utf8").toString("base64")+"\n")
  })
  signal.throwIfAborted()
  if(action==="desktop_screen"){
    if(value!=="saved"||!(await stat(payload.output)).size)throw Error("未生成有效截图。")
    return payload.output
  }
  return value
}

function externalProvider(ctx){
  if(Object.keys(specs).some(name=>ctx.tools.get?.(name)))return true
  const editor=ctx.get?.("configEditor")
  const entries=editor?.entries?.()??[]
  return entries.some(({options:o})=>o&&!o.disabled&&["@deepseek-ai/dsh-mdl-screen","@local/dsh-mdl-screen-readonly"].includes(o.name))
}

export function mountScreen(ctx,config,backend=windows){
  if(externalProvider(ctx))return "external"
  // Advertise the custom settings page only when Pulse owns the tools.
  ctx.inject(["settings"],scope=>scope.effect(()=>scope.settings.configure({auto:false},ctx.fiber)))
  const mode=()=>{const value=config.screenMode?.get?.()??config.screenMode;return levels.includes(value)?value:"off"}
  const allowed=action=>levels.indexOf(mode())>=levels.indexOf(needed[action])
  let current,disposed=false
  async function call(action,args,stop){
    const parsed=specs[action].safeParse(args)
    if(!parsed.success)throw Error("屏幕工具参数无效。")
    const input=parsed.data
    if(disposed||!allowed(action))throw Error(`当前屏幕访问模式：${mode()}。需用户在「设置 → 屏幕共享」选择 ${needed[action]} 或以上。`)
    if(action==="desktop_key"){input.chords=parseCombo(input.combo);delete input.combo}
    if(action==="desktop_status"){
      const size=await backend(action,{},stop??AbortSignal.timeout(5000)).catch(()=>null)
      return `屏幕访问模式：${mode()}（${labels[mode()]}）。${size?"整个桌面 "+size+"。":""}设置对本配置下的会话生效。`
    }
    if(current)throw Error("已有桌面请求，先等结果。")
    const job=current=new AbortController(),signal=stop?AbortSignal.any([job.signal,stop]):job.signal
    const revoke=()=>{if(disposed||!allowed(action))job.abort()}
    const timer=setInterval(revoke,40);timer.unref()
    try{
      revoke();signal.throwIfAborted()
      const result=await backend(action,input,signal)
      revoke();signal.throwIfAborted()
      if(action==="desktop_screen")return result
      if(result!=="sent")throw Error("桌面输入没有完整回执，请先核对现场。")
      return "已发送，请重新查看目标以核对结果。"
    }finally{clearInterval(timer);current=null}
  }
  ctx.effect(()=>()=>{disposed=true;current?.abort()})
  for(const tool of screenTools(call))ctx.effect(()=>ctx.tools.register(tool))
  ctx.effect(()=>ctx.commands.register({name:"dsh-screen",recordInput:false,
    description:"屏幕共享：off、share、control、full。无参数查状态，shot 单次截图。",
    input:{hint:"show | off | share | control | full | shot"},
    async handler({rawInput,signal}){
      try{
        const op=rawInput.trim().toLowerCase()
        if(op==="shot")return {kind:"success",text:await call("desktop_screen",{},signal)}
        if(op&&op!=="show"){
          if(!levels.includes(op))throw Error("用法：/dsh-screen off|share|control|full|show|shot")
          const entry=ctx.fiber?.entry,editor=ctx.get?.("configEditor")
          if(!entry||!editor)throw Error("此环境没有可用的 DSH 配置编辑器。")
          await editor.edit(entry,prior=>({...prior,screenMode:op}))
          if(mode()!==op)throw Error("设置未生效，请检查当前配置。")
        }
        return {kind:"success",text:await call("desktop_status",{},signal)}
      }catch(error){return {kind:"error",text:error.message}}
    }
  }))
  return "builtin"
}
