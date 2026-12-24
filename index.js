import {readFileSync} from "node:fs"
import {deliverySession} from "./authoring/delivery-session.js"
const release="0.3.0-preview.11"
import {clockLink} from "./servo.js"
import { makePlanner } from "./planner.js"
import { launch, bench } from "./bridge.js"
import { launchSight, makeSightPlanner } from "./visual/host.js"
import { mountAuthoring } from "./authoring/tool.js"
import { PanelFeed } from "./authoring/panel-feed.js"
import { PanelBus } from "./authoring/sense/live.js"
import {previewAdvisor} from "./authoring/sense/advisors.js"
import {ModelClock,modelGuide,supportsMode} from "./authoring/runtime/clock.js"
import {policies} from "./authoring/runtime/modes.js"
const usesPixels=route=>policies[route]?.input==="rgb"
import { StorySession, storyTool } from "./authoring/story.js"
import { LiveFollow, followTool } from "./authoring/live-follow.js"
import {mountRules} from "./authoring/rules.js"

export const inject = ["commands", "tools"]
export const name = "pulse-local-loop"
// Per-panel counters only. Never retain audio, text, screenshots, window titles or control labels.
export function measurements(policy){
  const timings={first:[],preview:[]};let asks=0,starts=0,hits=0
  function sample(a,n){if(Number.isFinite(n)&&n>=0&&n<60000){a.push(n);if(a.length>128)a.shift()}}
  function summary(a){if(!a.length)return "—"; const x=[...a].sort((a,b)=>a-b);return [50,95].map(q=>x[Math.ceil(x.length*q/100)-1]).join("/")+" ms (n="+x.length+")"}
  return {
    record(m){
      if(m.kind==="ask")asks++
      if(m.kind==="latency")sample(timings.first,m.ms)
      if(m.kind==="prefetch-began")starts++
      if(m.kind==="verified"){sample(timings.preview,m.ms);if(m.reused)hits++}
    },
    describe(){return `策略 ${policy} · 模型请求 ${asks} · 预读启动 ${starts} / 复用 ${hits} · P50/P95 首完整指令 ${summary(timings.first)} · 已验证操作预览 ${summary(timings.preview)}`}
  }
}

export function apply(ctx) { return installPulse(ctx,launch) }

function previewGuidance(msg){
  const preview=msg.mode==="window"&&msg.binding
  switch(msg.stage){
    case "timer-fallback":return "高精度计时失效，已恢复普通预览。"
    case "review":return "等待核对。请在面板核实内容后确认，或按 Esc 放弃。"
    case "expired":return "当前指令已过期。需要时请重新下达。"
    case "error":return preview?"操作或读取出错，请查看面板并核实实际结果。":"预览已断开或读取失败，请重新选窗。"
    case "stale":return "旧计划失效，请重新读取并核对。"
    case "stopped":return preview?"任务已停止，窗口仍在预览。重新跟随前再点「仅预览所选窗口」。":"任务已停止。"
    case "applying":return "正在执行，请等待回执。"
    case "applied":case "done":return "本轮操作已返回，请核实实际结果。"
    case "planning":return "模型正在规划，可随时停止。"
    case "busy":case "reading":case "refresh":return "面板忙，等当前读取或操作返回后再继续。"
    default:return preview?"窗口预览中。输入 /pulse stats 查看采样建议。":"请在面板选窗并点「仅预览所选窗口」。"
  }
}

