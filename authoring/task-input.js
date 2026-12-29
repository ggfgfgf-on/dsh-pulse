import {z} from "zod"
import {box} from "./task-canvas.js"
import {target} from "./task-world.js"

export const systemGestures=[
  "pointerTap","dropToB","pointerSecondary","pointerWheelUp","pointerWheelDown","pointerWheelLeft","pointerWheelRight","key:Ctrl+A",
  "key:Ctrl+C","key:Ctrl+V","key:Ctrl+X","key:Ctrl+Z","key:Ctrl+Y","key:Ctrl+F","key:Ctrl+S","key:Ctrl+P",
  "key:Ctrl+L","key:Ctrl+Home","key:Ctrl+End","key:Ctrl+ArrowLeft","key:Ctrl+ArrowRight","key:Ctrl+Tab","key:Ctrl+Shift+Tab","key:Ctrl+Shift+S",
  "key:Ctrl+Shift+Z","key:Ctrl+Shift+ArrowLeft","key:Ctrl+Shift+ArrowRight","key:Shift+ArrowLeft","key:Shift+ArrowRight","key:Shift+ArrowUp","key:Shift+ArrowDown","key:Shift+Tab",
  "key:Shift+Home","key:Shift+End","key:Alt+ArrowLeft","key:Alt+ArrowRight","key:Ctrl+B","key:Ctrl+D","key:Ctrl+E","key:Ctrl+G",
  "key:Ctrl+H","key:Ctrl+I","key:Ctrl+J","key:Ctrl+K","key:Ctrl+M","key:Ctrl+N","key:Ctrl+O","key:Ctrl+Q",
  "key:Ctrl+R","key:Ctrl+T","key:Ctrl+U","key:Ctrl+W","key:Ctrl+0","key:Ctrl+1","key:Ctrl+2","key:Ctrl+3",
  "key:Ctrl+4","key:Ctrl+5","key:Ctrl+6","key:Ctrl+7","key:Ctrl+8","key:Ctrl+9","key:Ctrl+ArrowUp","key:Ctrl+ArrowDown",
  "key:Ctrl+PageUp","key:Ctrl+PageDown","key:Ctrl+Space","key:Ctrl+Shift+A","key:Ctrl+Shift+B","key:Ctrl+Shift+C","key:Ctrl+Shift+D","key:Ctrl+Shift+E",
  "key:Ctrl+Shift+F","key:Ctrl+Shift+G","key:Ctrl+Shift+H","key:Ctrl+Shift+I","key:Ctrl+Shift+J","key:Ctrl+Shift+K","key:Ctrl+Shift+L","key:Ctrl+Shift+M",
  "key:Ctrl+Shift+N","key:Ctrl+Shift+O","key:Ctrl+Shift+P","key:Ctrl+Shift+Q","key:Ctrl+Shift+R","key:Ctrl+Shift+T","key:Ctrl+Shift+U","key:Ctrl+Shift+V",
  "key:Ctrl+Shift+W","key:Ctrl+Shift+X","key:Ctrl+Shift+Y","key:Ctrl+Shift+0","key:Ctrl+Shift+1","key:Ctrl+Shift+2","key:Ctrl+Shift+3","key:Ctrl+Shift+4",
  "key:Ctrl+Shift+5","key:Ctrl+Shift+6","key:Ctrl+Shift+7","key:Ctrl+Shift+8","key:Ctrl+Shift+9","key:Ctrl+Shift+ArrowUp","key:Ctrl+Shift+ArrowDown","key:Ctrl+Shift+Home",
  "key:Ctrl+Shift+End","key:Ctrl+Shift+PageUp","key:Ctrl+Shift+PageDown","key:Ctrl+Shift+Space","key:Shift+PageUp","key:Shift+PageDown","key:Enter","key:Tab",
  "key:Backspace","key:Insert","key:Delete","key:Home","key:End","key:PageUp","key:PageDown","key:Space",
  "key:ArrowUp","key:ArrowDown","key:ArrowLeft","key:ArrowRight","key:F1","key:F2","key:F3","key:F4",
  "key:F5","key:F6","key:F7","key:F8","key:F9","key:F10","key:F11","key:F12",
]
export const gestures=[...systemGestures,"followTap","tap","secondary","wheelUp","wheelDown","ArrowLeft","ArrowRight","ArrowUp","ArrowDown","PageUp","PageDown","Home","End","Space","drag","follow","Ctrl+A","Ctrl+Home","Ctrl+End"]
const branchNames=["tap","secondary","wheelUp","wheelDown","ArrowLeft","ArrowRight","ArrowUp","ArrowDown","PageUp","PageDown","Home","End","Space","pause"]
const branchGesture=z.enum(branchNames)
export const choices=z.array(z.strictObject({gesture:branchGesture,target:target.optional()})).min(2).max(3)
const branchPolicy=z.array(z.strictObject({gesture:branchGesture,label:z.string().min(1).max(64).optional(),primary:z.boolean().optional()})).min(2).max(3)
export function checkChoices(step){
  const list=step.choices;if(!list)return
  const t=step.trigger
  if(step.do!=="tap"||step.gesture||step.drive||step.pursuit||step.destination||step.when?.length||
     t?.mode!=="any"||list.length!==(t.zones?.length??0)+1)
    throw Error("choices 需要 2–3 个按编号一一对应的 any 信号区；手势写在各分支内，不另设默认手势、连续动作或 when。")
  if(step.target.label.length>64)throw Error("主标记请使用 mark 返回的原标签。")
  const refs=new Set(),actions=new Set(),labels=new Map()
  for(const {gesture,target:mark} of list){
    if(mark&&(gesture==="pause"||mark.role!=="canvas"||mark.slot!=="A"||!mark.ref||mark.aliases||mark.group||mark.label.length>64))
      throw Error("分支须用窗口 A 的完整标记，pause 不设目标。")
    const ref=mark?.ref??step.target.ref
    if(gesture!=="pause"){
      const label=(mark??step.target).label.normalize("NFKC").toLowerCase()
      if(labels.has(label)&&labels.get(label)!==ref)throw Error("请给不同分支标记取不同的名称，以便复核和接续。")
      labels.set(label,ref);refs.add(ref)
    }
    actions.add(gesture==="pause"?gesture:gesture+":"+ref)
  }
  if(!refs.has(step.target.ref)||actions.size<2)throw Error("至少一个分支使用主标记，且至少两种不同结果。")
}
export function chosenTarget(node){
  const list=node.step.choices;if(!list)return node.step.target
  const selected=list[(node.signal?.branch??0)-1]
  if(!selected||selected.gesture==="pause")throw Error("没有可复核的分支回执，请按原操作号人工核对。")
  return selected.target??node.step.target
}
const rgb=z.string().regex(/^#[a-fA-F0-9]{6}$/)
const fields={region:box,event:z.enum(["appear","disappear","change"]),color:rgb.optional(),
  vetoColor:rgb.optional(),percent:z.number().int().min(5).max(80).default(20)}
const ok=t=>(t.event==="change")===(t.color===undefined)&&(!t.vetoColor||t.vetoColor.toLowerCase()!==t.color?.toLowerCase())
const visual=z.strictObject(fields).refine(ok)
export const traceSignals=z.array(visual).min(1).max(12)
const sound=z.strictObject({thresholdDb:z.number().int().min(-50).max(-8).default(-24),
  joinMs:z.number().int().min(50).max(600).default(250)})
const withinMs=z.number().int().min(500).max(12000).default(5000)
const until=z.strictObject({event:fields.event,color:fields.color,vetoColor:fields.vetoColor,percent:fields.percent}).refine(ok)
const moveKeys=["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","PageUp","PageDown","Home","End","wheelUp","wheelDown"]
const navGesture=z.enum(moveKeys)
const dwell=z.number().int().min(200).max(2000)
const series=z.array(z.strictObject({gesture:navGesture,anchor:target.optional(),until,waitMs:dwell.default(900)})).min(2).max(16)
const seriesPolicy=z.array(z.strictObject({gesture:navGesture,anchor:z.string().min(1).max(64).optional(),event:fields.event,veto:z.boolean(),waitMs:dwell})).min(2).max(16)
export const drive=z.discriminatedUnion("mode",[
  z.strictObject({mode:z.literal("advance"),until,steps:z.number().int().min(2).max(24),maxMs:z.number().int().min(600).max(18000)}),
  z.strictObject({mode:z.literal("hold"),until,maxMs:z.number().int().min(150).max(2000)}),
  z.strictObject({mode:z.literal("sequence"),actions:series,maxMs:z.number().int().min(600).max(18000)})
])
export const driveShape=z.discriminatedUnion("mode",[
  z.strictObject({mode:z.enum(["advance","hold"]),event:fields.event,veto:z.boolean(),
    steps:z.number().int().min(1).max(24),maxMs:z.number().int().min(150).max(18000)}),
  z.strictObject({mode:z.literal("sequence"),label:z.string().min(1).max(64),actions:seriesPolicy,maxMs:z.number().int().min(600).max(18000)})
])
export function drivePolicy(s){
  const d=s.drive
  if(d?.mode==="sequence")return {mode:d.mode,maxMs:d.maxMs,label:s.target.label,
    actions:d.actions.map(a=>({gesture:a.gesture,...(a.anchor?{anchor:a.anchor.label}:{}),event:a.until.event,veto:!!a.until.vetoColor,waitMs:a.waitMs}))}
  return d?{mode:d.mode,event:d.until.event,veto:!!d.until.vetoColor,steps:d.steps??1,maxMs:d.maxMs}:undefined
}
export function checkDrive(s){
  if(!s.drive)return
  if(s.drive.mode==="sequence"){
    const anchors=new Map([[s.target.ref,s.target.label]])
    for(const [i,a] of s.drive.actions.entries()){
      const m=a.anchor;if(!m)continue
      if(!i||!m.ref||m.slot!=="A"||m.role!=="canvas"||m.group||m.aliases||m.label.length>64||m.ref===s.target.ref||
         s.trigger||!a.gesture.startsWith("wheel")||anchors.has(m.ref)&&anchors.get(m.ref)!==m.label)
        throw Error("首项用主标记。其他锚点仅用于后续滚轮，需完整且不同的 A 标记，不与 trigger 混用。")
      anchors.set(m.ref,m.label)
    }
    if(anchors.size>12||new Set(anchors.values()).size!==anchors.size)throw Error("最多 12 个标记，各自名称须不同。")
    if(s.do!=="tap"||s.gesture||s.destination||s.choices||s.pursuit||s.when?.length||s.target.label.length>64||
        s.drive.maxMs<200*s.drive.actions.length)
      throw Error(s.id+"：反馈序列首项用主标记，2–16 项各写 gesture 和 until；不传外层手势和 when，每项至少预留 200 毫秒。")
    return
  }
  const arrow=["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(s.gesture)
  const allowed=s.drive.mode==="hold"?["tap","Space"]:["PageUp","PageDown","wheelUp","wheelDown"]
  if(s.do!=="tap"||!s.gesture||!arrow&&!allowed.includes(s.gesture)||s.destination||s.pursuit||s.when?.length)
    throw Error(s.id+"：反馈步进仅用滚轮、方向或翻页键；按住仅用左键、方向或空格。请显式提供 gesture 和独立结果区，不与 when 混用。")
}

export const pursuit=z.strictObject({area:box,until:until.optional(),durationMs:z.number().int().min(400).max(5000).default(1800)})
export const trigger=z.union([
  z.strictObject({event:z.literal("sound"),sound,withinMs}),
  z.strictObject({...fields,withinMs,zones:z.array(visual).min(1).max(2).optional(),
    mode:z.enum(["all","any","sequence"]).default("all"),sound:sound.optional(),
    holdMs:z.number().int().min(0).max(1200).default(0),gapMs:z.number().int().min(80).max(4000).optional()})
    .refine(t=>ok(t)&&t.holdMs<t.withinMs&&(t.mode==="sequence"?!!t.zones?.length:t.gapMs===undefined))
])

// Preserve the required structure across recovery without storing box coordinates,
// actual colors or any audio. A weaker policy needs a new step id and review.
export function inputShape(step){
  const t=step.trigger
  if(!t)return undefined
  const zones=t.event==="sound"?[]:[t,...t.zones??[]]
  return {sound:!!t.sound,mode:t.mode??"all",events:zones.map(z=>z.event),veto:zones.map(z=>!!z.vetoColor),
    ...(step.choices?{branches:step.choices.map(({gesture,target})=>gesture==="pause"?{gesture}:
      {gesture,label:(target??step.target).label,primary:!target||target.ref===step.target.ref})}:{}),
    ...(t.holdMs?{holdMs:t.holdMs}:{}),...(t.mode==="sequence"?{gapMs:t.gapMs??1000}:{})}
}
export const hoverShape=z.strictObject({event:fields.event,veto:z.boolean(),durationMs:z.number().int().min(400).max(5000)})
export function hoverPolicy(s){
  const p=s.pursuit
  return p?.until?{event:p.until.event,veto:!!p.until.vetoColor,durationMs:p.durationMs}:undefined
}
export function retainInput(old,step){
  const stop=old.hoverStop??hoverPolicy(old.step),nextStop=hoverPolicy(step)
  if(stop&&(!nextStop||nextStop.event!==stop.event||stop.veto&&!nextStop.veto||nextStop.durationMs>stop.durationMs))
    throw Error("必须保留跟随的停止条件、禁止色及时限。更换策略须另用编号。")
  const oldBranches=(old.inputShape??inputShape(old.step))?.branches
  if(JSON.stringify(oldBranches)!==JSON.stringify(inputShape(step)?.branches))
    throw Error(step.id+"：请保留各分支的顺序、目标和手势。改为其他动作须另用编号。")
  const prior=old.driveShape??drivePolicy(old.step),drive=drivePolicy(step)
  if(prior?.mode==="sequence"&&(!drive?.actions||prior.label!==drive.label||prior.actions.length!==drive.actions.length||
     prior.actions.some((v,i)=>{
       const next=drive.actions[i]
       return next.anchor!==v.anchor||next.gesture!==v.gesture||next.event!==v.event||v.veto&&!next.veto||next.waitMs>v.waitMs
     })))throw Error(step.id+"：须保留序列锚点、各项手势、顺序和反馈类型，不得移除禁止色或延长等待。")
  if(!!prior!==!!drive||prior&&(prior.mode!==drive.mode||old.step.gesture!==step.gesture||prior.event!==drive.event||
     prior.veto&&!drive.veto||drive.steps>prior.steps||drive.maxMs>prior.maxMs))
    throw Error(step.id+"：请保留原反馈动作和停止约束；扩大时限、步数或换手势须另用编号。")
  const guard=old.inputShape??inputShape(old.step)
  if(!guard)return
  const next=inputShape(step)
  if(!next||guard.sound&&!next.sound||guard.mode!==next.mode||guard.events.length!==next.events.length||
     (guard.holdMs??0)>(next.holdMs??0)||guard.gapMs&&next.gapMs>guard.gapMs||
     guard.events.some((event,i)=>next.events[i]!==event||guard.veto[i]&&!next.veto[i]))
    throw Error(step.id+" 需保留原声画条件、组合方式及各区禁止色。改用不同条件请另建步骤。")
}
export const shapeSchema=z.strictObject({branches:branchPolicy.optional(),sound:z.boolean(),mode:z.enum(["all","any","sequence"]),
  holdMs:z.number().int().min(0).max(1200).optional(),gapMs:z.number().int().min(80).max(4000).optional(),
  events:z.array(fields.event).max(3),veto:z.array(z.boolean()).max(3)}).refine(x=>x.events.length===x.veto.length&&(!x.branches||x.mode==="any"&&x.events.length===x.branches.length&&
  x.branches.some(v=>v.primary)&&x.branches.every(v=>v.gesture==="pause"?v.primary===undefined&&!v.label:!!v.label&&v.primary!==undefined)))

const issues={
  "input-owner":"系统输入的目标或用户输入状态变化，先查原操作。",
  "branch-conflict":"多处信号同时命中或其他分支不明确，未选择动作。",
  "branch-switch":"已选分支消失或切换，停止本次提议。",
  "branch-pause":"命中停发分支，未发送输入。请先核对现场。",
  "branch-focus":"分支目标不在原键盘焦点。请先核对焦点，再修订。",
  "branch-target":"分支标记、归属或反馈区发生变化，请重新标记。",
  "drive-cycle":"反馈区域与本轮之前的画面重复，停止继续翻动。",
  "drive-gate":"这一项的反馈已提前出现、未满足或不再持续。后续动作已停。",
  "drive-stage":"本项等待反馈超时，余项未派发。先核对已尝试的动作。",
  "drive-interrupted":"动作被中断，请检查原窗口及按下状态。",
  "drive-stalled":"发送后没有可复核的进展，已停止，不继续翻动。",
  "drive-unclear":"画面未稳定或停在阈值附近，未继续操作。",
  "drive-anchor":"动作锚点或输入归属发生变化，已停止。",
  "drive-release":"原窗口未确认释放，请先检查按键或鼠标状态，勿重发。",
  "drive-timeout":"已达到时限，请核对实际位置。",
  "drive-limit":"已到步数上限，未读到指定终止信号。",
  "sequence-order":"信号提前出现或多个阶段同帧出现，顺序不确定。请检查蓝框和顺序。",
  "sequence-gap":"相邻信号超出指定间隔，未沿用旧事件。",
  "unstable-signal":"触发后信号未维持设定时长，或期间缺少有效帧。",
  "track-lost":"已失去唯一目标。先核对上次；需再跟随时请结束画面、重新共享窗口 A，只标一个目标。",
  "track-limit":"图案离开范围、跳变或帧过旧，已停止跟随。",
  "track-owner":"原窗口、输入归属或焦点改变，已停止跟随。",
  "release-uncertain":"没有收到拖动释放回执。先到原应用确认是否仍在拖动，不得重发。",
  "partial-drag":"拖动已开始，可能只移动了一段。请先在原应用核对。",
  "no-audio":"没有有效的应用声音块，不得推断为安静。",
  "audio-source":"无法使用指定进程树的输出，未切换到其他音源。",
  "audio-gap":"声音时间戳不可用或不连续。",
  "no-rise":"未检测到满足安静时长和阈值的声音上升。",
  "join-missed":"观察到声画信号，但时间差或有效期不满足条件。",
  veto:"读到禁止色，已拦截，先检查现场。",
  timeout:"在限定时间内没有满足触发条件。",
  "target-changed":"动作前目标、反馈区或信号有变化。请重新观察。"
}
export const signalIssue=code=>typeof code==="string"&&Object.hasOwn(issues,code)?issues[code]:null

// Report the last receipt, never derive a resume command from a partial run.
export function describeDrive(node){
  const d=node.step.drive,stats=node.signal
  if(d.mode!=="sequence")return {mode:d.mode,steps:d.steps??1,maxMs:d.maxMs}
  const attempted=stats?.advanceCount,settled=stats?.settledCount
  const known=Number.isInteger(attempted)&&Number.isInteger(settled)&&settled<=attempted&&attempted<=d.actions.length
  const pending=["started","unknown","visual-change","user-confirmed","retired"].includes(node.status)
  const final=known&&["unknown","visual-change","unsent","cancelled"].includes(stats.phase)
  const actions=d.actions.map((a,i)=>({number:i+1,gesture:a.gesture,anchor:(a.anchor??node.step.target).ref,waitMs:a.waitMs,event:a.until.event,
    status:known&&i<settled?"feedback-seen":known&&i<attempted?"attempted":final?"unsent":pending?"unconfirmed":"planned"}))
  return {mode:d.mode,steps:actions.length,maxMs:d.maxMs,actions,finalReceipt:!!final,autoResume:false}
}

export function waitingForSignal(step){
  const rule=step.trigger
  if(step.choices)return "已核对 "+step.choices.length+" 个分支，等唯一信号"+(rule.sound?"和应用声音":"")+"；冲突或停发分支不执行。Esc 可停止。"
  const what=rule?.mode==="sequence"?(rule.sound?"画面按序触发并与声音合并":"画面按编号依次触发"):rule?.event==="sound"?"应用声音":rule?.sound?"应用声音和画面在指定时间差内同时满足":"画面信号"
  return "本机已确认，正在等待"+what+(rule?.holdMs?"，末条件保持 "+rule.holdMs+" 毫秒":"")+"。按 Esc 或 withdraw 可取消。"
}

export function inputParameters(rectangle,selector){
  const code={type:"string",pattern:"^#[0-9a-fA-F]{6}$"}
  const zone={region:rectangle,event:{type:"string",enum:["appear","disappear","change"]},
    color:code,vetoColor:code,percent:{type:"integer",minimum:5,maximum:80}}
  const feedback={type:"object",additionalProperties:false,required:["event"],
    properties:{event:zone.event,color:code,vetoColor:code,percent:zone.percent}}
  return {gesture:{type:"string",enum:gestures,description:"tap 默认左键，drag 需第二个完整标记 destination；follow 限区悬停，followTap 限区跟踪后单击。pointerTap、pointerSecondary、pointerWheelUp/Down/Left/Right 与 key: 仅限系统输入；dropToB 需 A、B 各一标记和专用共享。Ctrl 组合仅在已聚焦的标准 Edit 内调整选区或光标。"},
    choices:{type:"array",minItems:2,maxItems:3,description:"只用于 tap+trigger.mode=any。按主区、zones 顺序一一对应，唯一命中才选一项。可用另一个完整标记 target，默认主标记。pause 只停止。不可再传顶层 gesture 或 drive。",
      items:{type:"object",additionalProperties:false,required:["gesture"],properties:{gesture:{type:"string",enum:branchNames},target:selector}}},
    drive:{type:"object",additionalProperties:false,required:["mode","maxMs"],
      description:"仅 tap。advance 用滚轮、方向或翻页键，需 steps 和 until；hold 用左键、方向或空格，需 until，150–2000ms。sequence 只传 actions 及总时限，首项用主标记，后续滚轮可用 anchor 完整标记（多锚时无 trigger），逐项等主橙框反馈，不传外层 gesture。步进和序列总计 600–6500ms。",
      properties:{mode:{type:"string",enum:["advance","hold","sequence"]},steps:{type:"integer",minimum:2,maximum:24},
        maxMs:{type:"integer",minimum:150,maximum:18000},until:feedback,
        actions:{type:"array",minItems:2,maxItems:16,items:{type:"object",additionalProperties:false,required:["gesture","until"],
          properties:{gesture:{type:"string",enum:moveKeys},anchor:selector,until:feedback,waitMs:{type:"integer",minimum:200,maximum:2000}}}}}},
    pursuit:{type:"object",description:"仅 follow 或 followTap，须重新标记，area 圈定悬停范围，可指定主橙框停止条件 until，不与 trigger 或其他动作混用。",additionalProperties:false,required:["area"],properties:{area:rectangle,until:feedback,durationMs:{type:"integer",minimum:400,maximum:5000}}},
    trigger:{type:"object",additionalProperties:false,required:["event"],
      description:"仅用于 tap。画面要 region，出现或消失需 color；zones 附加最多两区，mode 可选同帧 all/any 或按编号 sequence，任一区禁止色优先。纯声音 event=sound 需 sound；与画面组合时也加 sound，另需本机同意获取窗口 A 进程树声音。",
      properties:{...zone,event:{type:"string",enum:[...zone.event.enum,"sound"]},
        withinMs:{type:"integer",minimum:500,maximum:12000},mode:{type:"string",enum:["all","any","sequence"]},
        holdMs:{type:"integer",minimum:0,maximum:1200,description:"末条件需连续观测的毫秒数。"},
        gapMs:{type:"integer",minimum:80,maximum:4000,description:"仅 sequence，相邻蓝框依次触发的最长间隔，默认 1000 ms。"},
        zones:{type:"array",minItems:1,maxItems:2,items:{type:"object",additionalProperties:false,required:["event","region"],properties:zone}},
        sound:{type:"object",additionalProperties:false,properties:{thresholdDb:{type:"integer",minimum:-50,maximum:-8},joinMs:{type:"integer",minimum:50,maximum:600}}}}}}
}
