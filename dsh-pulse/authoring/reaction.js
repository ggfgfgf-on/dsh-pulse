import {z} from "zod"
import {parseFast} from "./find.js"
import {patternSpec,usesRefs} from "./patterns.js"
import {ReviewBudget} from "./review-budget.js"
import {StageMemory,validStage} from "./stage-memory.js"
import {Association,motionStatus,instanceStatus,validMotion} from "./identity-memory.js"
import {ContextPolicy,baseline} from "./context-policy.js"
import {preference} from "./policy-choice.js"

const unit=z.number().int().min(0).max(1000)
const area=z.tuple([unit,unit,unit,unit]).refine(([l,t,r,b])=>l<r&&t<b)
export const states=["absent","present","ambiguous","boundary"]
export const qualities=["ok","flat","changed"]
const name=z.string().min(1).max(16)
const pair=z.discriminatedUnion("mode",[
  z.strictObject({mode:z.literal("both"),target:name}),
  z.strictObject({mode:z.literal("then"),target:name,withinMs:z.number().int().min(10).max(5000)})
])
function colorTerm(target){
  if(!/^([红橙黄绿青蓝紫粉])色?(圆形|圆点|圆|方块|正方形|矩形|长方形|色块|图案)?$/.test(target))return null
  try{const a=parseFast("follow fast "+target).terms;return a.length===1?a[0]:null}catch{return null}
}
export const ruleSpec=z.strictObject({
  target:name,area:area.optional(),anchor:area.optional(),pair:pair.optional(),source:z.enum(["direct","rapid"]).default("direct"),
  pattern:patternSpec.optional(),
  contextProfile:preference.optional(),
  association:z.enum(["motion","record"]).optional(),
  changePct:z.number().int().min(1).max(80).optional(),when:z.enum(["appear","clear"]).default("appear"),
  confirmFrames:z.number().int().min(1).max(4).default(1),cooldownMs:z.number().int().min(0).max(5000).default(0),
  maxAgeMs:z.number().int().min(5).max(120).default(120)
}).refine(rule=>{
  if(rule.association&&(!rule.pattern?.stages||rule.maxAgeMs!==120))return false
  if(rule.pattern?.stages){
    const p=rule.pattern
    if(rule.source!=="rapid"||rule.when!=="appear"||rule.confirmFrames!==1||rule.cooldownMs!==0||
      p.refs.length!==2||p.evidence!=="both"||p.review||p.adaptive||rule.contextProfile)return false
  }
  if(rule.contextProfile){
    const spec=rule.pattern?.adaptive
    if(rule.source!=="rapid"||rule.maxAgeMs!==120||rule.cooldownMs!==0||!spec||spec.budgetMs!==baseline(rule.contextProfile)||spec.withinMs!==72||spec.maxUncertain!==4)return false
  }
  if(rule.pattern)return rule.target==="示范图案"&&!rule.area&&!rule.pair&&!rule.anchor&&rule.changePct===undefined&&
    (!rule.pattern.review||rule.when==="appear"&&rule.confirmFrames===1)&&
    (!rule.pattern.adaptive||!rule.pattern.review&&rule.pattern.evidence==="both"&&rule.pattern.refs.length===2&&
      rule.when==="appear"&&rule.confirmFrames===1&&rule.pattern.adaptive.budgetMs<=rule.pattern.adaptive.withinMs)
  if(rule.target==="画面变化")return !rule.pair&&!!rule.area&&rule.changePct!==undefined
  const a=colorTerm(rule.target)
  if(rule.changePct!==undefined||!a)return false
  if(!rule.pair)return true
  const b=colorTerm(rule.pair.target)
  return !!b&&a.color!==b.color&&(rule.pair.mode!=="then"||rule.when==="appear")
})
export const frameBatch=z.array(z.strictObject({ms:z.number().int().min(0).max(60000),state:z.enum(states),
  stage:z.number().int().min(0).max(6).optional(),
  travel:motionStatus.optional(),evidence:instanceStatus.optional(),
  rejectedBy:z.enum(["color","edge","both"]).optional(),
  grade:z.enum(["strong","normal","partial","other"]).optional(),nativeMs:z.number().finite().min(0).max(5000).optional(),
  other:z.enum(states).optional(),quality:z.enum(qualities).optional(),gap:z.boolean().optional(),ageMs:z.number().int().min(0).max(5000).optional()}))
  .min(1).max(128).refine(rows=>rows.every((r,i)=>!i||rows[i-1].ms<r.ms))