export function installPulse(ctx,openPanel,modelOptions) {
  let owner, disposed = false
  const delivery=deliverySession(openPanel)
  const cancelSkill = mountAuthoring(ctx)
  const rules=mountRules(ctx)
  const switchPanel = "当前面板不支持采样。请先 /pulse close，再 /pulse servo，选择并预览窗口，然后回到聊天框输入 /pulse story 看分镜，或 /pulse observe 只读变化比例。"
  const find = agent => owner && owner.agent === agent ? owner : null
  function control(agent, op) {
    const s = find(agent)
    const cancelled = (op === "stop" || op === "close") && cancelSkill(agent)
    const deliveryState=delivery.control(agent,op)
    if(deliveryState)return deliveryState
    if (!s && cancelled) return "已停止本会话观察，撤销未使用的来源和播报权限。"
    const detail=cancelSkill.describe(agent)
    if (!s && detail) return detail
    if (!s) return `Pulse ${release} · 此会话没有面板。/pulse 打开预览，/pulse handoff 比较工作簿，/pulse models 查看本地采样。`
    if (op === "stop" || op === "close") {
      const eventReceipt=s.follow?.eventReceipt()??""
      s.pendingRule?.abort()
      s.story?.drop()
      s.follow?.drop()
      s.bus?.invalidate()
      s.feed?.revoke()
      s.clock?.reset?.()
      s.planner.cancel()
      if (op === "close" || !s.app) { s.life.abort(); return eventReceipt+"已请求关闭面板" }
      s.app.send({kind:"stop"})
      if(s.model){
        const resume=s.model.snapshot().route?"重新点「仅预览所选窗口」可恢复所选路线。":"模型已停用，输入 /pulse model auto 可重新启用。"
        return eventReceipt+`已停止任务。${s.hasPreview?"窗口仍在预览。":""}麦克风${s.mic?"开":"关"}。${resume}/pulse close 关闭面板。`
      }
      return s.follow?eventReceipt+"已撤销跟随、短闪观察并发送本地停止信号。再次观察前请再点「仅预览所选窗口」。":"已发送本地停止信号"
    }
    const clock=s.clock?[s.clock.describe(s.story?.inspecting()),s.precise?"高精度唤醒":"普通唤醒"]:[]
    const panel=op==="stats"?(s.model?clock:[...clock,s.metrics.describe()]).join(" · "):s.model?`${s.status} · ${s.model.describe()}`:s.status
    const format=summary=>[panel,detail,s.story?.describe(),summary].filter(Boolean).join(" · ")
    return s.follow?s.follow.checkedSummary().then(format):format("")
  }
  async function open(agent,signal,policy,cadence,precise=false,cell,model) {
    if (disposed) throw Error("插件已卸载")
    if(delivery.busy)throw Error("请先在原会话关闭交接窗口。")
    if (owner) {
      if (!find(agent)) return "其他会话正在使用面板，请先在原会话关闭。"
      if (cadence && !owner.feed) throw Error(cadence==="fixed80"&&precise?"当前面板不支持快速查找。请先 /pulse close，再 /pulse uniform precise。":switchPanel)
      if (owner.visual !== (policy === "vision")) return `当前为${owner.visual?"纯视觉只读":"普通操控"}模式。请先 /pulse close 再打开另一种模式。`
      return owner.status
    }
    const life = new AbortController(), stop = ()=>life.abort()
    const s = {agent, life, visual:policy==="vision", metrics:measurements(policy), status:"正在准备本地面板"}
    owner = s
    const visual=policy==="vision"
    s.bus=new PanelBus();s.cadence=cadence;s.precise=precise;s.cell=cell
    const emit=msg=>{
      if(cadence!=="auto" && msg.kind==="line" && typeof msg.line==="string")s.clock?.fragment?.(msg.line+"\n")
      s.metrics.record(msg);s.app?.send(msg)
    }
    s.planner = visual ? makeSightPlanner(ctx,agent,emit) : makePlanner(ctx,agent,emit,18000,policy)
    const dispose = () => {
      const closed=Promise.all([s.model?.close(),s.story?.close(),s.follow?.close()]);s.bus.invalidate();s.feed?.revoke();s.planner.cancel();if(owner===s)owner=undefined
      return closed
    }
    try {
      signal?.throwIfAborted(); signal?.addEventListener("abort",stop,{once:true})
      if(cadence){
        s.feed=new PanelFeed()
        s.story=new StorySession(ctx,s,cancelSkill.motionReader)
        s.follow=new LiveFollow(ctx,s,cancelSkill.motionReader)
        const dispatch=msg=>s.app?.send(msg)
        if(cadence==="model"){
          s.clock=s.model=new ModelClock(dispatch,modelOptions)
          s.modelIntro=s.status=s.model.select(model.route,model.device)
        }else if(["auto","discover","predict"].includes(cadence))s.clock=previewAdvisor(cadence,dispatch,undefined,cell)
        else {
          const weights=JSON.parse(readFileSync(new URL("./servo-model.json",import.meta.url),"utf8"))
          s.clock=clockLink(cadence,weights[cadence],dispatch)
        }
      }
      const start=visual ? launchSight : openPanel
      s.app = await start(s.model?"--dsh-model":precise?"--dsh-precise":cadence?"--dsh-clock":"--dsh", msg=>{
        if (life.signal.aborted || owner!==s) return
        // Remove the opt-in thumbnail before any other subscriber sees preview telemetry.
        const rgb=msg.modelRgb;delete msg.modelRgb
        s.bus.event(msg)
        if(s.model&&msg.kind==="state"){
          if(msg.stage==="preview"&&msg.mode==="window")s.model.bind(s.bus.epoch)
          else if(msg.stage==="stopped"||msg.mode!=="window")s.model.cut(s.bus.epoch)
        }
        if(msg.kind==="state"&&msg.stage==="preview"&&s.bus.binding&&s.cadence==="fixed80"&&s.precise){
          s.app?.send({kind:"follow-picker",id:s.bus.epoch,source:"picker",learn:true})
        }
        s.follow?.event(msg)
        if(msg.kind?.startsWith("follow-"))return
        s.story?.event(msg)
        if(msg.kind?.startsWith("story-"))return
        s.feed?.event(msg)
        if(s.clock && (msg.kind==="observe" || msg.kind==="cut")){
          const advice=s.clock.receive(msg,rgb)
          if(cadence==="discover"&&msg.kind==="observe")s.story?.candidate(msg,advice)
        }
        if(msg.kind==="observe"){s.precise=!!msg.precise;return}
        s.metrics.record(msg.kind==="sight" ? {kind:"ask"} : msg)
        if(msg.kind==="state"){
          if(s.model){
            if(msg.stage==="timer-fallback")s.precise=false
            s.mic=!!msg.mic;s.hasPreview=msg.mode==="window"
            const selected=s.model.snapshot().route
            const current=!selected?"模型已卸载，固定预览。/pulse model auto 可重新启用。":
              !s.hasPreview?s.modelIntro:["ready","stopped"].includes(msg.stage)?"窗口仍在预览。模型采样暂停，重新点「仅预览所选窗口」恢复。":previewGuidance(msg)
            s.status=`${current} · 麦克风${s.mic?"开":"关"}`
          }else if(cadence==="auto"||cadence==="discover"||cadence==="predict"){
            if(msg.stage==="timer-fallback")s.precise=false
            const guidance=previewGuidance(msg)+(cadence==="discover"&&msg.stage==="preview"?" 变化前输入 /pulse story inspect 可复核外观。":"")
            s.status=`${cadence==="predict"?"局部变化预测":cadence==="discover"?"自动找格":"自动采样 · "+(cell?"第 "+cell+" 格":"中央四格")} · ${guidance} 本地语音识别${msg.mic?"已开":"已关"}`
          }else s.status="Pulse · "+String(msg.mode)+" · "+String(msg.stage)+" · 本地语音识别="+Boolean(msg.mic)
        }
        return s.planner.receive(msg)
      },life.signal)
      s.finished=s.app.finished.then(dispose)
      if (life.signal.aborted) return "已取消"
      if(s.model){
        s.app.send({kind:"model-intro",rgb:usesPixels(model.route)})
        return s.modelIntro
      }
      s.status = visual ? "纯视觉只读定位已就绪，无需文字或 UIA。列出窗口 → 选择 → 取画面 → 拖框跟踪图形。也可单次发图给视觉模型。仅预览。" :
        "["+policy+(cadence?" / "+cadence:"")+"] 本地面板已就绪；默认离线。先试「跟踪绿色」。操作窗口：列出窗口 → 选择并预览 → 读控件并选择 → 输入或开语音 → 确认。面板内 Esc 停止动作。"
      if (cadence) s.status += (precise?" 高精度唤醒已启用。":"")+" 如需只读观察，预览窗口后输入 /pulse observe 只读变化比例，或 /pulse listen app view 只读应用声音和亮度格。/pulse story 可记录接下来 2 秒，供模型回看拼图；加 track 查外观轨迹，加 detail 保存局部原像素，加 app 附应用声时序。移动或旋转图案可用 /pulse story motion。"
      if(["auto","discover"].includes(cadence)){
        const desc=cadence==="discover"?
          "自动找格适合约 115–300 ms 的循环横条或竖条，另有一处局部反馈。只建议下次预览时间；候选可能偶然对齐，不代表对象核实。":
          `自动采样关注${cell?"第 "+cell+" 格":"中央四格"}（4×4，从左到右、从上到下）。选反馈出现的格子，避开横条所在行或竖条所在列。适合约 115–300 ms 的循环。`
        s.status=`${desc}${precise?"已启用高精度唤醒。":""} 列出窗口 → 选择目标 → 仅预览所选窗口 → 回到聊天框输入 /pulse stats。无需读取控件、开麦或确认操作。`
        if(cadence==="discover")s.status+=" 变化前输入 /pulse story inspect，录完问我刚才的图案是否连续。"
      }
      if(cadence==="predict")s.status="局部变化预测：点击「仅预览所选窗口」。同一格至少四次规律变亮后预测下次采样；不稳定则按固定间隔。只调整预览时间，不能据此点击。"
      if(cadence){
        const high=cadence==="fixed80"&&precise?"拖框记复杂外观：/pulse learn badge view，/pulse patterns 查视图和跟随命令。多对象：/pulse follow scene 甲=完整编号 乙=完整编号，可选 records=来源名、pace=even，可追加 when=甲与乙持续靠近。同色多目标：/pulse follow tracks 红色方块 count=2。拖框后可用 /pulse learn badge 保存明暗轮廓，追加 detail 保存色差与边缘计数，/pulse patterns 查看。/pulse rules 查看版本命令。短闪：/pulse flash 红色圆形（默认帧事件）；局部直接读回示例：/pulse flash 红色圆形 source=direct area=0,0,700,1000（左侧 70%，省略 area 看整个客户区）。自动调速：/pulse follow fast 红色圆形 fps=auto（默认 4 秒）。固定 30 档用 fps=30。":"快速查找需先 /pulse close，再 /pulse uniform precise。"
        const follow="选窗并点「仅预览所选窗口」，在预览图拖框，回 DSH 聊天框输入 /pulse follow visual。默认 12 秒，只看图，不需要 UIA。也可不拖框，直接输入 /pulse follow find 蓝色方块、红色圆形，或 /pulse follow find 文字“保存”。"+high+"严格跟随 4 秒：/pulse follow 130,333,280,555。四边为客户区千分值，处理后长宽须为 20–250 像素。"
        s.status=cadence==="fixed80"?follow+" 支持记录的窗口可加 uia；/pulse stats 查采样，/pulse story motion 查历史。":s.status+" "+follow
      }
      return s.status
    } catch (e) {dispose(); throw e} finally {signal?.removeEventListener("abort",stop)}
  }
  ctx.on("agent/disposed",({agent})=>{ if (find(agent)) control(agent,"close");else delivery.control(agent,"close") })
  ctx.effect(()=>()=>delivery.dispose())
  ctx.effect(()=>()=>{
    disposed = true
    if (owner) { control(owner.agent,"close"); return owner.finished }
  })
  ctx.effect(()=>ctx.commands.register({
    name:"pulse", description:"Pulse · 窗口预览、模型采样与工作簿交接（Windows）", input:{hint:"open | handoff | version | models | model <auto|auto-rgb|名称> [cpu|cuda] | model off | vision | net | rule | serial | servo | liquid | uniform [precise] | discover [precise] | auto [cell=1..16] [precise] | recommend [speed|balanced|quiet] [context] | patterns | learn 名称 [detail|view] | forget 样本编号 | rules | react 规则版本 [api 来源名] [seconds=N] | flash 色形 [source=event|direct|rapid|auto|60] [area=左,上,右,下] [seconds=N] | prepare scene | follow scene 名称=视图编号[,备选] 名称=视图编号 [records=来源名] [pace=even] [seconds=4..12] [when=中文条件] | follow views 视图编号[,备选编号] [seconds=4..12] | follow tracks 红色方块 count=2 [fps=30|60] [seconds=4..12] | follow fast 色形 [fps=12|30|60|auto] [seconds=N] | follow find 描述 [seconds=N] | follow again [seconds=N] | follow visual [左,上,右,下] [seconds=N] | follow [uia] 左,上,右,下 | observe | story [track] [detail] [app] | story inspect | story motion [api 名称] | verify [dom 记录键 实例 角色 目标状态 | api 名称 [dom] [ordered]] | listen sources | listen dom [text] | listen api 名称 [text] [history] | listen app|mic|mix|view|text | listen mic pair=100 front=20 | voice | speak | stats | status | stop | close | bench"},
    async handler({agent,rawInput,signal}) {
      try {
        const op = rawInput.trim() || "open"
        if(op==="version")return {kind:"success",text:`Pulse ${release} · /pulse handoff 比较工作簿 · /pulse models 查看采样组件。`}
        if(op==="handoff"){
          if(disposed||owner)throw Error("请先在原会话 /pulse close 关闭预览面板。")
          return {kind:"success",text:await delivery.open(agent,signal)}
        }
        if(op.startsWith("handoff "))throw Error("只需输入 /pulse handoff，文件选择与确认在本机窗口完成。")
        if(op==="models"||op==="model")return {kind:"success",text:await modelGuide(modelOptions?.pack)}
        if(op.startsWith("model ")){
          const active=find(agent)
          if(op==="model off"){
            if(!active?.model)throw Error("本会话没有启用模型采样。输入 /pulse models 查看可用路线。")
            await active.model.off()
            active.app?.send({kind:"model-intro",off:true,rgb:false})
            active.status="本地模型已卸载。"
            return {kind:"success",text:"已卸载本地模型。后续预览按固定节拍运行；/pulse close 关闭面板。"}
          }
          const match=/^model ([a-z]+(?:-rgb)?)(?: (cpu|cuda))?$/.exec(op)
          if(!match||!supportsMode(match[1]))throw Error("用法：/pulse model auto 或 /pulse model auto-rgb cuda。输入 /pulse models 查看列表。")
          const route=match[1],device=match[2]??"cpu"
          if(owner&&!active)throw Error("其他会话正在使用面板，请先在原会话关闭。")
          if(active&&!active.model)throw Error("请先 /pulse close 关闭原面板，再输入 /pulse "+op+"。")
          if(active){
            const text=active.model.select(route,device);active.modelIntro=active.status=text
            active.app?.send({kind:"model-intro",rgb:usesPixels(route)})
            return {kind:"success",text}
          }
          return {kind:"success",text:await open(agent,signal,"rule","model",true,undefined,{route,device})}
        }
        if(op==="verify" || op.startsWith("verify ") || op==="voice" || op==="listen" || op.startsWith("listen ") || op.startsWith("speak ")) {
          return {kind:"success",text:await cancelSkill.command(op,find(agent),agent,signal)}
        }
        if(op==="prepare scene"){
          const s=find(agent)
          if(!s?.follow||!s.bus.binding||s.pendingRule)throw Error("请先 /pulse uniform precise 并完成选窗预览，等待上次请求结束。")
          const controller=s.pendingRule=new AbortController()
          try{return {kind:"success",text:await s.follow.prepareScene(AbortSignal.any([signal,s.life.signal,controller.signal].filter(Boolean)))}}
          finally{if(s.pendingRule===controller)s.pendingRule=null}
        }
        if(op==="learn"||op.startsWith("learn ")){
          const s=find(agent)
          const retry=/^learn [a-z][a-z0-9_-]{0,23}(?: view| detail)?$/.test(op)?op:op.endsWith(" view")?"learn badge view":"learn badge"
          if(!s?.follow||!s.bus.binding||op==="learn")throw Error(`请先 /pulse uniform precise 选窗预览，拖框后 20 秒内输入 /pulse ${retry}。`)
          if(s.pendingRule)throw Error("上次请求尚未结束。")
          const controller=s.pendingRule=new AbortController()
          try{return {kind:"success",text:await rules(op,agent,AbortSignal.any([signal,s.life.signal,controller.signal].filter(Boolean)),s.follow)}}
          catch(err){
            if(op.endsWith(" view")&&err instanceof Error&&err.message.includes("名称用小写"))
              throw Error("外观示范名须以小写英文字母开头，可加数字、下划线、短横线，最多 24 位。例如 /pulse learn icon_on view。场景内可另用中文称呼。")
            if(op.endsWith(" view")&&err instanceof Error&&/拖框|选区|纹理/.test(err.message)&&!err.message.includes(`/pulse ${retry}。`))
              throw Error(`${err.message} 重新拖框后请用 /pulse ${retry}。`)
            throw err
          }
          finally{if(s.pendingRule===controller)s.pendingRule=null}
        }
        if(op==="recommend"||op.startsWith("recommend ")||op==="rules"||op==="patterns"||op.startsWith("forget "))return {kind:"success",text:await rules(op,agent,signal)}
        if(op==="react"||op.startsWith("react ")||op==="follow views"||op.startsWith("follow views ")||op==="follow scene"||op.startsWith("follow scene ")){
          const session=find(agent),follow=session?.follow
          if(!follow||!session.bus.binding)throw Error("请先 /pulse uniform precise，选窗并点「仅预览所选窗口」。")
          if(session.pendingRule)throw Error("规则正在准备，请稍候或先 /pulse stop。")
          const epoch=session.bus.epoch,controller=session.pendingRule=new AbortController()
          const stop=AbortSignal.any([signal,session.life.signal,controller.signal].filter(Boolean))
          let pin
          try{
            pin=await rules(op,agent,stop);stop.throwIfAborted()
            if(session!==find(agent)||session.bus.epoch!==epoch||pin.signal.aborted)throw Error("窗口或规则已改变，请重新选择。")
            return {kind:"success",text:await follow.arm(op,stop,pin)}
          }catch(e){pin?.release();throw e}finally{if(session.pendingRule===controller)session.pendingRule=null}
        }
        if(op==="flash"||op.startsWith("flash ")||op==="follow"||op.startsWith("follow ")){
          const live=find(agent)?.follow
          if(!live)throw Error("请先用 /pulse uniform precise 打开采样面板，选窗并点「仅预览所选窗口」。若已有普通面板请先 /pulse close。")
          return {kind:"success",text:await live.arm(op,signal??new AbortController().signal)}
        }
        if (op === "story" || op.startsWith("story ")) {
          const story=find(agent)?.story
          if(!story&&op.startsWith("story motion"))throw Error("请先用 /pulse servo 选窗并预览，再输入 /pulse "+op+"。切换模式前先 /pulse close。")
          if(!story&&op==="story inspect")throw Error((find(agent)?"先 /pulse close，再":"请先")+"用 /pulse discover precise 自动找格，选窗并点「仅预览所选窗口」，变化前输入 /pulse story inspect。")
          if(!story)throw Error((find(agent)?"先 /pulse close，再":"请先")+"用 /pulse servo 选窗并预览，事件发生前回到聊天框输入 /pulse "+op+"。")
          s.follow?.clearWarm();return {kind:"success",text:await story.arm(signal??new AbortController().signal,op.split(/\s+/).slice(1))}
        }
        if (op === "observe") {
          const session=find(agent)
          if (session && !session.feed) throw Error(switchPanel)
          if (!session) throw Error("请先用 /pulse servo 打开采样面板，选择并预览窗口，再输入 /pulse observe。")
          await session.feed.allow(agent,cancelSkill.offer);session.follow?.clearWarm()
          return {kind:"success",text:"已为当前会话开放一次采样：仅画面变化比例和采集耗时，60 秒内可用，最多观察 3 秒。/pulse stop 可取消。"}
        }
        if (op==="vision") return {kind:"success",text:await open(agent,signal,"vision")}
        if(op==="auto"||op.startsWith("auto ")){
          const args=/^auto(?: cell=([1-9]|1[0-6]))?( precise)?$/.exec(op)
          if(!args)throw Error("用法：/pulse auto [cell=1..16] [precise]。4×4 按行编号，默认关注中央四格。例如 /pulse auto cell=10 precise。")
          const active=find(agent),cell=args[1]?Number(args[1]):undefined,precise=!!args[2]
          if(active&&(active.cadence!=="auto"||active.precise!==precise||active.cell!==cell))
            throw Error(`请先输入 /pulse close，再输入 /pulse ${op}。`)
          return {kind:"success",text:await open(agent,signal,"rule","auto",precise,cell)}
        }
        if(/^(?:duplex|periodic|event)(?: precise)?$/.test(op))return {kind:"error",text:"安装包不包含此研究模型。请使用 /pulse uniform precise 或 /pulse auto。"}
        const sampling=/^(servo|liquid|uniform|discover|predict)( precise)?$/.exec(op)
        if (sampling) {
          const active=find(agent),precise=!!sampling[2]
          const requested={servo:"adaptive",liquid:"liquid",uniform:"fixed80",discover:"discover",predict:"predict"}[sampling[1]]
          if(active&&(!active.feed||requested!==active.cadence||precise!==active.precise)){
            if(!active.feed&&requested==="fixed80"&&precise)throw Error("请先 /pulse close，再 /pulse uniform precise，选窗预览后可用 /pulse follow fast。")
            if(!active.feed&&requested!=="discover")throw Error(switchPanel)
            throw Error(`切换前先输入 /pulse close，关闭后再输入 /pulse ${op}。`)
          }
          return {kind:"success",text:await open(agent,signal,"rule",requested,precise)}
        }
        if (["open","net","rule","serial"].includes(op)) return {kind:"success",text:await open(agent,signal,op==="net"?"net":op==="serial"?"off":"rule")}
        if (op === "bench") return {kind:"success",text:"离线合成场景，非游戏成绩："+JSON.stringify(await bench())}
        if (["stats","stop","close","status"].includes(op)) return {kind:"success",text:await control(agent,op)}
        return {kind:"error",text:"用法：/pulse [handoff|version|models|model <auto|auto-rgb|名称> [cpu|cuda]|model off|recommend [speed|balanced|quiet] [context]|patterns|learn 名称 [detail|view]|forget 样本编号|rules|react 规则版本 [api 来源名] [seconds=N]|flash 色形 [source=event|direct|rapid|60|auto]|open|vision|net|rule|serial|servo|liquid|uniform|discover|predict [precise]|uniform precise|auto [cell=1..16] [precise]|follow visual [选区] [seconds=N]|follow [uia] 左,上,右,下|observe|story [track] [detail] [app]|story inspect|story motion [api 名称]|verify|listen|voice|speak|stats|status|stop|close|bench]"}
      } catch (err) {return {kind:"error",text:String(err.message).slice(0,850)}}
    }
  }))
  ctx.effect(()=>ctx.tools.register(storyTool(find)))
  ctx.effect(()=>ctx.tools.register(followTool(find)))
  ctx.effect(()=>ctx.tools.register({
    name:"pulse_control",description:"查看或关闭本会话 Pulse 面板或交接窗口；stop/close 也会取消本会话的技能试跑。不能授权或提交桌面操作。",
    parameters:{type:"object",additionalProperties:false,properties:{action:{type:"string",enum:["status","stats","stop","close"]}},required:["action"]},
    output:{schema:{type:"string"},render:(_,text)=>[{type:"text",text}]},
    async execute({action},{agent}) {
      if (!agent || !["status","stats","stop","close"].includes(action)) throw Error("需要当前会话和有效动作")
      return control(agent,action)
    }
  }))
}
