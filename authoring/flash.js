import {z} from "zod"
import {parseFast} from "./find.js"
import {describeRule,states,qualities,validGrade} from "./reaction.js"
import {validStage} from "./stage-memory.js"
import {motionStatus,validMotion} from "./identity-memory.js"
import {usesRefs} from "./patterns.js"
import {now} from "./sense/native.js"
import {reasonText as contextReason} from "./context-policy.js"

export const firstFlashMs=1200
const help="用法：/pulse flash 红色圆形 [source=event|direct|rapid|auto|60] [seconds=4–60]。直接读回可加 area=左,上,右,下（客户区千分值）。"
export function parseFlash(raw){
  if(!/^flash(?: |$)/.test(raw))return null
  if(raw.length>140||/[\r\n]/.test(raw))throw Error(help)
  const terms=raw.split(/ +/).slice(1),name=terms.shift(),options=new Map()
  for(const t of terms){
    const m=/^(source|seconds|area)=([^= ]+)$/.exec(t)
    if(!m||options.has(m[1]))throw Error(help)
    options.set(m[1],m[2])
  }
  const route=options.get("source")??"event",time=options.get("seconds")??"8"
  if(!["event","direct","rapid","auto","60"].includes(route)||!/^([4-9]|[1-5][0-9]|60)$/.test(time))throw Error(help)
  let area
  if(options.has("area")){
    const v=options.get("area")
    if(!mapped(route)||!/^\d{1,4}(?:,\d{1,4}){3}$/.test(v))throw Error("局部观察需 source=direct 或 source=rapid，例：area=0,0,700,1000。")
    area=v.split(",").map(Number)
    if(area.some(n=>n>1000)||area[0]>=area[2]||area[1]>=area[3])throw Error("区域须在客户区内，按左、上、右、下千分值填写。")
  }
  let q;try{q=parseFast("follow fast "+name)}catch{throw Error(help)}
  if(q.terms.length!==1)throw Error(help)
  return {terms:q.terms,flash:route,seconds:Number(time),again:false,...(area?{area}:{})}
}
const ms=z.number().finite(),counter=z.number().int().min(0).max(10000000)
const packet=z.strictObject({kind:z.literal("follow-flash"),source:z.string().max(64),id:counter,ordinal:counter,
  other:z.enum(states).optional(),quality:z.enum(qualities).optional(),
  rejectedBy:z.enum(["color","edge","both"]).optional(),
  stage:z.number().int().min(0).max(6).optional(),
  travel:motionStatus.optional(),
  hitBox:z.array(z.number().int().min(0).max(1000)).length(4).optional(),
  grade:z.enum(["strong","normal","partial","other"]).optional(),
  refMask:z.number().int().min(0).max(3).optional(),
  acquired:ms,stamp:ms,ready:ms,sent:ms,state:z.enum(states),edge:z.boolean(),screened:z.boolean().optional(),skip:counter,signals:counter})
