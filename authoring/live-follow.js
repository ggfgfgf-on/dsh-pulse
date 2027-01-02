import {InstanceCheck} from "./identity-memory.js"
import {SceneMemory,maxSceneSeconds} from "./visual-scene.js"
import {followIntervals,maxFollowFrames,nextInterval} from "./follow-intervals.js"
import {FollowReview,parseReview,workerReview} from "./follow-review.js"
import {SceneRecords} from "./scene-records.js"
import {eventText,recentEvent} from "./time-events.js"
import {randomUUID} from "node:crypto"
import {spawn} from "node:child_process"
import {fileURLToPath} from "node:url"
import {createInterface} from "node:readline"
import {z} from "zod"
import {now} from "./sense/native.js"

import {firstFlashMs,parseFlash,flashEvent,flashReport,flashStart,flashText} from "./flash.js"
import {LocalReaction,ruleInput} from "./reaction.js"
import {patchSpec,viewSpec} from "./patterns.js"
import {parseFind,parseFast,findDecision,preparePhrase} from "./find.js"
import {parseTracks,trackFrame,maximumTrackSeconds,VisualTracks,RecoveryTracks} from "./visual-tracks.js"
const finder=fileURLToPath(new URL("../visual/find_targets.py",import.meta.url))
const script=fileURLToPath(new URL("../visual/live_follow.py",import.meta.url))
const viewScript=fileURLToPath(new URL("../visual/view_bank.py",import.meta.url))
const sceneScript=fileURLToPath(new URL("../visual/scene_bank.py",import.meta.url))
const pos=z.number().int().min(0).max(1000)
const rect=z.tuple([pos,pos,pos,pos]).refine(([l,t,r,b])=>l<r&&t<b)
const frame=z.object({ordinal:z.number().int().min(1).max(maxFollowFrames),acquired:z.number().finite(),ready:z.number().finite(),sent:z.number().finite(),
  width:z.number().int().min(20).max(640),height:z.number().int().min(20).max(400),
  jpeg:z.string().startsWith("/9j/").max(900000),state:z.enum(["same","visual"]),box:rect.nullable()})
const pacing=z.strictObject({rate:z.union([z.literal(15),z.literal(30),z.literal(60)]),reason:z.enum(["motion","settle","idle","search","load"])})
const paceLabel={motion:"运动",settle:"观察",idle:"静止",search:"重找",load:"负载"}
const nativeResult=z.strictObject({kind:z.literal("follow-colors"),id:z.number().int(),source:z.string().max(64),ordinal:z.number().int().min(1).max(3600),
  policy:pacing.optional(),
  acquired:z.number().finite(),ready:z.number().finite(),sent:z.number().finite(),result:findDecision})
const decision=z.strictObject({status:z.enum(["stopped","resumed","suspended","following","searching","candidate"]),reason:z.string().max(36),
  region:rect.nullable(),segment:z.number().int().min(1).max(maxFollowFrames),switches:z.number().int().min(0).max(maxFollowFrames).optional(),renewals:z.number().int().nonnegative().max(maxFollowFrames).optional(),
  rejected:z.number().int().nonnegative().max(maxFollowFrames).optional(),scale:z.enum(["small","full"]).nullable()})
const assistedResult=decision.extend({review:workerReview.optional()})
const autoResult=assistedResult.extend({route:z.enum(["pixel","recovery","views"]),family:z.number().int().min(0).max(4)})
const viewResult=decision.extend({view:z.number().int().min(1).max(3).nullable(),angle:z.number().int().min(-30).max(30).nullable(),
  ratio:z.number().min(.7).max(1.4).nullable(),updates:z.number().int().min(0).max(144)})
const reviewedView=viewResult.extend({review:workerReview.optional()})
const guidance={trackEdge:"目标触边，请移回画面后再开始",trackMarkers:"窗口没有完整的匹配记录，或标记未能对应首帧。请核对记录协议，未自动改为纯视觉",binding:"控件或业务标记已变",unbound:"首帧选区未对应唯一记录控件",provider:"窗口缺少完整的 UIA 记录或读取失败",
  association:"实例来源不可用、已撤销或与选窗不符。请重新预览并指定已注册的同窗来源。",
  replaced:"同窗记录显示实例、容器或代次已经改变，已撤框。请核对对象后重新开始。",
  draining:"上次取图或读取正在收尾，请稍后再试",storyBusy:"分镜仍在采集，请等它完成，或停止后重新预览",
  historyBusy:"历史分镜仍保留中。等分镜过期，或用 /pulse stop 清除并重新预览",
  captureEvent:"窗口帧事件不可用。请检查系统与窗口，或明确改用 source=60",
  captureDirect:"直接读回不可用，请检查窗口并保留原范围重试。省略 area 会观察整个客户区",
  interval:"此窗口不支持短间隔请求。可保留同一范围并改用 direct",ruleChanged:"规则已修改或停用，已停止本轮；预览保留，请用 /pulse rules 查看启用版本",
  sampleReference:"首帧未核对所有参照，请检查选窗、示范和布局",
  sampleGeometry:"示范与当前窗口比例、框大小或留边不匹配，请按当前布局重新框选",sampleWeak:"框内深浅变化不足，请框住带有清晰轮廓的图案",
  anchorSize:"参照区域过小，处理图中至少需要 24×16 像素",anchorFlat:"未找到清晰的参照纹理，请换成有深浅细节的稳定区域",
  area:"选区过窄。请调整范围，等比缩至 640×400 以内后宽、高均须至少 20 像素",
  textMissing:"未识别出指定文字，请放大文字或改用拖框",textTwin:"文字有多处匹配，请只保留一处或改用拖框",
  clock:"快速查找需要高精度计时。请先 /pulse close，再用 /pulse uniform precise 选窗预览。",
  scene:"画面场景已改变，请重新查找",missing:"没找到符合描述的图案或文字",different:"与上次外观不同，请重新查找",
  collision:"两个描述指向同一目标，请区分",ocr:"本地文字识别不可用，请检查 Windows OCR 语言或改用拖框",
  unavailable:"请先预览窗口，退出记录核对模式并关闭麦克风",noFrame:"未收到首帧，请检查窗口预览",gap:"画面断流，已停止",stale:"处理超时，旧位置已丢弃",
  timeout:"跟随已超时，未确认遮挡原因",geometry:"窗口尺寸发生变化",alignment:"应用位置和画面不一致",invalid:"选区纹理不足或画面无效",
  ambiguous:"有多个相似目标，请补充方位或拖框",appearance:"外观不匹配",motion:"运动不连续",size:"选框的处理边长须为 20–250 像素",
  lost:"找不到原图案",jump:"目标位移过大",clipped:"目标超出画面",scope:"工作区已变",worker:"请检查 Python、OpenCV 和 NumPy",
  cancelled:"跟随已撤销",selection:"选区过期或图案已变，请重新拖框",capture:"预览画面读取失败，请重新选窗",
  flat:"纹理不足，继续查找", "weak-search":"与参考外观不够一致，继续重找",
  triple:"连续三帧重新确认中，当前不报位置",candidateOnly:"外观候选，未确认身份",
  reappeared:"发现相似图案，另起候选段",confirming:"发现相似图案，等待第二帧",uncertain:"纹理不确定，暂停位置",
  reviewed:"已在新帧重新定位外观候选", "review-wait":"等待当前模型与新画面复核",
  unverified:"原对象证据不足，撤框复核",
  protocol:"帧顺序或格式无效",obscured:"画面不清，暂停给出位置",match:"正在跟随",end:"本段结束","new-segment":"已重新对应，开始新段"}
const text=why=>Object.hasOwn(guidance,why)?guidance[why]:"证据不足"
const evidenceNames={edge:"目标触边",observed:"可见",reappeared:"重现候选","motion-change":"轨迹变化",recheck:"复核中",
  "record-match":"标记相符","record-return":"标记重现","no-record":"标记不全","appearance-change":"外观变化",
  "distinct-return":"纹理重现",absent:"缺失",expired:"已失联",contested:"竞争",overflow:"候选过多",
  "auto-check":"等待稳定分离","auto-renumbered":"自动新代次","twin-conflict":"同貌混淆",regroup:"重编中",renumbered:"新编号","regroup-timeout":"重编超时",gap:"断帧"}