export function validGrade(state,quality,rejectedBy,grade){
  if(state==="present")return quality==="ok"&&!rejectedBy&&(grade==="normal"||grade==="strong")
  if(grade==="partial")return state==="ambiguous"&&quality==="ok"&&!rejectedBy
  return grade==="other"
}
const uncertain=s=>s==="ambiguous"||s==="boundary"
// Replay and live both consume acquired samples. A missing frame is never evidence of disappearance.
export class LocalReaction {
  constructor(spec){
    this.spec=ruleSpec.parse(spec);this.want=this.spec.when==="appear"?"present":"absent"
    this.reset();this.last=null;this.fired=0;this.cooling=0;this.stale=0
    this.rejected=0;this.timedOut=0;this.gaps=0;this.secondAmbiguous=0;this.secondBoundary=0
    this.oldBaseline=0;this.reviewed=0;this.recovered=0;this.interrupted=0;this.expired=0;this.colorRejects=0;this.edgeRejects=0
    if(this.spec.pattern?.adaptive)this.budget=new ReviewBudget({...this.spec.pattern.adaptive})
    if(this.spec.contextProfile)this.context=new ContextPolicy(this.spec.contextProfile,this.budget.spec.budgetMs)
    if(this.spec.pattern?.stages)this.stages=new StageMemory(this.spec.pattern.stages)
    if(this.spec.association)this.association=new Association(this.spec.association)
  }
  reset(){
    this.armed=false;this.streak=0;this.lead=null
    this.tentative=null;this.firstClear=null;this.lastAbsent=null
  }
  // A single uncertain onset may bridge to two clear samples; it never counts as a match.
  reviewOnset(state,stamp,review){
    if(state==="absent"){
      if(this.firstClear!==null||this.tentative!==null)this.interrupted++
      this.reset();this.armed=true;this.lastAbsent=stamp;return false
    }
    if(!this.armed)return false
    if(state==="ambiguous"){
      if(review.recover&&this.firstClear===null&&this.tentative===null&&stamp>this.lastAbsent&&stamp-this.lastAbsent<=review.withinMs){
        this.tentative=stamp;this.outcome="tentative";return false
      }
      if(review.recover&&this.tentative===null&&this.firstClear===null&&stamp-this.lastAbsent>review.withinMs){
        this.oldBaseline++;this.outcome="oldBaseline"
      }else this.outcome="interrupted"
      this.interrupted++;this.reset();return false
    }
    const begin=this.tentative??this.firstClear
    if(begin!==null&&(stamp<=begin||stamp-begin>review.withinMs)){
      this.expired++;this.reset();this.outcome="reviewTimeout";return false
    }
    this.outcome="reviewing"
    if(this.firstClear===null){this.firstClear=stamp;return false}
    if(stamp-this.firstClear<4)return false
    return true
  }
  step(state,ms,ageMs,other,quality,gap=false,sourceMs=ms,rejectedBy,grade,nativeMs,stage,travel,evidence){
    const {pair,pattern,confirmFrames,cooldownMs,maxAgeMs}=this.spec,anchor=usesRefs(this.spec)
    if(!!pair!==(other!==undefined)||!!anchor!==(quality!==undefined))throw Error("规则与输入字段不一致，请核对 other 和 quality。")
    if(!validStage(pattern?.stages,state,quality,rejectedBy,stage))throw Error("请核对 stage、状态和参照；阶段编号只能用于阶段规则。")
    if(!validMotion(this.spec.association,stage,quality,travel)||this.spec.association!=="record"&&evidence!==undefined)
      throw Error("关联帧和规则不一致。只有记录关联接受实例核对，普通规则不接受位移字段。")
    this.outcome="waiting";this.lastQuality=quality
    this.route=null
    if(this.budget){
      if(!validGrade(state,quality,rejectedBy,grade)||nativeMs!==undefined&&(!Number.isFinite(nativeMs)||nativeMs<0||nativeMs>ageMs+3))
        throw Error("请核对 grade 与状态；nativeMs 不能超过帧龄。")
    }else if(grade!==undefined||nativeMs!==undefined)throw Error("只有自适应规则接收匹配等级和原生耗时。")
    const review=pattern?.review
    if(rejectedBy){
      const chosen=pattern?.evidence
      if(!chosen||state!=="ambiguous"||quality&&quality!=="ok"||chosen!=="both"&&rejectedBy!==chosen)throw Error("特征拒绝必须对应已启用的校验和疑似帧。")
      if(rejectedBy!=="edge")this.colorRejects++
      if(rejectedBy!=="color")this.edgeRejects++
    }
    if(other==="ambiguous")this.secondAmbiguous++
    if(other==="boundary")this.secondBoundary++
    const blocked=ageMs>=maxAgeMs||anchor&&quality!=="ok"||state==="boundary"||uncertain(other)||!!rejectedBy
    if(this.stages){
      if(gap)this.gaps++
      const stop=this.association?.assess(this.stages,stage,travel,evidence)??false
      const route=this.stages.step(state,sourceMs,stage,blocked||stop||travel==="jump",gap);this.outcome=this.stages.outcome
      if(stop)this.outcome="identityBreak"
      if(travel==="jump")this.outcome="motionBreak"
      if(route)this.association?.fired()
      if(ageMs>=maxAgeMs){this.stale++;this.outcome="stale"}
      if(quality!=="ok"){this.rejected++;this.outcome="quality"}
      else if(rejectedBy)this.outcome="rejected"
      if(!route)return false
      this.last=ms;this.fired++;this.route=route;return true
    }
    if(this.budget){
      if(gap)this.gaps++
      if(this.context){
        this.context.observe(state,sourceMs,nativeMs,blocked,gap,ageMs)
        this.budget.spec.budgetMs=this.context.budgetMs
      }
      const route=this.budget.step(state,sourceMs,ageMs,nativeMs??ageMs,grade,blocked,gap)
      this.outcome=this.budget.outcome
      if(ageMs>=maxAgeMs){this.stale++;this.outcome="stale"}
      if(anchor&&quality!=="ok"){this.rejected++;this.outcome="quality"}
      else if(rejectedBy)this.outcome="rejected"
      if(!route)return false
      if(this.last!==null&&ms-this.last<cooldownMs){this.cooling++;this.outcome="cooling";return false}
      this.budget.record(route);this.last=ms;this.route=route;this.fired++;this.outcome="fired";return true
    }
    if(review&&(gap||blocked)&&(this.tentative!==null||this.firstClear!==null))this.interrupted++
    if(gap&&(pair||anchor||pattern)){this.gaps++;this.reset()}
    if(blocked||!review&&uncertain(state)){
      if(ageMs>=maxAgeMs){this.stale++;this.outcome="stale"}
      if(anchor&&quality!=="ok"){this.rejected++;this.outcome="quality"}
      else if(rejectedBy)this.outcome="rejected"
      else if(uncertain(other))this.outcome="second"
      this.reset();return false
    }
    if(review){
      if(!this.reviewOnset(state,sourceMs,review))return false
    }else if(pair?.mode==="then"){
      if(this.lead!==null&&sourceMs-this.lead>pair.withinMs){this.reset();this.timedOut++;this.outcome="timeout"}
      if(this.lead===null){
        if(this.armed&&state==="present"&&other==="absent"){this.lead=sourceMs;this.armed=false;this.outcome="lead"}
        else this.armed=state==="absent"&&other==="absent"
        return false
      }
      if(other!=="present"){
        if(this.streak){this.reset();this.armed=state==="absent"}
        else this.outcome="lead"
        return false
      }
    }else{
      const actual=pair?(state==="present"&&other==="present"?"present":"absent"):state
      if(actual!==this.want){this.armed=true;this.streak=0;return false}
      if(!this.armed)return false
    }
    if(++this.streak<confirmFrames){this.outcome="confirming";return false}
    const recovered=this.tentative!==null
    this.reset()
    if(this.last!==null&&ms-this.last<cooldownMs){this.cooling++;this.outcome="cooling";return false}
    if(review){this.reviewed++;if(recovered)this.recovered++}
    this.last=ms;this.fired++;this.outcome="fired";return true
  }
  status(state){
    if(this.outcome==="identityBreak")return this.association.last==="changed"?"实例或容器已变，候选中断":"身份证据不足，候选中断"
    if(this.outcome==="motionBreak")return "位移或时间超限，候选中断"
    if(this.stages&&!["stale","quality","rejected","clockReset"].includes(this.outcome))return this.stages.status()
    if(this.budget&&this.outcome==="fired")return ({direct:"单帧提示",review:"复查后提示",recovered:"疑似恢复后提示",multi:"连续疑似恢复后提示"})[this.route]
    if(this.outcome==="rearmed")return "复查中断，已见消失，等待下次出现"
    if(this.outcome==="clockReset")return "来源时间异常，等待重新消失"
    if(this.outcome==="uncertainLimit")return "疑似帧超过上限，等待重新消失"
    if(this.budget&&this.outcome==="tentative")return `疑似 ${this.budget.uncertain} 帧，仍须两帧清晰`
    if(this.budget&&this.outcome==="waiting")return this.budget.absentAt===null?"先等图案消失":"等待图案出现"
    if(this.outcome==="oldBaseline")return "缺席基准过旧，等待重新消失"
    if(this.outcome==="interrupted")return "复查中断，等待重新消失"
    if(this.outcome==="tentative")return "轮廓疑似，等待两次清晰画面"
    if(this.outcome==="reviewing")return "等待新帧复查"
    if(this.outcome==="reviewTimeout")return "复查超时，等待目标消失"
    if(this.outcome==="rejected")return "颜色或边缘不符，已中断"
    if(this.outcome==="quality"&&this.spec.pattern)return "参照图案不符，暂停判断"
    if(this.outcome==="quality")return this.lastQuality==="flat"?"参照纹理不足，暂停判断":"参照纹理已变，暂停判断"
    if(this.outcome==="second")return "第二目标不确定，等待重新确认"
    if(this.outcome==="lead")return "已见第一目标，等待第二目标"
    if(this.outcome==="timeout")return "顺序已超时，等待重新开始"
    if(this.outcome==="stale")return "画面已过期，等待重新确认"
    if(state==="boundary")return "图案触边，请留出边距"
    if(state==="ambiguous")return this.spec.pattern?"图案相似但不确定，等待重置":"多个匹配，等待明确状态"
    if(this.outcome==="confirming")return `确认中 ${this.streak}/${this.spec.confirmFrames} 帧`
    if(this.outcome==="cooling")return "冷却中，本次已略过"
    if(this.spec.pair){
      if(this.outcome==="fired")return "组合条件已触发"
      if(this.spec.pair.mode==="then")return this.armed?"等待第一目标":"先等两者消失"
      return this.armed?(this.want==="present"?"等待两者同帧出现":"等待同帧条件解除"):"等待新的组合状态"
    }
    const what=this.spec.changePct?(this.want==="present"?"变化达到阈值":"变化回落至阈值以下"):(this.want==="present"?"图案出现":"图案消失")
    if(this.outcome==="fired")return what+"，已触发"
    if(this.armed)return "等待"+what
    if(this.spec.changePct)return this.want==="present"?"先等变化低于阈值":"先等变化达到阈值"
    return this.want==="present"?"先等图案消失":"先等图案出现"
  }
  report(){
    return {triggers:this.fired,cooldownSkips:this.cooling,oldFrames:this.stale,lastTriggerMs:this.last===null?null:Math.round(this.last),
      ...(this.spec.pattern?.evidence?{colorRejects:this.colorRejects,edgeRejects:this.edgeRejects}:{}),
      ...(this.association?{association:this.association.report()}:{}),
      ...(this.stages?{stages:this.stages.report()}:{}),
      ...(this.budget?this.budget.report():{}),
      ...(this.context?{context:{...this.context.report(),...(this.context.observedStop?{observedStop:{...this.context.observedStop}}:{})}}:{}),
      ...(this.spec.pattern?.review?{reviewed:this.reviewed,recovered:this.recovered,interrupted:this.interrupted,reviewTimeouts:this.expired,oldBaselines:this.oldBaseline}:{}),
      ...(usesRefs(this.spec)?{rejectedFrames:this.rejected}:{}),
      ...(this.spec.pair?{mode:this.spec.pair.mode,timeouts:this.timedOut,otherAmbiguous:this.secondAmbiguous,otherBoundary:this.secondBoundary}:{}),
      ...(this.spec.anchor||this.spec.pair||this.spec.pattern?{gapResets:this.gaps}:{})}
  }
}
export function replayRule(spec,frames){
  const gate=new LocalReaction(spec),ordinals=[]
  for(const [k,f] of frameBatch.parse(frames).entries())if(gate.step(f.state,f.ms,f.ageMs??0,f.other,f.quality,f.gap??false,f.ms,f.rejectedBy,f.grade,f.nativeMs,f.stage,f.travel,f.evidence))ordinals.push(k+1)
  return {ordinals,...gate.report()}
}
export function ruleInput(pin){
  const {rule,seconds}=pin
  if(rule.pattern)return {terms:[{color:"pattern",shape:"example"}],flash:rule.source,seconds,again:false}
  const terms=rule.changePct?[{color:"delta",shape:"change"}]:[colorTerm(rule.target)]
  if(rule.pair)terms.push(colorTerm(rule.pair.target))
  return {terms,flash:rule.source,area:rule.area,seconds,again:false}
}
export function describeRule(r){
  let target=r.changePct?`画面变化 ${r.when==="appear"?"≥":"<"}${r.changePct}%`:r.target+(r.when==="appear"?"出现":"消失")
  if(r.pattern){const p=r.pattern;target=`示范 ${p.sample.split("@")[0]}${r.when==="clear"?"消失":"出现"} · 原位附近 ±${p.radius} px${p.refs.length?" · 参照 "+p.refs.map(k=>k.split("@")[0]).join("、"):""}`}
  if(r.pair)target=r.pair.mode==="both"?`${r.target}与${r.pair.target}同帧${r.when==="appear"?"成立":"解除"}`:
    `${r.target}先出现，${r.pair.withinMs} ms 内再见${r.pair.target}`
  if(r.pattern?.evidence)target+=" · 校验"+({color:"颜色",edge:"边缘",both:"颜色和边缘"})[r.pattern.evidence]
  if(r.pattern?.stages){
    const p=r.pattern,s=p.stages,n=k=>k.split("@")[0]
    target+=` · 先见空白 → 前奏 ${s.samples.map(n).join(" → ")}${s.firstFrames===2?"（首段核两帧）":""} → ${[p.sample,...s.alternatives].map(n).join(" 或 ")} · ${s.withinMs} ms 内 · 空白上限 ${s.hideMs} ms${r.association==="record"?"":" · 同貌替换也可能提醒，不能核实身份"}`
  }
  if(r.pattern?.adaptive){const a=r.pattern.adaptive;target+=` · 软预算 ${a.budgetMs} ms · 最多 ${a.maxUncertain} 帧疑似 · ${a.withinMs} ms 内复查`}
  if(r.association)target+=r.association==="record"?" · 逐帧位移并核对应用实例，证据不全不提醒":" · 只核对逐帧位移，身份未知"
  if(r.contextProfile)target+=` · 情境 ${r.contextProfile}，先按原预算，13 帧后评估`
  if(r.pattern?.review)target+=` · ${r.pattern.review.withinMs} ms 内复查${r.pattern.review.recover?"，最近缺席到疑似也须在同一期限内":""}`
  return `${target} · ${r.area?"选区 "+r.area.join(","):"整个客户区"}${r.anchor?" · 区内参照 "+r.anchor.join(","):""} · ${r.pattern?.stages?"同一终态须两帧":r.pattern?.adaptive?"强匹配可单帧，疑似必复查":"确认 "+(r.pattern?.review?2:r.confirmFrames)+" 帧"} · 冷却 ${r.cooldownMs} ms · 帧龄 <${r.maxAgeMs} ms`
}
