import {z} from "zod"
import {check} from "./task-world.js"
import {assess} from "./task-outcome.js"
import {gate} from "./task-stages.js"

const conditions=z.array(check.refine(c=>!!c.target.slot&&c.target.role!=="canvas")).min(1).max(6)
export const watch=z.strictObject({conditions,match:z.enum(["all","any"]).optional(),
  consecutive:z.number().int().min(1).max(3).optional(),reject:conditions.optional()})

// This is a bounded read, not a gate on an action. Even a match invalidates
// the earlier proposal list. A subsequent dispatch must use a new observation.
export function beginWatch(board,channel,spec,finish){
  if(!channel.available||channel.canvas||board.changePaused||board.waiting()||board.hasRetired()||board.group||board.channel)
    throw Error("等待控件条件前请处理原提议、改口或未决动作，使用已共享的控件现场。")
  const o=board.objective,nodes=[...board.nodes.values()]
  if(o&&(o.source!=="desktop"||o.binding&&o.binding!==channel.link)||nodes.some(n=>!finish.has(n.status)&&
     (n.step.do==="tap"||n.step.source&&n.step.source!=="desktop"||n.boundLease&&n.boundLease!==channel.link)))
    throw Error("需在原控件共享等待。更换授权后请先 rebind 和 observe。")
  const active=nodes.find(n=>gate(n.step)&&!finish.has(n.status)),needed=spec.consecutive??2
  if(needed>Math.min(channel.remainingReads,board.readLimit-board.reads))throw Error("当前读数额度不足。可在面板追加读取或重新共享。")
  const reject=[...spec.reject??[]],pins=new Map()
  for(const source of [o,active&&{reject:active.step.reject,pins:active.pins}]){
    for(const [i,c] of (source?.reject??[]).entries()){
      const pin=source.pins.get("reject:"+i)
      if(pin)pins.set("reject:"+reject.length,pin)
      reject.push(c)
    }
  }
  board.fresh=null;board.routes=[];board.drift=[];board.prerequisites=[];board.hint=null
  for(const n of nodes)if(n.status==="ready")board.update(n,"waiting")
  return {lease:channel.link,epoch:board.epoch,conditions:spec.conditions,match:spec.match??"all",
    needed,streak:spec.conditions.map(()=>0),pins,reject,history:[]}
}

export function sampleWatch(state,board,scene,deadline,pass,passes){
  if(state.lease!==scene.binding||state.epoch!==board.epoch||scene.canvas||board.waiting())
    throw Error("等待期间任务或共享已改变，旧读数不再使用。")
  const proof=assess(scene,state.conditions,state.reject,state.pins,board.reads)
  const stop=["uncertain","rejected"].includes(proof.verdict)?proof.verdict:scene.hold
  const expired=performance.now()>deadline
  const readings=proof.results.map((r,i)=>{
    state.streak[i]=!stop&&r.ok&&!expired?state.streak[i]+1:0
    return {...r,slot:state.conditions[i].target.slot,consecutive:state.streak[i]}
  })
  const hits=readings.filter(r=>r.consecutive>=state.needed).map(r=>r.number)
  const matched=state.match==="all"?hits.length===readings.length:hits.length>0
  const exhausted=!scene.remainingReads||board.reads>=board.readLimit
  const reason=stop??(expired?"timeout":matched?"matched":exhausted?"read-limit":pass===passes?"sample-limit":null)
  state.history.push({read:board.reads,met:readings.filter(r=>r.ok).map(r=>r.number)})
  if(!reason&&performance.now()+Math.min(300,90*pass)+100<deadline)return null
  return {scope:"watch",version:board.version,observations:pass,matched:reason==="matched",reason:reason??"timeout",
    match:state.match,requiredConsecutive:state.needed,readings,hits,history:state.history,
    vetoes:proof.vetoes.filter(v=>v.ok||!["state","missing"].includes(v.reason)),hold:scene.hold??null,
    remainingShareReads:scene.remainingReads,readsLeft:board.readLimit-board.reads,authorized:false,dispatched:false,businessConfirmed:false,
    next:board.reads>=board.readLimit?"stop":!scene.remainingReads?"share":stop?"inspect":"observe"}
}

export function watchFeedback(state,result){
  const slots=[...new Set(state.conditions.map(c=>c.target.slot))].join("、")
  const count=state.match==="all"?Math.min(...state.streak):Math.max(...state.streak)
  const label=state.match==="all"?"全部":"同一项"
  const prefix="窗口 "+slots+" · "+label+"连续达标 "+Math.min(count,state.needed)+"/"+state.needed+" 轮。"
  if(!result)return {verdict:"watch-reading",scope:"watch",watchNote:prefix+"正在等待；Esc 可结束共享。"}
  const verdict=result.matched?"watch-met":result.reason==="rejected"?"rejected":result.reason==="uncertain"?"uncertain":"watch-ended"
  const reason={timeout:"等待超时。","sample-limit":"已读满六轮。","read-limit":"读取次数已用完。",
    matched:"本次等待达标，未执行操作。",draft:"请先处理草稿。",review:"须先核对上次操作。",
    rejected:"出现拒绝条件。",uncertain:"读数无法核实。"}[result.reason]??""
  const next={stop:"任务次数已用完，请核对结果。",share:"共享次数已用完，请重新共享。",
    inspect:"请先在会话核对读数。",observe:result.matched?"继续前需重新观察。":"可重新等待或观察。"}[result.next]
  return {verdict,scope:"watch",watchNote:prefix+reason+next}
}