const badgeName=row=>`${row.generation}:${row.slot}`
function describeMotion(v){
  return v.samples?`连续采纳 ${v.samples} 对 · 平均偏差 ${v.meanResidual}，沿用上一位置 ${v.meanStationary}（客户区千分坐标距离） · 轨迹变化撤框 ${v.changes} 次`:
    `尚无可比较的相邻观测 · 轨迹变化撤框 ${v.changes} 次`
}
function reviewTracks(report,slot,ended){
  const select=row=>slot===null||slot===row.slot
  const current=report.slots.filter(select)
  if(!current.length)throw Error("这个编号没有已记录的轨迹。请核对 count 和首帧状态。")
  const previous=report.priorSlots.filter(select)
  const history=report.events.filter(select).slice(-12)
  const totals=`全组统计：全部有框 ${report.completeFrames}、部分有框 ${report.mixedFrames}、无框 ${report.unconfirmedFrames} 帧；部分重编 ${report.partialRegroups} 次，自动新代次 ${report.automaticGroups??0} 次（其中整组缩放 ${report.rescaledGroups??0} 次），触边 ${report.edgeFrames} 帧，重编超时 ${report.regroupTimeouts} 次。`
  const describe=s=>`${badgeName(s)} · 可见 ${s.visible} 帧，撤框 ${s.withheld} 帧，重现 ${s.recoveries} 次，最长未确认间隔 ${s.longestGapMs} ms`
  const status=ended?`观察结束：${ended} · 只读历史，不含当前位置。`:"本轮历史，不含当前位置。"
  const title=slot===null?"全部槽位":`槽位 ${slot} · 各代次记录`
  return [title+" · "+status,report.mode==="uia-records"?"同窗标记与外观复盘 · 记录相符不代表身份认证。":"同貌复盘 · 代次:槽位。重新编号不认证身份。",
    ...current.flatMap(s=>[describe(s),describeMotion(s.motion)]),totals,
    ...(report.mode==="appearance-auto"?[`自适应预测采纳：趋势 ${report.motion.modelUse.linear}、静止 ${report.motion.modelUse.stationary}、近期方向 ${report.motion.modelUse.recent} 对。新代次不继承旧身份。`]:[]),
    ...(previous.length?["重编前记录（最近 6 条）",...previous.slice(-6).map(describe)]:[]),
    ...(history.length?["最近状态变化",...history.map(e=>`${e.ms} ms · ${badgeName(e)} · 第 ${e.segment} 段 · ${e.state==="candidate"?"候选 · ":""}${evidenceNames[e.evidence]??"未确认"}`)]:[]),
    "历史只含计数和状态。偏差只比较已通过筛选的相邻观测，不能代表跟踪精度。"].join("\n")
}
function segmentCounts(t){
  return (t.scene?.windows??t.trackStats?.windows??t.tracker?.windows??[]).slice(-10).map(w=>{
    const until=Math.min(t.seconds,Math.floor(w.lastMs/1000)+1,w.fromMs/1000+30)
    return `${w.fromMs/1000}–${until} 秒：全部有框 ${w.complete}、部分有框 ${w.mixed}、无框 ${w.withheld}，中断 ${w.breaks} 帧`
  })
}
function endReason(t){
  if(t.viewCount&&t.reason==="ruleChanged")return "外观视图已被移除，观察结束。请用 /pulse patterns 核对编号。"
  if(t.viewCount&&t.reason==="timeout")return "2.5 秒内未重新核到唯一外观，已停止。"
  if(t.tracker&&["missing","ambiguous"].includes(t.reason))return "首帧不能分出指定数量的目标，请先让目标分开并核对 count。"
  if(t.rule?.rule?.association&&t.reason==="interval")return "关联要求 rapid；当前窗口不支持，请重新选择，不会自动改用其他规则。"
  if(t.rule?.rule?.contextProfile&&t.reason==="interval")return "当前窗口不支持情境规则所需的 rapid。可另建不含 contextProfile 的普通规则，测试后重新预览启动。"
  if(t.rule&&t.reason==="stale")return "帧已过期，本次观察已停止。请检查预览后重试。"
  if(t.rule?.rule?.contextProfile&&t.reason==="protocol")return "时钟或帧格式无效，本次观察已停止。请检查预览后重试。"
  return text(t.reason)
}
const empty=()=>({status:"inactive",actionable:false,identityVerified:false})
function freshness(t,clock=now()){
  if(t.done)return t.reason
  if(t.origin===undefined)return null
  if(t.processed===0&&clock-t.origin>=(t.phrase?1800:500))return "noFrame"
  if(t.latest&&clock-t.latest.acquired>240)return "gap"
  if(t.latest&&clock-t.latest.acquired>=(t.visual?120:190))return "stale"
  return null
}

