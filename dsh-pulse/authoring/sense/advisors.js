import {DuplexClock,EventDual} from "./duplex.js"
import {PeriodicClock} from "./periodic.js"
import {AlignedClock} from "./aligned.js"
import {DiscoveryClock} from "./discovery.js"
import {now} from "./native.js"

// Threshold selected on development streams and fixed before either comparison.
export const eventThreshold=0.54
const safeInterval=work=>Math.min(160,Math.max(80,Math.ceil(2*(Number.isFinite(work)?work:0))))
const reason={scene:"场景变化，重新寻找",searching:"未找到稳定反馈，按固定间隔采样",checking:"等待再次确认",
  discovered:"发现相近节奏，试跟随",cooldown:"近期反馈不足，暂停跟随",
  tracked:"检测到相近节奏，正在试跟随",lost:"失去关联，重新校准",matched:"提示相关，仅记录",restore:"固定节拍",
  unlinked:"未发现稳定关联，已用固定节拍，可检查关注格",unrelated:"提示缺少局部变化",ambiguous:"有多个周期候选",
  acquiring:"正在校准",layout:"画面不匹配",phase:"失去周期",timing:"读数超时",
  locked:"已跟上周期",event:"已提前更新",regular:"常规更新",late:"读数迟到",
  missing:"模型不可用",reset:"等待新帧",failed:"计算失败",gap:"采样中断"}

class EventClock extends DuplexClock {
  constructor(){super(2);this.net=new EventDual(eventThreshold);this.reset()}
  observe(grid,workMs,at,ready=at){
    if(!Number.isFinite(ready-at)||ready<at||ready-at>80||workMs>80){
      this.reset()
      return {policy:"event",interval:safeInterval(workMs),fallback:true,boost:false,reason:"timing"}
    }
    const before=this.net.extra,index=this.net.step
    const result=super.observe(grid,workMs,at)
    const boost=this.net.extra>before && this.net.step>index
    return {...result,boost,policy:"event",reason:result.fallback?"timing":boost?"event":"regular"}
  }
}

export function optionalClock(policy,cell){
  if(policy==="discover")return new DiscoveryClock()
  if(policy==="auto"){
    let event=null
    try{event=new EventClock()}catch{}
    // The extra timing correction passed only one of two independent comparisons.
    return new AlignedClock(event,cell,114)
  }
  if(policy==="periodic")return new PeriodicClock()
  if(policy==="event")return new EventClock()
  throw Error("Unknown clock")
}
export function samplingCatalog(){
  return ["periodic","event","auto","discover"].map(policy=>{
    let clock
    try{clock=optionalClock(policy)}catch{}
    const available=!!clock
    if(policy==="discover")return {policy,available,use:"panel+replay",fallbackMs:80,cell:"estimated from recent frames; not an action target"}
    if(policy==="auto")return {policy,available,use:"panel+replay",fallbackMs:80,cell:"1..16, default center four",hintTiming:"replay-only",eventAvailable:!!clock?.event}
    return {policy,available,use:"panel+replay",fallbackMs:80,
      requirement:policy==="periodic"?"calibrated dark background with top progress bar":"dual2"}
  })
}

// No capture, no actions, no pending command access. Only bounded pacing packets.
export function previewAdvisor(policy,send,clockNow=now,cell){
  let followed=0,matched=0,selected=null,confirm=0
  let epoch=-1,last=-1,stamp=null,clock=null,n=0,fallbacks=0,boosts=0,active=0,why="reset"
  try{clock=optionalClock(policy,cell)}catch{why="missing"}
  const reset=()=>{clock?.reset();stamp=null;selected=null;confirm=0;why=clock?"reset":"missing"}
  return {
    labelChange:t=>{if(policy==="auto")clock?.fragment("change",t)},
    clearHints:()=>clock?.clearHints?.(),
    hear:(v,t,origin)=>clock?.hear?.(v,t,origin),fragment:piece=>clock?.fragment?.(piece,clockNow()),
    receive(m){
      if(!Number.isSafeInteger(m.id)||m.id<epoch||m.id<0)return
      if(m.id!==epoch||m.kind==="cut"){epoch=m.id;last=-1;reset()}
      if(m.kind!=="observe"||!Number.isSafeInteger(m.seq)||m.seq<1||m.seq<=last)return
      const gap=last>=0&&m.seq!==last+1;last=m.seq
      const received=clockNow(),age=received-m.acquired
      const bad=!Number.isFinite(age+m.workMs+m.sent)||m.workMs<0||m.workMs>80||age<0||age>80||
        m.sent<m.acquired||m.sent>received+2||(stamp!==null&&m.acquired<=stamp)
      let out
      if(gap||bad){reset();why=gap?"gap":"timing"}
      else if(clock){
        stamp=m.acquired
        try{out=clock.observe(m.grid,m.workMs,m.acquired,received);why=out.reason}
        catch{reset();why="failed"}
      }
      if(policy==="discover"){selected=out?.cell??null;confirm=out?.confirm??0}
      n++;boosts+=Number(!!out?.boost)
      if(out?.route==="periodic")followed++
      if(out?.route==="event")matched++
      if(policy==="auto"&&(out?.route==="event"||out?.route==="restore")){
        // Keep an advisory count but never advance or postpone real captures from a cue.
        out={...out,route:"fixed",fallback:true,boost:false}
      }
      if(!out||out.fallback)fallbacks++;else active++
      const interval=out?.fallback||!out?safeInterval(m.workMs):out.interval
      send({kind:"period",id:epoch,seq:last,interval})
      return {interval,reason:why,fallback:!out||out.fallback,boost:!!out?.boost,
        ...(policy==="discover"?{route:out?.route??"fixed",cell:selected,confirm,periodMs:out?.periodMs}:policy==="auto"?{route:out?.route??"fixed",periodMs:out?.periodMs}:{} )}
    },
    describe(inspecting=false){
      if(policy==="discover"){
        let message=reason[why]
        if(!n||why==="reset")message="请先选窗并预览，等待读取新画面"
        if(why==="searching")message=inspecting?"未找到稳定反馈。本段可指定首帧反馈格手动核对；关闭会清除本段。":
          "未找到稳定反馈，固定采样。下次可先关闭再用 /pulse auto cell=10（按实际编号替换）"
        if(why==="checking")message=`固定采样，自动等待第 ${confirm} 次反馈`
        if(why==="cooldown")message="最近连续两次反馈落空，已恢复固定采样"
        if(selected)message=`候选第 ${selected} 格，已满足 ${confirm} 次反馈条件，正在试跟随`
        return `自动找格 · ${message} · 本面板建议 ${n} / 跟随 ${followed} / 固定 ${fallbacks}`
      }
      if(policy==="auto")return `自动采样 · ${cell?"第 "+cell+" 格":"中央四格"} · ${n?reason[why]:"请先选窗并点「仅预览所选窗口」"} · 本面板累计建议 ${n} / 周期 ${followed} / 固定 ${fallbacks}（其中相关提示 ${matched}，仅记录）`+(clock?.event?"":" · 事件模型不可用")
      return `${policy==="periodic"?"周期采样":"事件双速"} · ${reason[why]} · 本面板累计建议 ${n} / 非回退建议 ${active} / 回退 ${fallbacks}`+
      (policy==="event"?` / 提前更新 ${boosts}`:"")},
    reset
  }
}