const routes={event:"窗口帧事件",direct:"直接读回",rapid:"短间隔读回",auto:"自动调速",60:"固定 60 档"}
const mapped=route=>route==="direct"||route==="rapid"
function routeText(t){return routes[t.flash]+(mapped(t.flash)?(t.area?" · 仅选区":" · 整客户区"):"")+(t.minimum?` · 间隔设置 ${t.minimum} ms`:"")}
export function flashStart(t){
  const ready=`${routeText(t)}，首帧就绪用时 ${t.setupMs} ms`
  const limit=`从启动采集起最多 ${t.seconds} 秒或 ${t.limit} 帧，先到即停。`
  const stop="常规预览暂停；/pulse stats 查记录，面板 Esc 或 /pulse stop 停止。"
  if(t.rule){
    const rule=t.rule.rule,tip=rule.pattern?"采集整客户区，局部核对。误报时先停止，用 /pulse patterns 检查"+(rule.pattern.refs.length?"目标与参照。":"目标示范。"):
      rule.anchor?"仅检查局部纹理。":""
    return `规则 ${t.rule.id}@${t.rule.rev} 已就绪（${ready}）。${describeRule(rule)}。${limit}${tip}触发不代表应用确认。${stop}`
  }
  return `短闪观察已就绪（${ready}），${limit}${t.area?"仅在选区内计数，触边不计。":""}先消失再唯一出现才计数。${stop}`
}
export function flashReport(t){
  return {mode:"flash",route:t.flash,status:t.done?(t.reason==="end"?"ended":"stopped"):t.processed?"watching":"waiting",
    reason:t.reason??null,frames:t.processed,appearances:t.appearances,ambiguousFrames:t.conflicts,skipped:t.skipped,
    ...(mapped(t.flash)?{scope:t.area?"area":"client",screenedFrames:t.screened??0,boundaryFrames:t.boundaries??0}:{}),
    ...(t.minimum?{requestedIntervalMs:4,intervalSettingMs:t.minimum}:{}),
    ...(t.rule?.rule.pattern?.stages?{prefaceFrames:t.prefaceFrames??0}:{}),
    ...(t.rule?{rule:{id:t.rule.id,rev:t.rule.rev,when:t.rule.rule.when,...t.gate.report(),
      ...(t.rule.rule.pattern?{referenceRejects:t.rule.rule.pattern.refs.map((_,i)=>t.refRejects?.[i]??0)}:{})}}:{}),
    setupMs:t.setupMs??null,endedBy:t.endedBy??null,budget:t.limit,
    elapsedMs:t.elapsedMs??(t.origin===undefined?0:Math.max(0,Math.round(now()-t.origin))),limitSeconds:t.seconds,
    lastAppearanceMs:t.lastHit??null,region:null,actionable:false,identityVerified:false,uia:false,
    notice:t.rule?.rule.association==="record"?"只报告历史实例记录是否连续，不证明当前身份或应用已执行。":t.rule?"appearances 统计原始出现，rule.triggers 才是规则触发。两者都不代表应用已执行。":"仅为历史观察计数。最后出现时间相对采集起点，不能证明目标目前仍在或操作成功。"}
}
export function contextText(context,done){
  const q=context.report(),why=contextReason[q.reason]
  if(q.reason==="warming")return done?`未评估，保留 ${q.initial} ms`:`先用 ${q.initial} ms，等候 13 帧`
  if(q.revertedAt)return `曾采用 ${q.selected} ms，第 ${q.revertedAt} 帧因${why}撤回至 ${q.initial} ms`
  if(q.selected!==null)return `按情境从 ${q.initial} 调至 ${q.selected} ms`
  return `保留原预算 ${q.initial} ms：${why}`+(context.observedStop?`；随后${contextReason[context.observedStop.reason]}，未换档`:"")
}
export function flashText(t,label){
  const status=t.done?label:!t.processed?"准备首帧":t.rule?t.gate.status(t.previous):t.previous==="boundary"?"图案触边，请留出边距":t.previous==="ambiguous"?"多个匹配，待消失":t.previous==="present"?"已见图案，待消失":"等图案出现"
  const elapsed=t.elapsedMs??(t.origin===undefined?0:Math.max(0,Math.round(now()-t.origin)))
  if(t.rule){
    const g=t.gate,r=t.rule.rule
    const details=r.pattern?.refs.map((_,i)=>t.refRejects?.[i]??0)
    const budget=g.budget?.report()
    const reason=budget?.lastDecision?.reason
    const reasonText={direct:"强匹配，预计等候超预算",evidence:"强度或缺席证据不足",cadence:"帧距样本不足或不稳",spent:"本帧已到预算",room:"可等下一帧",recover:"疑似后必须复查"}
    const steps=g.stages?.counts
    const a=g.association?.report()
    const extra=[g.context&&contextText(g.context,t.done),
      a&&(a.mode==="record"?`实例连续 ${a.corroborated} · 记录不一致 ${a.changed} · 未知 ${a.unknown} · 歧义 ${a.ambiguous}`:`仅视觉 ${a.visualOnly}，身份未知`),
      a&&`移动帧 ${a.moved} · 超界 ${a.jumps}`,
      steps&&`前奏 ${t.prefaceFrames??0} 帧 · 主终态 ${steps.primary}，备选终态 ${steps.alternative} · 空白 ${steps.occluded}，恢复 ${steps.resumed}，恢复后触发 ${steps.hiddenHits} · 中断 ${steps.interrupted}`,
      budget&&`单帧 ${budget.single}，复查 ${budget.reviewed}（其中连续恢复 ${budget.multiRecovered}）`,
      reason&&`上次选择：${reasonText[reason]}`,
      budget&&`中断 ${budget.interrupted} · 疑似超限 ${budget.limitHits} · 缺席过旧 ${budget.oldBaselines} · 复查超时 ${budget.reviewTimeouts}`,
      r.pattern&&`轮廓不确定 ${t.conflicts}`,usesRefs(r)&&`参照异常 ${g.rejected}${details?.length?"（依次 "+details.join(" / ")+"）":""}`,
      r.pattern?.evidence&&`色差拒绝 ${g.colorRejects} · 边缘拒绝 ${g.edgeRejects}`,
      r.pattern?.review&&`疑似恢复 ${g.recovered} · 复查中断 ${g.interrupted} · 超时 ${g.expired} · 缺席过旧 ${g.oldBaseline}`,
      r.pair&&`次目标冲突 ${g.secondAmbiguous} · 触边 ${g.secondBoundary}`,
      r.pair?.mode==="then"&&`超时 ${g.timedOut}`,(r.anchor||r.pair||r.pattern)&&`跳帧重置 ${g.gaps}`].filter(Boolean)
    return [`规则 ${t.rule.id}@${t.rule.rev}`,status,`触发 ${g.fired} 次`,`${t.processed} 帧`,...extra,
      `冷却略过 ${g.cooling}`,`过期 ${g.stale}`,`${(elapsed/1000).toFixed(1)} 秒`].join(" · ")
  }
  return `短闪观察 · ${routeText(t)} · ${status} · 出现 ${t.appearances} 次 · ${t.processed} 帧 · 冲突 ${t.conflicts}${t.area?` · 触边 ${t.boundaries??0}`:""} · 跳过 ${t.skipped} · ${(elapsed/1000).toFixed(1)} 秒`
}
export function flashEvent(live,t,msg){
  const p=packet.safeParse(msg);if(!p.success||t.origin===undefined)return live.finish(t,"protocol")
  const f=p.data,at=now(),event=t.flash==="event"||mapped(t.flash),edge=(!t.quality||t.quality==="ok")&&t.previous==="absent"&&f.state==="present"
  const spec=t.rule?.rule
  const references=spec?.pattern?.refs.length??0
  const mode=spec?.pattern?.evidence
  if(!validStage(spec?.pattern?.stages,f.state,f.quality,f.rejectedBy,f.stage))return live.finish(t,"protocol")
  if(!validMotion(spec?.association,f.stage,f.quality,f.travel))return live.finish(t,"protocol")
  if((spec?.association==="record"&&f.stage>0)!==(f.hitBox!==undefined))return live.finish(t,"protocol")
  if(spec?.pattern?.adaptive?!validGrade(f.state,f.quality,f.rejectedBy,f.grade):f.grade!==undefined)return live.finish(t,"protocol")
  if(f.rejectedBy&&(!mode||f.state!=="ambiguous"||f.quality&&f.quality!=="ok"||mode!=="both"&&f.rejectedBy!==mode))return live.finish(t,"protocol")
  if(references?f.refMask===undefined||f.refMask>=(1<<references)||f.quality!==(f.refMask?"changed":"ok"):f.refMask!==undefined)return live.finish(t,"protocol")
  if(!!spec?.pair!==(f.other!==undefined)||!!(spec&&usesRefs(spec))!==(f.quality!==undefined))return live.finish(t,"protocol")
  if(f.quality&&f.quality!=="ok"&&(!t.processed||f.state!=="absent"||f.other&&f.other!=="absent"||f.edge||f.screened))return live.finish(t,"protocol")
  if((f.state==="boundary"||f.other==="boundary")&&!t.area&&!spec?.pair)return live.finish(t,"protocol")
  if(mapped(t.flash)!==(f.screened!==undefined)||f.screened&&f.state!=="absent")return live.finish(t,"protocol")
  if(f.ordinal!==t.received+1||f.ordinal>t.limit||f.acquired<=t.last||f.acquired<t.origin||f.ready<f.acquired||f.sent<f.ready||f.sent>at+3||
     f.stamp-f.acquired>50||f.acquired-f.stamp>=120||!event&&f.stamp!==f.acquired||f.edge!==edge||f.skip<t.skipped||
     event&&t.sourceTime!==undefined&&f.stamp<=t.sourceTime)return live.finish(t,"protocol")
  if(at>=t.origin+t.duration)return live.finish(t,"end")
  if(at-Math.min(f.acquired,f.stamp)>=120)return live.finish(t,"stale")
  if(!t.processed){
    if(at-t.origin>=firstFlashMs)return live.finish(t,"noFrame")
    clearTimeout(t.timer)
    t.timer=setTimeout(()=>live.finish(t,"end"),Math.max(1,t.duration+t.origin-at))
    t.setupMs=Math.max(0,Math.round(at-t.requestAt))
  }
  if(references){
    t.refRejects??=Array(references).fill(0)
    for(let i=0;i<references;i++)if(f.refMask&(1<<i))t.refRejects[i]++
  }
  const gap=f.skip>t.skipped
  t.received++;t.processed++;t.skipped=f.skip;t.sourceTime=f.stamp;t.last=f.acquired
  const changed=f.state!==t.previous||t.other!==f.other||t.quality!==f.quality||gap
  t.previous=f.state;t.other=f.other;t.quality=f.quality
  if(f.state==="ambiguous"&&f.stage>0)t.prefaceFrames=(t.prefaceFrames??0)+1
  else if(f.state==="ambiguous")t.conflicts++
  if(f.state==="boundary")t.boundaries=(t.boundaries??0)+1
  if(f.screened)t.screened=(t.screened??0)+1
  if(edge){t.appearances++;t.lastHit=Math.round(Math.max(0,f.acquired-t.origin))}
  let evidence
  if(spec?.association==="record"){
    if(!t.instance||t.reader?.lifetime.aborted)return live.finish(t,"association")
    const g=t.gate.stages,needs=g.level>0||g.armed&&f.stage===1
    evidence=needs?t.instance.read(f,at):"idle"
    if(t.done||!live.valid(t)||t.reader?.lifetime.aborted)return
    if(needs&&now()-Math.min(f.acquired,f.stamp)>40)evidence="unknown"
    if(now()>=t.origin+t.duration)return live.finish(t,"end")
  }
  const fired=t.gate?.step(f.state,f.acquired-t.origin,Math.max(0,at-Math.min(f.stamp,f.acquired)),f.other,f.quality,gap,f.stamp-t.origin,f.rejectedBy,f.grade,f.grade?Math.max(0,f.sent-Math.min(f.stamp,f.acquired)):undefined,f.stage,f.travel,evidence)
  if(t.instance&&!t.gate.stages.level)t.instance.clear()
  if(fired||changed||f.stage!==undefined&&f.stage!==t.previousStage||["confirming","timeout","reviewTimeout","tentative","reviewing","rejected","interrupted","oldBaseline","uncertainLimit","clockReset","rearmed"].includes(t.gate?.outcome)||!t.updated||at-t.updated>=500){
    t.previousStage=f.stage;t.updated=at;live.session.app.send({kind:"follow-flash-info",id:t.id,source:t.source,ordinal:f.ordinal,
      ...(fired?{reaction:t.gate.fired,...(t.gate.route?{decision:t.gate.route}:{})}:{}),text:flashText(t)+" · 面板 Esc 停止"})
  }
  if(t.processed===1)t.started.resolve()
  if(t.received===t.limit)live.finish(t,"end","budget")
}