export class LiveFollow {
  constructor(ctx,session,resolveReader,match){this.match=match;this.resolveReader=resolveReader;this.ctx=ctx;this.session=session;this.children=new Set();this.lastSummary=null}
  clearWarm(){
    const warm=this.warm;if(!warm)return
    this.warm=null;clearTimeout(warm.expire);warm.child.kill();warm.ready.reject(Error("预热已取消。"))
  }
  async prepareScene(signal){
    const {bus,life,precise,cadence}=this.session
    if(!bus.binding||life.signal.aborted||!precise||cadence!=="fixed80")throw Error("请先 /pulse uniform precise 并预览目标窗口。")
    if(this.current&&!this.current.done||this.learning||this.warm)throw Error("已有预热或观察，请先使用或停止。")
    signal.throwIfAborted()
    const epoch=bus.epoch,binding=bus.binding,root=await this.scope()
    signal.throwIfAborted()
    if(!root||life.signal.aborted||this.warm||!bus.binding||epoch!==bus.epoch||binding.pid!==bus.binding.pid||binding.birth!==bus.binding.birth||this.current&&!this.current.done)throw Error("预览或工作区已改变。")
    const child=spawn("python.exe",["-I","-B","-u",sceneScript,"--warm"],{windowsHide:true,timeout:maxSceneSeconds*1000+29000})
    const ready=Promise.withResolvers(),closed=Promise.withResolvers(),warm=this.warm={epoch,root,child,ready,available:false}
    const fail=()=>{if(this.warm===warm)this.clearWarm()}
    this.children.add(closed.promise);child.stderr.resume();child.on("error",fail);child.stdin.on("error",fail)
    child.once("close",()=>{fail();this.children.delete(closed.promise);closed.resolve()})
    const reader=createInterface({input:child.stdout,crlfDelay:Infinity})
    reader.once("line",line=>{reader.close();if(line==="primed")ready.resolve();else fail()})
    warm.expire=setTimeout(fail,4000);signal.addEventListener("abort",fail,{once:true})
    try{
      await ready.promise;signal.throwIfAborted()
      if(root!==await this.scope()||this.warm!==warm||epoch!==bus.epoch||life.signal.aborted)throw Error("预览或工作区已改变。")
      signal.throwIfAborted();clearTimeout(warm.expire);warm.available=true;warm.until=now()+20000;warm.expire=setTimeout(fail,20000)
      return "已预热空识别器，未读取示范或图像。20 秒内下一次 follow scene 加 pace=even 可使用。切窗、停止或到期即释放。"
    }catch(e){fail();throw e}finally{signal.removeEventListener("abort",fail)}
  }
  takeWarm(t){
    const warm=this.warm
    if(!warm)return null
    if(!warm.available||warm.epoch!==t.id||warm.root!==t.root||now()>=warm.until||warm.child.killed||warm.child.exitCode!==null){this.clearWarm();return null}
    this.warm=null;clearTimeout(warm.expire);return warm.child
  }
  valid(t){
    const {bus,life}=this.session
    return !!t&&t===this.current&&!life.signal.aborted&&bus.epoch===t.id&&bus.binding?.pid===t.pid&&bus.binding.birth===t.birth
  }
  async scope(){
    const {agent}=this.session,stop=AbortSignal.timeout(700)
    const value=await Promise.race([this.ctx.get("workspaceFiles")?.scopeOf(agent.id,stop),new Promise(resolve=>stop.addEventListener("abort",()=>resolve(null),{once:true}))])
    return value?.sessionId===agent.id&&value.workspaceRoot?value.workspaceRoot:null
  }
  async learnSelection(root,signal,pick,detail=false,view=false,retry="learn badge"){
    const {bus,life,app,cadence,precise}=this.session
    if(!pick||pick.used||pick!==this.selection||!Number.isSafeInteger(pick.pickId)||!bus.binding||!app||cadence!=="fixed80"||!precise)
      throw Error(`请用 /pulse uniform precise 选窗并预览，在图案上重新拖框，20 秒内输入 /pulse ${retry}。`)
    if(this.learning||this.current&&!this.current.done)throw Error("请在当前观察结束后重新拖框。")
    if(!root||await pick.workspace!==root){if(this.selection===pick)this.selection=null;throw Error(text("scope"))}
    if(pick.pid!==bus.binding?.pid||pick.birth!==bus.binding?.birth)throw Error(text("selection"))
    const {pid,birth}=bus.binding,id=bus.epoch,source=randomUUID(),pending=Promise.withResolvers()
    const current=()=>{
      signal.throwIfAborted();life.signal.throwIfAborted()
      if(this.selection!==pick||pick.id!==bus.epoch||bus.binding?.pid!==pid||bus.binding?.birth!==birth||now()>=pick.expires)throw Error(text("selection"))
    }
    current();pick.used=true;this.learning={source,id,pending}
    const cancel=()=>pending.reject(Error(text("selection")))
    const timer=setTimeout(cancel,1500);signal.addEventListener("abort",cancel,{once:true})
    try{
      app.send({kind:"follow-learn",id,source,birth,pickId:pick.pickId,...(view?{view:true}:{}),...(detail?{detail:true}:{})})
      const msg=await pending.promise;current()
      if(msg.reason)throw Error(text(msg.reason))
      const p=(view?viewSpec:patchSpec).safeParse(msg.patch)
      if(!p.success||!!p.data.detail!==detail||p.data.box.some((x,i)=>x!==pick.region[i]))throw Error(text("selection"))
      if(await this.scope()!==root)throw Error(text("scope"))
      current();return {patch:p.data,current}
    }finally{clearTimeout(timer);signal.removeEventListener("abort",cancel);this.learning=null}
  }
  event(msg){
    if(msg.kind==="cut")this.clearWarm()
    if(msg.kind==="follow-learned"){
      const q=this.learning;if(q&&q.id===msg.id&&q.source===msg.source)q.pending.resolve(msg)
      return
    }
    if(msg.kind==="cut"||msg.kind==="follow-selection"&&msg.id===this.session.bus.epoch)this.learning?.pending.reject(Error(text("selection")))
    if(msg.kind==="cut")this.selection=null
    if(msg.kind==="follow-selection"){
      const {bus}=this.session,area=rect.safeParse(msg.region)
      if(msg.id===bus.epoch){
        const workspace=area.success&&bus.binding&&this.session.cadence==="fixed80"&&this.session.precise?this.scope().catch(()=>null):null
        this.selection=area.success&&bus.binding?{region:area.data,id:msg.id,pickId:msg.pickId,expires:now()+20000,
          pid:bus.binding.pid,birth:bus.binding.birth,workspace}:null
      }
      return
    }
    const t=this.current;if(!t)return
    if(msg.kind==="cut"||!this.valid(t)){this.drop();return}
    if(t.done||msg.source!==t.source||msg.id!==t.id)return
    if(msg.kind==="follow-started"&&t.origin===undefined&&t.sent){
      if(t.flash){
        if(t.flash==="rapid"){
          if(!Number.isFinite(msg.minimum)||msg.minimum<=0||msg.minimum>1000)return this.finish(t,"protocol")
          t.minimum=msg.minimum
        }else if(msg.minimum!==undefined)return this.finish(t,"protocol")
        const age=now()-msg.origin
        if(!Number.isFinite(msg.origin)||age< -3)return this.finish(t,"protocol")
        if(age>=firstFlashMs)return this.finish(t,"noFrame")
        if(t.reader){
          try{t.instance=new InstanceCheck(t.reader,{...t,origin:msg.origin},msg.owner)}catch{return this.finish(t,"association")}
        }
        t.origin=msg.origin;clearTimeout(t.timer)
        t.timer=setTimeout(()=>this.finish(t,"noFrame"),Math.max(1,firstFlashMs-age))
        return
      }
      if(!Number.isFinite(msg.origin)||Math.abs(now()-msg.origin)>500)return this.finish(t,"protocol")
      if(t.scene&&t.reader){
        try{t.records=new SceneRecords(t.reader,{...t,origin:msg.origin},msg.owner,t.terms.map(v=>v.name))}
        catch{return this.finish(t,"association")}
      }
      t.origin=msg.origin;clearTimeout(t.timer);t.timer=setTimeout(()=>this.finish(t,"end"),Math.max(1,t.duration+t.origin-now()))
      t.deadline=setInterval(()=>{
        const why=freshness(t)
        if(why==="gap"||why==="noFrame")this.finish(t,why)
      },25)
      if(!t.tracker&&!t.viewCount)t.started.resolve()
      return
    }
    if(msg.kind==="follow-error")return this.finish(t,msg.reason)
    if(msg.kind==="follow-end")return this.finish(t,"end")
    if(t.flash){
      if(t.reader&&msg.kind==="follow-flash")return this.acceptAssociation(t,msg)
      if(msg.kind?.startsWith("follow-"))return flashEvent(this,t,msg)
      return
    }
    if(msg.kind==="follow-replace"&&t.visual){
      if(!Number.isFinite(msg.acquired)||msg.acquired<t.origin||msg.acquired<=t.newest||msg.acquired>now()+3)return this.finish(t,"protocol")
      if(t.extended)t.visible=0
      t.newest=msg.acquired;return
    }
    if(msg.kind==="follow-blobs"){
      const row=trackFrame.safeParse(msg)
      if(!t.tracker||!row.success||t.origin===undefined)return this.finish(t,"protocol")
      const {ordinal,acquired,ready,sent,blobs,overflow}=row.data
      if(ordinal!==t.received+1||ordinal>t.limit||acquired<t.origin||acquired<=t.last||ready<acquired||sent<ready||sent>now()+3)return this.finish(t,"protocol")
      if(now()-t.origin>=t.duration)return this.finish(t,"end")
      t.received++;t.last=acquired
      if(acquired!==t.newest||t.rebaseAt!==undefined&&acquired<=t.rebaseAt){t.skipped++;t.trackGap=true;return}
      if(now()-acquired>=120)return this.finish(t,"stale")
      if(!!t.marked!==(row.data.anchors!==undefined)||t.extended&&blobs.some(o=>!o.detail))return this.finish(t,"protocol")
      const decision=t.tracker.step(acquired-t.origin,blobs,overflow,!!t.trackGap,row.data.anchors,row.data.clipped===true)
      t.trackGap=false
      return this.publishTargets(t,decision,{ordinal,acquired})
    }
    if(msg.kind==="follow-colors"){
      if(t.tracker)return this.finish(t,"protocol")
      const parsed=nativeResult.safeParse(msg)
      if(!t.hz||!parsed.success||t.origin===undefined)return this.finish(t,"protocol")
      const {ordinal,acquired,ready,sent,result,policy}=parsed.data
      if(!!t.adaptive!==!!policy||policy&&((policy.reason==="motion"&&policy.rate!==60)||(policy.reason==="idle"&&policy.rate!==15)||
        (["search","settle"].includes(policy.reason)&&policy.rate!==30)||(policy.reason==="load"&&policy.rate===60)))return this.finish(t,"protocol")
      if(ordinal!==t.received+1||ordinal>t.limit||acquired<t.origin||acquired<=t.last||ready<acquired||sent<ready||sent>now()+3||result.memory!==undefined)return this.finish(t,"protocol")
      t.received++;t.last=acquired
      if(now()-t.origin>=t.duration)return this.finish(t,"end")
      if(acquired!==t.newest){t.skipped++;return}
      if(policy){
        if(t.pacing&&t.pacing.rate!==policy.rate)t.switchCount++
        t.pacing=policy;t.counts[policy.rate]++;if(policy.reason==="load")t.limited++
      }
      return this.publishTargets(t,result,{ordinal,acquired})
    }
    if(msg.kind!=="follow-frame")return
    if(t.hz)return this.finish(t,"protocol")
    const row=frame.safeParse(msg)
    if(!row.success||t.origin===undefined)return this.finish(t,"protocol")
    const f=row.data,at=f.acquired-t.origin
    if(f.ordinal!==t.received+1||f.ordinal>t.limit||at<0||at<=t.last||f.ready<f.acquired||f.sent<f.ready||f.sent>now()+3||
      (t.uia?(f.state!=="same"||!f.box):(f.state!=="visual"||f.box)))return this.finish(t,"protocol")
    if(at>=t.duration)return this.finish(t,"end")
    t.received++;t.last=at
    if(now()-f.acquired>=(t.visual?120:190))return this.finish(t,"stale")
    if(t.visual&&t.newest!==f.acquired){t.skipped++;return}
    if(t.ocr&&!t.recognized){
      t.skipped++
      if(!t.checkingText)this.locatePhrase(t,f)
      return
    }
    if(t.pending){t.skipped++;return}
    if(!nextInterval(t,at))return this.finish(t,"gap")
    t.pending={acquired:f.acquired,ready:f.ready,ordinal:f.ordinal,at,box:f.box}
    if(t.review){
      if(!t.review.valid())return this.finish(t,"scope")
      if(!t.viewCount||t.readyView)t.pending.review=t.review.before(f)
    }
    const seed=t.seed;t.seed=null
    const gap=(t.viewCount||t.auto)&&(t.viewBroken||f.ordinal!==(t.viewOrdinal??0)+1)
    if(t.viewCount||t.auto){t.viewOrdinal=f.ordinal;t.viewBroken=false}
    if(t.scene)t.pending.gap=!!gap
    t.child.stdin.write(JSON.stringify({at,review:t.pending.review,jpeg:f.jpeg,width:f.width,height:f.height,box:f.box,seed:seed??undefined,...(gap?{gap:true}:{})})+"\n")
  }
  async locatePhrase(t,f){
    t.checkingText=true
    const {jpeg,width,height}=f
    let hits
    try{hits=await t.ocr.read(t.phrase,f)}catch{}
    if(!this.valid(t)||t.done)return
    if(!Array.isArray(hits))return this.finish(t,"ocr")
    if(hits.length!==1)return this.finish(t,hits.length?"textTwin":"textMissing")
    if(!Array.isArray(hits[0])||hits[0].length!==4||!hits[0].every(Number.isInteger))return this.finish(t,"protocol")
    t.seed={jpeg,width,height,hit:hits[0]};t.recognized=true
  }
  acceptTargets(t,line,pending){
    let value
    try{value=t.scene?t.scene.parse(line):findDecision.parse(JSON.parse(line))}catch{return this.finish(t,"protocol")}
    this.publishTargets(t,value,pending)
  }
  publishTargets(t,value,pending){
    if(value.status==="stopped")return this.finish(t,t.terms.length===1&&t.phrase&&value.reason==="ambiguous"?"textTwin":value.reason)
    if(value.targets.length!==t.terms.length)return this.finish(t,"protocol")
    const age=now()-pending.acquired
    if(age<0||age>=120)return this.finish(t,"stale")
    if(t.newest!==pending.acquired){t.skipped++;if(t.scene)t.viewBroken=true;return}
    const {memory,...data}=value
    if(t.records){
      const state=t.records.assess(data.targets,pending)
      if(t.done||!this.valid(t))return
      if(state==="changed"||state==="unavailable")return this.finish(t,state==="changed"?"replaced":"association")
      if(now()-pending.acquired>=120)return this.finish(t,"stale")
      if(t.newest!==pending.acquired){t.skipped++;t.viewBroken=true;return}
      data.recordState=state
      if(state!=="matched"){
        // Withdraw *before* the temporal engine sees a pair. Never accumulate dwell across missing proof.
        data.targets=data.targets.map(({slot,segment})=>({slot,segment,region:null,view:null,state:"missing"}))
        data.status="searching";data.reason="uncertain";pending.gap=true
      }
    }
    if(t.scene)Object.assign(data,t.scene.observe(data.targets,pending.gap,pending.acquired-t.origin,value.targets))
    if(memory&&!t.phrase&&!t.again&&!t.processed)t.memo=memory
    const seen=data.targets.filter(x=>x.region),provisional=seen.some(x=>x.state==="candidate")
    const waiting=data.targets.filter(x=>!x.region)
    const segment=Math.max(...data.targets.map(x=>x.segment)),counts=`可见 ${seen.length}/${data.targets.length}`
    const desc={crowded:"候选过多",unresolved:"待排除竞争",partial:"仅见局部",contested:"位置争用",ambiguous:"同形冲突",confirming:"等下一帧",missing:"暂时消失",expired:t.extended?"已失联，可重新编号":"超时，请重新查找",different:"外观变化"}
    if(t.scene&&seen.length){
      data.status="candidate"
      if(seen.some(x=>!x.switchFrom&&x.segment>1&&t.tracks?.[x.slot-1]?.segment<x.segment))data.reason="reappeared"
    }else if(provisional&&seen.every(x=>x.state==="candidate")){data.status="candidate";data.reason="reappeared"}
    t.tracks=data.targets.map((x,i)=>{
      const last=t.tracks?.[i],before=t.extended&&last?.generation!==x.generation?null:last
      const recovered=x.state==="candidate"&&(!t.extended||!!before)&&before?.segment!==x.segment&&(!t.scene||!!before?.segment&&!x.switchFrom)
      return {slot:x.slot,...(t.extended?{generation:x.generation}:{}),segment:x.segment,lastState:x.state,visible:(before?.visible??0)+Number(!!x.region),
        withheld:(before?.withheld??0)+Number(!x.region),recoveries:(before?.recoveries??0)+Number(recovered)}
    })
    const detail=data.targets.map(x=>`${x.slot} 号${x.state==="candidate"?`候选（第 ${x.segment} 段）`:x.region?"跟随":desc[x.state]}`).join("、")
    t.caption=[counts,detail,provisional?"虚线身份未确认":"仅看外观"].join(" · ")
    if(t.pacing){
      const why=t.pacing.reason==="load"?"负载限速":!seen.length?"重找":paceLabel[t.pacing.reason]
      const state=!seen.length?(waiting.every(x=>x.state==="expired")?"目标重找超时，请重新查找":"正在重找，暂停提供位置"):t.caption
      t.caption=`下次建议 ${t.pacing.rate} 档（${why}） · ${state}`
    }
    else if(t.records)t.caption=data.recordState==="matched"?"外观与同窗记录相符 · "+counts:
      data.recordState==="stale"?"同窗记录过期，已撤框":data.recordState==="ambiguous"?"同窗记录不唯一，已撤框":"等候完整外观和同窗记录，暂不显示位置"
    else if(t.scene)t.caption="虚线候选 · 身份未核实 · "+data.targets.map(x=>`${x.slot} ${t.terms[x.slot-1].name}：${x.view?t.terms[x.slot-1].views[x.view-1]:desc[x.state]}`).join(" · ")
    else if(t.extended){
      const q=t.tracker,marks=data.targets.map(row=>`${badgeName(row)}${row.region?row.state==="candidate"?"候选":"可见":evidenceNames[row.evidence]??"撤框"}`).join(" · ")
      const blocked=waiting.filter(v=>["ambiguous","expired"].includes(v.state))
      const help=waiting.some(r=>r.evidence==="edge")?"请将完整目标移回画面":waiting.some(r=>r.evidence==="overflow")?"请减少同色候选":
        t.marked?"同窗标记复核":q.rebase?"等待三帧分离":q.zoom?`缩放复核 ${q.zoom.frames} 帧`:q.probe?`分离复核 ${q.probe.frames} 帧`:blocked.length?`可用 /pulse follow regroup ${waiting.map(r=>r.slot).join(",")}`:"仅外观"
      t.caption=`${counts} · ${marks} · ${help}`
    }
    else if(t.tracker)t.caption=`同色轨迹 ${t.hz} · `+t.caption
    else if(t.hz)t.caption=`快速 ${t.hz} · `+t.caption
    if(t.scene?.time.alarms)t.caption=`事件已满足 ${t.scene.time.alarms} 次 · `+t.caption
    t.processed++;if(waiting.length)t.paused++;t.segments=segment
    t.visible=seen.length;t.latest={...data,region:null,segment,acquired:pending.acquired}
    this.session.app.send({kind:"follow-feedback",source:t.source,id:t.id,ordinal:pending.ordinal,acquired:pending.acquired,
      ...data,region:null,segment,text:`实时观察 · ${t.caption} · 面板 Esc 停止`})
    if((t.scene||t.tracker)&&t.processed===1)t.started.resolve()
    if(pending.ordinal===t.limit)this.finish(t,"end","budget")
  }
  accept(t,line){
    if(!this.valid(t)||t.done)return
    if(t.hz)return this.finish(t,"protocol")
    if(!t.sent&&line==="ready"){
      t.sent=true;this.session.app.send({kind:"follow-start",find:!!t.terms,id:t.id,source:t.source,region:t.region,uia:t.uia,birth:t.birth,visual:t.visual,seconds:t.seconds,...(t.intervals?{segmentSeconds:t.intervals.span}:{}),...(t.recover?{recover:true}:{}),...(t.scene?{scene:true}:{}),...(t.scene&&t.reader?{records:true}:{}),...(t.even?{even:true}:{}),...(t.pickId?{pickId:t.pickId}:{})});return
    }
    const pending=t.pending;t.pending=null
    if(t.origin===undefined||now()-t.origin>=t.duration)return this.finish(t,"end")
    if(!pending||line.length>(t.terms?4096:t.review&&pending.review?.event?385024:640))return this.finish(t,"protocol")
    if(t.terms)return this.acceptTargets(t,line,pending)
    let data;try{data=(t.auto?autoResult:t.viewCount?(t.review?reviewedView:viewResult):t.review?assistedResult:decision).parse(JSON.parse(line))}catch{return this.finish(t,"protocol")}
    const age=now()-pending.acquired
    if(age<0||age>=(t.visual?120:190))return this.finish(t,"stale")
    if(!Object.hasOwn(guidance,data.reason)||Boolean(data.region)!==["following","resumed","candidate"].includes(data.status)||
      (!t.uia&&["resumed","suspended"].includes(data.status))||
      (!t.visual&&["candidate","searching"].includes(data.status)))return this.finish(t,"protocol")
    if(t.viewCount){
      if(!["searching","candidate","stopped"].includes(data.status)||data.view>t.viewCount||
        [data.view,data.angle,data.ratio].some(v=>(v!==null)!==(!!data.region&&!(t.review&&data.reason==="reviewed"))))return this.finish(t,"protocol")
    }
    if(data.status==="stopped")return this.finish(t,data.reason)
    if(t.visual&&pending.acquired!==t.newest){t.review?.skipped(pending.review);t.skipped++;if(t.viewCount||t.auto)t.viewBroken=true;return}
    if(t.auto){
      const {family,route}=data
      if(family>t.auto.groups||!!family!==(route==="views")||(!t.review&&data.review))return this.finish(t,"protocol")
      t.auto.route=route;t.auto.family=family;t.auto[route]++
      delete data.family;delete data.route
    }
    if(t.review){
      if(!t.review.valid())return this.finish(t,"scope")
      const extra=data.review;delete data.review
      if(!extra||extra.event!==pending.review?.event||extra.images&&!extra.event)return this.finish(t,"protocol")
      if(t.viewCount&&data.region&&data.view&&extra.state!=="unseeded")t.readyView=true
      if(!t.viewCount||t.readyView)t.review.after(data,extra,pending)
    }
    if(t.auto?.family)t.viewPin.matched(t.auto.family,!!data.region&&data.reason!=="reviewed")
    t.processed++;t.latest={...data,acquired:pending.acquired};t.segments=data.segment
    if(t.visual)t.switches=data.switches??0
    if(t.visual&&!t.viewCount&&!t.terms){
      const meters=t.observation??={visible:0,withheld:0,breaks:0,reacquired:0,lastRecoveryMs:null,reasons:{}}
      if(t.intervals)t.intervals[data.region?"visible":"withheld"]++
      if(data.renewals!==undefined)meters.renewals=data.renewals
      if(data.rejected!==undefined)meters.rejected=data.rejected
      if(data.region){
        meters.visible++
        if(t.lostAt!==undefined&&data.segment>t.lastSegment){
          meters.reacquired++;meters.lastRecoveryMs=Math.max(0,Math.round(pending.acquired-t.lostAt))
        }
        t.lastSegment=data.segment;delete t.lostAt
      }else{
        meters.withheld++
        if(t.lastSegment&&t.lostAt===undefined){t.lostAt=pending.acquired;meters.breaks++}
        meters.reasons[data.reason]=(meters.reasons[data.reason]??0)+1
      }
    }
    if(t.viewCount){
      t.viewPin.matched?.(!!(data.region&&data.view))
      t.reported+=Number(!!data.region);t.twins+=Number(data.reason==="ambiguous");t.adjusted=data.updates
      if(t.processed===1)t.started.resolve()
    }
    const caption=t.recover||data.reason==="reviewed"?text(data.reason):t.viewCount?(data.region?`外观候选 ${data.view}/${t.viewCount} · ${data.angle}° · ${data.ratio} 倍，身份未知`:data.reason==="ambiguous"?"多个相似位置，暂停给框":data.reason==="confirming"?"等待第二帧确认":"正在重找外观，暂无位置"):t.visual&&data.status==="searching"?text(data.reason):t.visual&&data.segment>1?"外观候选 · 身份未确认":text(data.reason)
    if(data.status==="suspended"||data.status==="searching")t.paused++
    this.session.app.send({kind:"follow-feedback",source:t.source,id:t.id,ordinal:pending.ordinal,acquired:pending.acquired,
      ...data,text:`实时观察 · ${caption}${t.review?` · ${t.review.event?"等待主模型":"协同复核"}` : ""} · 第 ${data.segment} 段 · ${Math.round(age)} ms · 面板 Esc 停止`})
    if(pending.ordinal===t.limit)this.finish(t,"end","budget")
  }
  acceptAssociation(t,msg){
    if(!Number.isFinite(msg.stamp)||!Number.isFinite(msg.acquired)||Math.max(msg.stamp,msg.acquired)-now()>8)return this.finish(t,"protocol")
    const queue=t.recordQueue??=[]
    if(queue.length>=8)return this.finish(t,"stale")
    queue.push(msg)
    if(t.recordTimer)return
    const flush=()=>{
      t.recordTimer=null
      if(t.done||t!==this.current)return
      if(!this.valid(t)||t.readerLife.signal.aborted||t.reader.lifetime.aborted)return this.finish(t,"association")
      while(queue.length&&!t.done){
        const next=queue[0],ahead=Math.max(next.stamp,next.acquired)-now()
        if(ahead>0){t.recordTimer=setTimeout(flush,Math.max(1,Math.ceil(ahead)));return}
        queue.shift();flashEvent(this,t,next)
      }
    }
    flush()
  }
  finish(t,reason,limit="time"){
    if(t?.done)return
    clearInterval(t?.deadline)
    if(reason==="end"&&t&&!t.processed)reason="noFrame"
    if(reason==="end"&&t?.latest&&freshness(t))reason=freshness(t)
    if(!t)return
    clearTimeout(t.timer);clearInterval(t.watch);t.done=true;t.reason=Object.hasOwn(guidance,reason)?reason:"invalid"
    t.review?.stop()
    t.elapsedMs=Number.isFinite(t.origin)?Math.max(0,Math.round(now()-t.origin)):0
    t.endedBy=t.reason==="end"?limit:t.reason
    clearTimeout(t.recordTimer);if(t.recordQueue)t.recordQueue.length=0
    t.reader?.lifetime.removeEventListener("abort",t.onReader);t.instance?.close();t.instance=null;t.reader=null;t.readerLife?.abort()
    if(t.tracker){
      t.trackStats=t.extended?t.tracker.report():{...t.tracker.stats}
      if(t.extended){t.trackStats.relabelPending=false;t.trackStats.pendingSlots=[]}
      t.tracker.reset()
    }
    t.records?.close()
    t.scene?.clear()
    if(t.viewPin){t.viewPin.signal.removeEventListener("abort",t.onChange);t.viewPin.release();t.viewPin=null}
    if(t.rule){t.rule.signal.removeEventListener("abort",t.onChange);t.rule.release()}
    const label=t.reason==="end"?(limit==="budget"?"帧预算用完":"时间到"):endReason(t)
    const records=t.records?.counts
    t.historyUntil=now()+60000
    this.lastSummary={root:t.root,epoch:t.id,pid:t.pid,birth:t.birth,expires:t.historyUntil,text:
      `上次观察已结束 · ${label} · ${t.elapsedMs} ms，${t.processed??0} 帧，跳过 ${t.skipped??0} 次。`+
      (t.review?.describe(true)??"")+
      (records?`同窗记录相符 ${records.matched} 帧，证据不足 ${records.missing}，歧义 ${records.ambiguous}，过期 ${records.stale}，变更 ${records.changed}。`:"")+segmentCounts(t).map(s=>"\n"+s).join("")}
    t.seed=null;t.ocrLife?.abort()
    const canRecall=t.reason==="end"&&t.latest?.acquired===t.newest&&t.memo&&t.visible===t.terms?.length&&!t.again
    if(!canRecall)t.memo=null
    t.recallUntil=canRecall?now()+60000:0
    const retry=t.records?"请重新预览并核对同窗来源后再观察":t.viewCount?"请用 /pulse patterns 查看外观编号，重新预览后启动":t.tracker&&["missing","ambiguous"].includes(t.reason)?"调整后重新启动":t.hz?({cancelled:"请再点「仅预览所选窗口」",end:"已恢复常规预览",
      stale:"检查预览后调低帧率重试",gap:"检查画面是否正常，调低帧率后重试",noFrame:"检查窗口是否允许预览",
      scene:"请在新画面重新指定目标",scope:"请在当前工作区重新预览",clock:"请重新打开精确预览"}[t.reason]??"复杂目标可用 /pulse follow find"):
      t.terms?(canRecall?"60 秒内用 /pulse follow again 复查":t.reason==="cancelled"?"请再点「仅预览所选窗口」":t.phrase?"拖框后可用 /pulse follow visual":"请重新描述目标，或拖框后用 /pulse follow visual"):
      t.review?"重新预览、拖框后 20 秒内重发原协作命令":
      t.visual?"重选框后回 DSH 输入 /pulse follow visual":t.uia?"重试请用 /pulse follow uia 和选区":"重试请用 /pulse follow 和选区"
    t.phrase=!!t.phrase
    t.started.reject(Error(endReason(t)));t.pending=null;t.latest=null;t.child?.kill()
    const rate=t.hz&&this.rate(t)
    if(t.flash&&t.sent&&this.valid(t))this.session.app.send({kind:"follow-stop",source:t.source,id:t.id,reason:t.reason,
      text:t.reason==="scope"?text("scope"):flashText(t,label)+(t.reason==="cancelled"?" · 再次观察需重新点预览":" · 收尾后恢复常规预览")})
    else if(t.sent&&this.valid(t))this.session.app.send({kind:"follow-stop",source:t.source,id:t.id,reason:t.reason,recallUntil:t.recallUntil,
      text:`实时观察 · ${label} · ${this.eventReceipt()}${t.elapsedMs} ms，${t.processed} 帧，${t.terms?`${t.terms.length} 个目标`:t.segments+" 段"}。${rate?`反馈 ${rate} 帧/秒。`:""}${retry}。`})
    t.timer=setTimeout(()=>{if(this.current===t){t.memo=null;this.current=null}},60000);t.timer.unref()
  }
  eventReceipt(){
    const timer=this.current?.scene?.time
    const records=this.current?.records,summary=records?`同窗记录相符 ${records.counts.matched} 帧。`:""
    if(!timer?.rule)return summary
    return summary+`本轮已提醒 ${timer.alarms} 次${timer.lastAlert===null?"":`，最后一次在 ${Math.round(timer.lastAlert)} ms`}。`
  }
  drop(keepWarm=false){
    if(!keepWarm)this.clearWarm()
    this.learning?.pending.reject(Error(text("selection")))
    this.selection=null
    const t=this.current;if(!t)return
    this.finish(t,"cancelled");t.memo=null;clearTimeout(t.timer);this.current=null;this.lastSummary=null
  }
  async close(){this.drop();await Promise.all([...this.children])}
  async reviewReply(input,agent,workspace,signal){
    const t=this.current
    if(!t?.review||t.done||!this.valid(t)||this.session.agent!==agent||workspace!==t.root)
      throw Error("本次观察已结束或窗口发生变化。")
    signal.throwIfAborted()
    return t.review.reply(input,"session",signal)
  }
  audioSummary(episode,workspace,expected){
    const t=this.current
    if(t===expected&&t?.review&&!t.done&&this.valid(t)&&workspace===t.root)t.review.hear(episode)
  }
  async arm(raw,signal,pin){
    if(this.learning)throw Error("正在保存示范，请稍后重试。")
    if(!pin&&/^follow review(?: |$)/.test(raw)){
      const match=/^follow review(?: slot=([1-8]))?$/.exec(raw)
      if(!match)throw Error("用法：/pulse follow review 或 /pulse follow review slot=2。只读本轮同貌观察的历史。")
      const t=this.current
      if(!t?.extended||!await this.checkScope(t)||!this.valid(t)||t.done&&now()>=t.historyUntil)throw Error("没有可复盘的同貌观察。请先开启 follow tracks … recover；原窗口内结束后最多保留 60 秒，撤销即清除。")
      signal.throwIfAborted()
      return reviewTracks(t.trackStats??t.tracker.report(),match[1]?Number(match[1]):null,t.done?endReason(t):null)
    }
    if(!pin&&/^follow regroup(?: |$)/.test(raw)){
      const match=/^follow regroup(?: ([1-8](?:,[1-8]){0,7}))?$/.exec(raw)
      if(!match)throw Error("用法：/pulse follow regroup 1,2（仅失联项），或 /pulse follow regroup（整组）。")
      const slots=match[1]?.split(",").map(Number)??null
      const t=this.current
      if(!t?.extended||!t.processed||t.done||!await this.checkScope(t))throw Error("请先在已选窗口开启 follow tracks … recover。")
      signal.throwIfAborted()
      if(t.marked)throw Error("当前按同窗记录核对，不能更换原标记。请等待原目标重现，或停止后重新选择。")
      if(t!==this.current||t.done||!this.valid(t)||now()-t.origin>=t.duration||freshness(t)||t.tracker.rebase)throw Error("本次已结束、画面已过期或正在重编，请先查看 /pulse stats。")
      if(!t.latest||t.latest.acquired!==t.newest)throw Error("正在核对新画面，旧位置已撤销。请等本帧读回后重编。")
      if(t.latest.targets.some(r=>r.evidence==="edge"||r.evidence==="overflow"))throw Error("当前画面存在触边或过多候选，请先让所有目标完整进入画面。")
      if(!t.tracker.requestRebase(slots))throw Error("请只列出当前全部撤框项的槽位，不要重复编号。用 /pulse stats 查看状态，或去掉编号重新分配整组。")
      t.rebaseAt=now();t.caption=slots?`等候 ${slots.join("、")} 号重新分离`:"整组重编中 · 暂停旧位置"
      if(t.latest){
        const targets=t.latest.targets.map(row=>slots&&!slots.includes(row.slot)?row:{...row,state:"ambiguous",evidence:"regroup",region:null})
        t.visible=targets.filter(r=>r.region).length
        t.latest={...t.latest,status:t.visible?"following":"searching",reason:t.visible?"match":"uncertain",targets,region:null}
      }
      this.session.app.send({kind:"follow-regroup",id:t.id,source:t.source,...(slots?{slots}:{})})
      return (slots?`仅重编 ${slots.join("、")} 号，其他轨迹继续独立核对。`:"已撤销整组旧位置。")+"5 秒内等分离且连续三帧相符，按从左到右分配新代次，不继承身份或延长观察。"
    }
    const reviewRequest=parseReview(raw);raw=reviewRequest.raw
    const auto=!!pin?.groups
    if(auto){
      if(!/^follow auto(?: |$)/.test(raw))throw Error("自动跟随参数无效。")
      raw=raw.replace(/^follow auto(?: views=[a-z0-9_@,-]+)?(?= |$)/,"follow visual")
    }
    const views=pin?.views
    const find=views?{seconds:pin.seconds,terms:pin.objects}:pin&&!auto?ruleInput(pin):parseFlash(raw)??parseTracks(raw)??parseFast(raw)??parseFind(raw),prior=this.current
    if(find?.again&&(!this.valid(prior)||!prior?.done||!prior.memo||now()>=prior.recallUntil))
      throw Error("没有有效的同窗外观记录。请先用 /pulse follow find 查找色形目标，正常结束后 60 秒内复查。")
    const memory=find?.again?prior.memo:null
    const terms=find?.again?prior.terms:find?.terms
    const match=/^follow(?: (uia|visual|recover))?(?: ([0-9]{1,4},[0-9]{1,4},[0-9]{1,4},[0-9]{1,4}))?(?: seconds=([1-9][0-9]{0,4}))?(?: segment=([1-9][0-9]{0,2}))?$/.exec(raw)
    const intervals=followIntervals(match)
    const recover=match?.[1]==="recover",visual=!!find||recover||match?.[1]==="visual",seconds=find?.seconds??Number(match?.[3]??(visual?12:4))
    const picked=this.selection
    const region=find?[0,0,1000,1000]:match?.[2]?.split(",").map(Number)??(visual&&picked?.id===this.session.bus.epoch&&picked.expires>now()?picked.region:null)
    const area=rect.safeParse(region)
    if((auto||views||find?.flash||find?.hz)&&(this.session.cadence!=="fixed80"||!this.session.precise))throw Error(text("clock"))
    if(find&&!this.session.bus.binding)throw Error("请先选窗并点「仅预览所选窗口」，然后再按描述查找。")
    if(visual&&!this.session.bus.binding)throw Error("请先选窗并点「仅预览所选窗口」，再在预览图拖框。")
    if(visual&&!region&&reviewRequest.config)throw Error("请先准备好原协作命令，在预览图重新拖框后 20 秒内发送，或补上千分选区。")
    if(visual&&!region)throw Error("请在所选窗口的预览图上拖框，20 秒内再输入 /pulse follow visual，或追加左,上,右,下千分坐标。")
    if((!find&&!match)||!area.success||(!visual&&(match?.[3]||match?.[4]))||!Number.isInteger(seconds)||seconds<4||!intervals&&seconds>(find?.extended?maximumTrackSeconds:recover||views&&pin.objects?maxSceneSeconds:60))throw Error("用法：/pulse follow [uia] 左,上,右,下，或 /pulse follow visual [左,上,右,下] [seconds=4–86400] [segment=4–300]。/pulse follow recover [左,上,右,下] [seconds=4–86400] [segment=4–300] 只报告外观候选。客户区千分坐标，例：/pulse follow visual 130,333,280,555。")
    const {bus,life,app}=this.session
    if(!app||!bus.binding||life.signal.aborted)throw Error("请先在采样面板选窗并点「仅预览所选窗口」。")
    if(this.current&&!this.current.done)throw Error("正在观察。请待本段结束，或先 /pulse stop。")
    const even=!!(pin?.objects&&pin.even)
    this.drop(even);this.lastSummary=null;signal.throwIfAborted()
    const t=this.current={recover,intervals,...bus.binding,id:bus.epoch,source:randomUUID(),requestAt:now(),hz:find?.hz,flash:find?.flash,area:find?.area,appearances:0,conflicts:0,adaptive:!!find?.adaptive,region:area.data,terms,again:!!memory,phrase:terms?.find(q=>q.text)?.text,pickId:!find&&visual&&!match[2]?picked.pickId:null,uia:match?.[1]==="uia",visual,seconds,duration:1000*seconds,limit:(find?.flash?(["event","direct","rapid"].includes(find.flash)?120:60):find?.hz??12)*seconds,last:-1,newest:-1,
      extended:!!find?.extended,marked:!!find?.marked,tracker:find?.extended?new RecoveryTracks(find.count,{marked:!!find.marked,auto:!!find.auto}):find?.count?new VisualTracks(find.count):null,switchCount:0,limited:0,counts:{15:0,30:0,60:0},
      started:Promise.withResolvers(),received:0,skipped:0,processed:0,segments:0,paused:0}
    if(views||auto){
      t.viewPin=pin
      if(auto)t.auto={groups:pin.groups.length,fromHistory:pin.fromHistory,route:null,family:0,pixel:0,recovery:0,views:0}
      else{t.viewCount=views.length;t.reported=t.twins=t.adjusted=0}
      if(pin.objects){t.scene=new SceneMemory(pin.objects,pin.condition,seconds);t.even=even}
      t.onChange=()=>{if(this.current===t){this.finish(t,"ruleChanged");this.drop()}}
      pin.signal.addEventListener("abort",t.onChange,{once:true})
    }else if(pin){
      t.rule=pin;t.gate=new LocalReaction(pin.rule)
      t.onChange=()=>{if(t===this.current){this.finish(t,"ruleChanged");this.drop()}}
      pin.signal.addEventListener("abort",t.onChange,{once:true})
    }
    t.started.promise.catch(()=>{});const abort=()=>{if(t===this.current)this.drop()}
    signal.addEventListener("abort",abort,{once:true})
    try{
      t.root=await this.scope();signal.throwIfAborted()
      if(pin&&(pin.signal.aborted||pin.root!==t.root))throw Error(text("ruleChanged"))
      if(pin?.rule?.association==="record"||t.scene&&pin.readerName){
        if(!pin.readerName||!this.resolveReader||!t.root||!this.valid(t))throw Error(text("association"))
        const life=t.readerLife=new AbortController(),controller=AbortSignal.any([signal,pin.signal,life.signal,AbortSignal.timeout(1500)])
        let reader
        const aliases=t.scene?t.terms.map(item=>item.name):undefined
        try{reader=await this.resolveReader(pin.readerName,this.session.agent,t.root,controller,life.signal,aliases)}catch{throw Error(text("association"))}
        if((t.scene?!reader?.sceneAt:!reader?.associationAt)||reader.lifetime?.aborted||reader.motionOwner?.pid!==t.pid||reader.motionOwner?.birth!==t.birth||
          await this.scope()!==t.root||!this.valid(t)||t.done||controller.aborted||reader.lifetime.aborted)throw Error(text("association"))
        t.reader=reader;t.onReader=()=>{if(this.current===t){this.finish(t,"association");this.drop()}}
        reader.lifetime.addEventListener("abort",t.onReader,{once:true})
      }
      if(!t.root||!this.valid(t))throw Error("窗口或工作区已改变。")
      if(reviewRequest.config){
        const saved=views&&!pin.objects&&reviewRequest.config.mode==="hybrid"
        if((!saved&&(!intervals||pin&&!auto))||!visual||terms||!t.root)throw Error("协作仅适用于单目标跟随。")
        t.review=new FollowReview({ctx:this.ctx,agent:this.session.agent,config:reviewRequest.config,
          match:this.match?(query,stop)=>this.match(this.session.agent,query,stop):null,
          alive:()=>this.valid(t)&&!t.done&&(t.origin===undefined||now()-t.origin<t.duration),
          verify:()=>this.checkScope(t)})
        await t.review.prepare(signal)
        if(!await this.checkScope(t))throw Error(text("scope"))
      }
      t.scopeAt=now()
      if(memory&&(t.root!==prior.root||now()>=prior.recallUntil))throw Error("上次查找已失效，请重新描述目标。")
      if(t.phrase){
        t.ocrLife=new AbortController()
        const preparing=preparePhrase(t.ocrLife.signal)
        const cleanup=preparing.then(p=>p.done,()=>null)
        this.children.add(cleanup);cleanup.finally(()=>this.children.delete(cleanup))
        try{t.ocr=await preparing}catch{throw Error(text("ocr"))}
        if(!this.valid(t)||t.done||await this.scope()!==t.root||!this.valid(t))throw Error("窗口或工作区已改变。")
      }
      const failed=()=>this.finish(t,t.flash||t.hz?"noFrame":"worker")
      t.timer=setTimeout(failed,4000)
      t.watch=setInterval(async()=>{
        if(t.checking||t.done)return;t.checking=true
        try{await this.checkScope(t)}finally{t.checking=false}
      },200)
      if(t.flash){
        t.sent=true;const {color,shape}=t.terms[0]
        const second=t.terms[1],anchor=pin?.rule.anchor
        app.send({kind:"follow-flash-start",id:t.id,source:t.source,birth:t.birth,route:t.flash,color,shape,seconds,...(t.area?{area:t.area}:{}),...(anchor?{anchor}:{}),...(pin?.exemplar?{exemplar:pin.exemplar,exampleName:pin.id}:{}),...(second?{otherColor:second.color,otherShape:second.shape}:{}),...(pin?.rule.changePct?{changePct:pin.rule.changePct}:{})})
      }else if(t.hz){
        t.sent=true
        app.send({kind:"follow-start",id:t.id,source:t.source,birth:t.birth,visual:true,uia:false,find:true,region:t.region,
          seconds,hz:t.hz,adaptive:t.adaptive,...(t.tracker?{tracks:true,...(t.extended?{longTracks:true,...(t.marked?{trackUia:true}:{})}:{}),colors:[terms[0].color],shapes:[terms[0].shape]}:{colors:terms.map(q=>q.color),shapes:terms.map(q=>q.shape)})})
      }else{
        const warm=t.even?this.takeWarm(t):null;t.primed=!!warm
        const p=t.child=warm??spawn("python.exe",["-I","-B","-u",t.scene?sceneScript:views?viewScript:terms?finder:script],{windowsHide:true,timeout:t.duration+5000})
        const closed=Promise.withResolvers();this.children.add(closed.promise)
        p.on("error",failed);p.stdin.on("error",failed);p.stderr.resume()
        const output=createInterface({input:p.stdout,crlfDelay:Infinity});output.on("line",l=>this.accept(t,l))
        p.once("close",()=>{output.close();failed();this.children.delete(closed.promise);closed.resolve()})
        const request=t.scene?{views,seconds,groups:pin.objects.map(o=>o.views.length)}:views?{views,seconds,...(t.review?{review:"hybrid"}:{})}:terms?{queries:terms.map(q=>q.text?{glyph:true}:q),previous:memory}:{region:t.region,uia:t.uia,visual,seconds,review:t.review?.config.mode,...(intervals?{segmentSeconds:intervals.span}:{}),...(recover?{recover:true}:{})}
        if(auto)request.groups=pin.groups
        p.stdin.write(JSON.stringify(request)+"\n")
      }
      await t.started.promise;signal.throwIfAborted()
      if(!this.valid(t)||t.done)throw Error(endReason(t))
      if(t.flash)return flashStart(t)
      if(t.scene)return `已开始观察 ${t.terms.map((t,i)=>`${i+1} 号 ${t.name}`).join("、")}，最多 ${seconds} 秒。${seconds>60?"每 30 秒分段汇总有框和撤框帧。":""}${seconds>12?"长遮挡后只作为新片段，不延续旧身份。":""}${t.even?`匀帧 12 档 · ${t.primed?"已用预热":"冷启动"}。`:""}${t.scene.time.rule?`时间条件：${eventText(t.scene.time.rule,t.terms.map(x=>x.name))}。满足时在面板提醒。`:""}${t.records?"已要求匹配同窗记录。缺证据撤框，实例变化终止本轮。":"虚线表示外观候选。仅见局部或位置争用时撤框。"}/pulse stats 查看，Esc 或 /pulse stop 停止。`
      if(t.viewCount&&t.review)return `已加载 ${t.viewCount} 个本地视图，观察 ${seconds} 秒${t.review.notice()}。本轮首次在新图匹配后才可请求，保存的样本不外发。`
      if(t.viewCount)return `已加载 ${t.viewCount} 个视图，观察 ${t.seconds} 秒。两帧匹配后显示虚线候选；多个位置或遮挡时撤框。2.5 秒无匹配即停。/pulse stats 查看，Esc 或 /pulse stop 停止。`
      if(t.adaptive)return `已开始 ${seconds} 秒自适应查找，按描述顺序观察 ${terms.length} 个目标。静止时降至 15 档，移动时最高 60 档，忙时限速。仅看外观，虚线为未确认候选。/pulse stats 查实际反馈；面板 Esc 或 /pulse stop 停止。`
      if(t.extended)return `同貌观察 · ${terms.length} 个目标，最多 ${seconds} 秒，${t.hz} 档。`+
        (t.tracker.auto?"纯视觉自适应。混淆或超时后 30 秒内，完整分离且稳定五帧并满 100 毫秒才按左右顺序另编候选，不继承旧身份。":t.marked?"已选择同窗标记双读。失联后用原标记和三个分离画面复核，换件即停。":"失联撤框；唯一外观最多重找 4 秒。分开后可用 /pulse follow regroup 1,2 仅重编撤框项，或不写编号整组重编。")+
        "编号为代次:槽位。/pulse follow review 可看历史，身份未认证。Esc 或 /pulse stop 停止。"
      if(t.tracker)return `首帧已编号：${terms.length} 个，${seconds} 秒，${t.hz} 档。按首帧从左到右编号。虚线为重现候选，合并或不确定时不报位置。仅看外观，不能证明身份。Esc 或 /pulse stop 停止。`
      if(t.hz)return `快速查找已开始：${terms.length} 个目标，${seconds} 秒，上限 ${t.hz} 帧/秒，仅看外观，不读 UIA。快速模式不能用 again 续查，虚线为未确认候选。面板 Esc 或 /pulse stop 停止，/pulse stats 查实际反馈。`
      if(terms)return `开始 ${seconds} 秒纯视觉${memory?"复查":"查找"}，${terms.length===1?"编号 1":`按描述顺序编号 1–${terms.length}`}，不查 UIA。${t.phrase?"用本机 OCR 定位文字，随后只跟踪字形。":""}失联撤框，金色虚线是未核实身份的外观候选。Esc 或 /pulse stop 停止，pulse_follow 只读。`
      const chunk=intervals?.total>1?`每 ${intervals.span} 秒同窗续接，共 ${intervals.total} 段。` : ""
      if(auto)return `自动跟随 ${seconds} 秒，首帧核对 ${t.auto.groups} 组本地视图，无唯一匹配就用单框跟随和失锁重找。${chunk}${t.review?.notice()??"仅本机观察。"}/pulse stats 查看实际路线。`
      if(t.review)return `已开始 ${seconds} 秒只读观察${t.review.notice()}。${chunk}模型建议需在新画面复核，不能点击。`
      if(recover)return `已开始 ${seconds} 秒外观重找。${chunk}多帧确认，失配时撤框，重现另计新段。不能识别身份或点击。Esc 或 /pulse stop 停止。`
      return `开始 ${seconds} 秒只读跟随。${chunk}客户区选框 ${t.region.join(",")}。${visual?"只看画面，不查 UIA；失联时可重找相似图案并另起候选段，不能证明身份":t.uia?"按同窗 UIA 记录与外观复核，遮挡后仅在两者一致时另开新段":"仅按外观，失联后停止"}。面板内 Esc 或 /pulse stop 停止。模型可用 pulse_follow 查询候选或结束原因，不发送画面或控件内容。结束后约 60 秒内可查摘要，不能获取旧位置。`
    }catch(e){abort();throw e}finally{signal.removeEventListener("abort",abort)}
  }
  async checkScope(t){
    if(!this.valid(t)||!t.root)return false
    const root=await this.scope().catch(()=>null)
    if(this.current!==t)return false
    if(this.valid(t)&&t.root===root){t.scopeAt=now();return true}
    this.finish(t,"scope");this.drop();return false
  }
  finalSummary(){
    const value=this.lastSummary
    if(!value)return ""
    const {bus,life}=this.session
    if(life.signal.aborted||!value.root||bus.epoch!==value.epoch||bus.binding?.pid!==value.pid||bus.binding?.birth!==value.birth){this.lastSummary=null;return ""}
    if(value.expires<=now()){this.lastSummary=null;return ""}
    return value.text
  }
  async checkedSummary(){
    const t=this.current
    if(!t){
      const cached=this.lastSummary
      if(!cached||!this.finalSummary())return ""
      const scope=await this.scope().catch(()=>null)
      if(scope!==cached.root||cached!==this.lastSummary||this.current){if(cached===this.lastSummary)this.lastSummary=null;return ""}
      return this.finalSummary()
    }
    if(!await this.checkScope(t)||!this.valid(t)||t.done&&now()>=t.historyUntil)return ""
    return this.summary()
  }
  async read(signal){
    const t=this.current;if(!this.valid(t)||!t.root)return empty()
    if(!await this.checkScope(t))return empty()
    signal.throwIfAborted()
    if(!this.valid(t)||t.done&&now()>=t.historyUntil)return empty()
    if(t.flash)return flashReport(t)
    const data=t.latest,age=data?now()-data.acquired:Infinity,superseded=t.visual&&data&&data.acquired<t.newest
    const valid=age>=0&&age<(t.visual?120:190)&&!superseded&&!t.done
    const status=t.done?(t.reason==="end"?"ended":"stopped"):freshness(t)??(!data||superseded?"waiting":valid?data.status:"stale")
    return {status,reason:t.done?t.reason:valid?data.reason:status,uia:t.uia||!!t.marked,ageMs:valid?Math.round(age):null,
      ...(t.visual?{mode:t.auto?"auto":t.recover?"recover":t.scene?"scene":t.viewCount?"views":t.tracker?"tracks":t.hz?"fast":t.terms?"find":"visual",limitSeconds:t.seconds,scale:valid?data.scale??null:null,switches:t.switches??0,elapsedMs:t.elapsedMs??null,endedBy:t.endedBy??null,appearanceOnly:!t.marked}:{}),
      ...(t.observation?{observation:structuredClone(t.observation)}:{}),
      ...(t.auto?{automatic:{...t.auto}}:{}),
      ...(t.intervals?{intervals:structuredClone(t.intervals)}:{}),
      ...(t.review?{review:t.review.summary()}:{}),
      ...(t.scene?{scene:{...t.scene.describe(valid?data:null),...(t.records?{records:t.records.report(valid?data.recordState:null)}:{})},...(t.even?{scenePace:"even",preheated:!!t.primed}:{})}:{}),
      ...(t.viewCount&&!t.scene?{appearance:{count:t.viewCount,reported:t.reported,ambiguous:t.twins,updates:t.adjusted,
        view:valid?data.view:null,angle:valid?data.angle:null,ratio:valid?data.ratio:null}}:{}),
      ...(t.extended&&valid&&!t.tracker.rebase&&t.tracker.relative?.length?{relativeMotion:t.tracker.relative.map(row=>({...row,
        slots:[...row.slots],tracks:[...row.tracks]}))}:{}),
      ...(t.tracker?{tracking:t.extended?(t.trackStats?structuredClone(t.trackStats):t.tracker.report()):{...(t.trackStats??t.tracker.stats)}}:{}),
      ...(t.hz?{requestedHz:t.hz,budget:t.limit,received:t.received,feedbackHz:this.rate(t)}:{}),
      ...(t.adaptive?{adaptive:true,scheduledHz:valid?t.pacing?.rate??null:null,paceReason:valid?t.pacing?.reason??null:null,
        paceCounts:{...t.counts},paceSwitches:t.switchCount,loadLimited:t.limited}:{}),
      ...(t.terms?{count:t.terms.length,targets:valid?t.scene?t.scene.annotate(data.targets):data.targets.map(x=>({...x,region:x.region?.slice()??null})):[],
        summary:(t.tracks??[]).map(item=>({...item})),
        rechecked:t.again,canRecheck:!!t.memo&&t.done===true&&t.recallUntil>now(),localText:!!t.phrase}:{}),
      frames:t.processed,skipped:t.skipped,segments:t.segments,paused:t.paused,region:valid?data.region:null,
      actionable:false,identityVerified:false,notice:t.marked?"只给出本帧画面与两次同窗标记相符的候选。无身份或点击许可。":t.records?"仅在本帧完整外观与应用记录一致时提供候选。应用证据不是身份认证，不授权操作。":"最近一次窗口观察，区域为千分坐标。失联期间无位置，恢复另计，不能核实身份或执行。"}
  }
  rate(t){
    const elapsed=t.done&&t.reason==="end"?t.duration:t.done?t.elapsedMs:now()-t.origin
    return elapsed>=250?Math.round(Math.min(t.hz,t.processed*1000/elapsed)*10)/10:null
  }
  summary(){
    const t=this.current;if(!this.valid(t)||t.done&&now()>=t.historyUntil)return ""
    if(t.flash)return flashText(t,t.done&&t.reason==="end"?(t.endedBy==="budget"?"帧预算用完":"时间到"):endReason(t))
    const why=freshness(t)
    if(t.hz){
      const rate=this.rate(t),label=t.done&&t.reason==="end"?(t.endedBy==="budget"?"帧预算用完，已恢复普通预览":"时间到，已恢复普通预览"):
        !t.done&&why==="stale"?"位置已过期，等待新帧":why?text(why):t.latest?.acquired===t.newest?t.caption:"正在核对新画面，暂无位置"
      const visible=(t.tracks??[]).map(v=>`${v.slot} 号可见 ${v.visible} 帧`).join("、")
      if(t.adaptive){
        const avg=rate===null?"平均反馈计算中":`平均反馈 ${rate} 次/秒`
        return `快速查找 · ${label} · 自动调速 · 切换 ${t.switchCount} 次 · 限速建议 ${t.limited} 次 · 已反馈 ${t.processed} 帧（全程上限 ${t.limit}） · ${avg}${visible?" · "+visible:""}`
      }
      if(t.extended){
        const q=t.trackStats??t.tracker.report()
        const slots=q.slots.map(r=>`${badgeName(r)} 可见 ${r.visible} 帧，撤框 ${r.withheld} 帧`).join("；")
        return [`同貌跟踪 · ${label} · 反馈 ${t.processed} 帧，${q.mode==="uia-records"?"原标记候选 "+q.recordRecoveries:"长遮挡候选 "+q.longRecoveries} 次`,
          slots,`重编 ${q.renumbered} 次（部分 ${q.partialRegroups} 次），超时 ${q.regroupTimeouts} 次。身份未核验。`,
          describeMotion(q.motion),"/pulse follow review 查分代记录。以下为最近十个 30 秒窗口。",...segmentCounts(t)].join("\n")
      }
      if(t.tracker){const q=t.trackStats??t.tracker.stats;return `同色轨迹 · ${label} · ${t.processed} 帧 · 候选恢复 ${q.recovered} 次 · 未报位置 ${q.unknown} 次（逐目标逐帧） · ${visible||"暂无位置"} · 仅看外观`}
      const pace=`上限 ${t.hz} 帧/秒`
      return `快速查找 · ${label} · ${pace} · 反馈 ${t.processed}/${t.limit} 帧${rate===null?"":` · ${rate} 次/秒`}${visible?" · "+visible:""}`
    }
    if(t.scene){
      const info=t.scene.describe(null)
      const recent=info.time.history.events.slice(-6).map(e=>recentEvent(e,t.terms.map(x=>x.name))).join("、")
      const visible=t.done?endReason(t):why?text(why):t.latest?.acquired===t.newest&&t.latest?t.caption:"等待当前画面"
      const periods=segmentCounts(t)
      return [`多对象 · ${visible} · ${t.processed} 帧`,...periods,...(t.records?[`记录相符 ${t.records.counts.matched} 帧 · 证据不足 ${t.records.counts.missing} · 歧义 ${t.records.counts.ambiguous} · 过期 ${t.records.counts.stale} · 变更 ${t.records.counts.changed}`]:[]),...info.history.map((q,i)=>`${q.name}：有框 ${t.tracks?.[i]?.visible??0}，局部 ${q.partial}，竞争 ${q.conflicts}，换外观 ${q.changes}`),...info.advice,`事件提醒 ${info.time.history.alerts} 次 · 近期 ${recent||"暂无"}`].join("\n")
    }
    if(t.auto){
      const a=t.auto,label={pixel:"单框跟随",recovery:"失锁重找",views:"已匹配视图组"}[a.route]??"核对新画面"
      return `${t.done?text(t.reason):label} · 单框 ${a.pixel} 帧 / 重找 ${a.recovery} 帧 / 视图 ${a.views} 帧${t.review?.describe(t.done)??""}`
    }
    if(t.viewCount&&!t.review)return `外观视图 ${t.viewCount} 个 · ${t.done?endReason(t):why?text(why):t.latest?.acquired!==t.newest?"等待新帧":t.latest?.region?"外观候选，身份未知":"暂不报位置"} · ${t.processed} 帧 · 给框 ${t.reported} 次 · 竞争 ${t.twins} 次 · 临时校准 ${t.adjusted} 次`
    if(t.review){
      if(t.done)return `协作观察 · ${text(t.reason)} · ${t.review.describe(true)}`
      const visible=t.latest?.acquired===t.newest&&t.latest?.region&&!why
      return `协作观察 · ${visible?"当前有外观候选":"暂无位置"} · ${t.review.describe()} · ${t.processed} 帧`
    }
    if(!t.done&&t.intervals?.total>1){
      const h=t.intervals
      return `实时跟随 · 第 ${h.index}/${h.total} 个观察时段 · 本段有框 ${h.visible} 帧，撤框 ${h.withheld} 帧 · ${why?text(why):!t.latest||t.latest.acquired<t.newest?"等待新画面":text(t.latest.reason)}`
    }
    if(!why&&t.visual&&t.latest&&t.latest.acquired<t.newest)return "实时跟随 · 正在核对新画面，暂无位置"
    if(t.terms)return `视觉查找 · ${why?text(why):t.caption??(t.phrase?"正在读文字":"等待首帧")} · ${t.processed} 帧${t.done&&t.memo&&t.recallUntil>now()?` · ${Math.ceil((t.recallUntil-now())/1000)} 秒内可用 /pulse follow again 复查`:""}`
    if(!why&&t.visual&&t.latest?.status==="searching")return `实时跟随 · ${text(t.latest.reason)}，暂无位置`
    if(!why&&t.visual&&t.segments>1)return `实时跟随 · 第 ${t.segments} 段 · 外观候选，未确认身份`
    if(t.done&&t.visual)return `实时跟随 · ${text(t.reason)} · ${t.elapsedMs} ms · ${t.processed} 帧 · ${t.switches??0} 次换尺度${t.observation?` · 失锁 ${t.observation.breaks} 次，重新给出候选 ${t.observation.reacquired} 次，未确认身份`:""}`
    return `实时跟随 · ${why?text(why):t.latest?text(t.latest.reason):"等待首帧"} · ${t.processed} 帧 / ${t.segments} 段`
  }
}

export function followTool(find){
  return {name:"pulse_follow",description:"Read a user-started observation. /pulse flash 红色圆形 reports historical appearances only; /pulse react reports counts only. source=direct or rapid supports an optional area in client thousandths. No capture, app writes or click permission. /pulse follow find 蓝色方块、红色圆形 [seconds=N] shows up to 8 numbered targets; only active targets have positions. Same hue: /pulse follow tracks 红色方块 count=2 (2..8); recover [uia|auto] before fps/seconds extends to 1800 s; auto may reseed lost slots as a new generation after 5 disjoint frames and 100 ms; uia requires native record markers, no fallback. User follow regroup [1,2] relabels all or only withheld slots. Labels are generation:slot. follow review [slot=N] reports history. relativeMotion is same-frame only; tracking.relations/events/windows are historical; motion is measured on accepted consecutive observations only, no forecast boxes, identity or actions. Optional /pulse follow fast with distinct colors, fps=auto for 15/30/60 target rates: stats report actual feedbackHz, no identity or actions. User /pulse follow scene A=key,alternate B=key [records=NAME] [pace=even] [seconds=4..300] associates 2 to 8 objects; targets and scene.relations need fresh same-frame evidence. scene.time.current needs fresh evidence. scene.time.history includes at most 64 historical changes and alerts. scene.history, scene.windows (30s frame counts for durations over 60s) and advice are historical. Optional scene.records reports per-frame corroboration, never authorization. Single-target /pulse follow auto [views=key,key] [seconds=N] after a fresh selection chooses previously matched views or pixel tracking locally. Optional review=hybrid share=events|images goal=... . Saved views: /pulse follow views key[,key] after preview; only appearance candidates. Visual (no UIA): drag on preview, /pulse follow visual [seconds=4..86400] [segment=4..300]. A reappearance is a new candidate. Optional /pulse follow recover [seconds=4..86400] [segment=4..300] requires multiple frames. Interval counters are historical and never extend total time. Strict: /pulse follow [uia] left,top,right,bottom (0..1000).",
    parameters:{type:"object",additionalProperties:false,properties:{}},output:{schema:{type:"object"},render:(_,v)=>[{type:"text",text:JSON.stringify(v)}]},
    async execute(input,{agent,signal}){
      if(!input||Array.isArray(input)||typeof input!=="object"||Object.keys(input).length)throw Error("只能读取现有跟随，不能从模型发起或更改选窗。")
      return find(agent)?.follow?.read(signal)??empty()
    }}
}
