import {locate} from "./task-world.js"

// Only observations admitted by the existing reader may enter this journal.
// Keep references and classifications, not the user's UI text or screen pixels.
const hardState=new Set(["error","failed","invalid","denied","rejected","blocked","unauthorized","timeout","forbidden"])
const alertRole=new Set(["alert","alertdialog","error"])
const warning=/(?:失败|未能|无权限|拒绝访问|权限不足|无法(?:保存|打开|访问|连接|提交|完成|读取|写入|加载|执行)|未保存|未提交|无效|已过期|超时|出错|错误[:：]|请重试|不得为空|不能为空|已断开|连接中断|\b(?:failed|failure|forbidden|invalid|required field|access denied|permission denied|not saved|not submitted|unable to|could not|timed out|disconnected|try again)\b|\berror(?:s)?\s*[:：])/iu
const busy=/(?:正在(?:同步|保存|提交|加载|连接|处理)|请稍候|请稍等|\b(?:saving|submitting|loading|processing|please wait|in progress)\b)/iu
const countDelta=d=>({added:d.added.length,removed:d.removed.length,renumbered:d.moved.length,changed:d.changed.length})

function detect(item){
  if(item.op==="canvas")return null
  const role=item.role.toLowerCase(),state=item.state.toLowerCase()
  if(hardState.has(state))return "failure-state"
  if(state==="busy"||state==="pending"||state==="loading")return "busy-state"
  if(item.op!=="read"&&!alertRole.has(role)&&!["status","statusbar","message","notification"].includes(role))return null
  const message=item.label.normalize("NFKC").trim()
  if(/^(?:失败|错误|failed|errors?)\s*[:：]?\s*0(?:\s*(?:项|个|次|条))?$/iu.test(message))return null
  if(warning.test(message))return "possible-error"
  if(busy.test(message))return "busy-state"
  if(alertRole.has(role)||item.feedback==="alert")return "new-alert"
  if(item.feedback==="status"||["status","statusbar","message","notification"].includes(role))return "new-status"
  return "new-text"
}

function appliesTo(board,row,before){
  if(!row.slot)return true
  if(before){
    if(row.slot===before.slot)return true
    const action=board.nodes.get(before.id)?.step
    const linked=[action?.expect,...action?.also??[],...action?.reject??[],...action?.when??[]]
    return linked.some(rule=>rule?.target.slot===row.slot)||action?.from?.slot===row.slot
  }
  const watched=[...board.objective?.goals??[],...board.objective?.reject??[]].map(rule=>rule.target)
  for(const {step:s} of board.nodes.values()){
    if((s.source??"desktop")!=="desktop")continue
    watched.push(s.target,...[s.expect,...s.also??[],...s.reject??[],...s.when??[]].filter(Boolean).map(c=>c.target))
    if(s.from)watched.push(s.from)
  }
  return !watched.length||watched.some(c=>!c.slot||c.slot===row.slot)
}

function probableCause(item){
  const value=item.label+" "+item.state
  if(/权限|拒绝访问|permission|denied|forbidden|unauthorized/iu.test(value))return "permission"
  if(/网络|连接|离线|断开|超时|timeout|timed out|offline|network|connection/iu.test(value))return "connectivity"
  if(/格式|有效|无效|必填|不能为空|invalid|required|format/iu.test(value))return "validation"
  if(/占用|冲突|锁定|in use|locked|conflict/iu.test(value))return "conflict"
  return "unspecified"
}

function signalFor(row){
  if(row.category==="failure-state")return "failure-state"
  if(row.category==="possible-error"||row.category==="new-alert")return "unexpected-alert"
  if(row.category==="busy-state")return "app-busy"
  return null
}

// Each call compares the immediately preceding frame of the SAME grant. For a
// dispatched action we additionally retain its own baseline across wait reads.
export function inspectChanges(board,scene,delta,previous){
  const before=board.submission
  const bound=scene.kind==="desktop"&&before?.binding===scene.binding
  const origin=bound?before.snapshot:null
  const changed=new Set(delta.reset?[]:[...delta.added,...delta.changed])
  const priorSignals=board.changes?.source===scene.kind&&!delta.reset?board.changes.signals??[]:[]
  const reports=[],related=[]
  const priority={"failure-state":4,"unexpected-alert":3,"app-busy":2}
  let strongest=null
  for(const item of scene.items){
    const category=detect(item)
    if(!category)continue
    const initial=origin?.current.get(item.ref),next=previous.current.get(item.ref)
    const appeared=!!origin&&(!initial||initial.state!==next.state||initial.description!==next.description||initial.enabled!==next.enabled)
    const row={ref:item.ref,role:item.role,category,change:appeared?"since-action":delta.reset?"baseline":changed.has(item.ref)?"new-or-changed":"present"}
    if(item.slot)row.slot=item.slot
    const signal=signalFor(row)
    if(signal){
      const nativeState=category==="failure-state"||category==="new-alert"||["pending","loading","busy"].includes(item.state.toLowerCase())
      const inScope=appliesTo(board,row,bound?before:null)
      const wasHeld=priorSignals.some(r=>r.ref===row.ref&&r.blocking&&r.category===category)
      row.blocking=nativeState||inScope&&(bound?appeared:changed.has(item.ref)||!delta.reset&&wasHeld)
      if(category!=="busy-state")row.possibleCause=probableCause(item)
    }
    if(signal){
      reports.push(row)
      if(row.blocking&&(!strongest||priority[signal]>priority[strongest.reason]))strongest={reason:signal,ref:item.ref,category,...(row.possibleCause?{possibleCause:row.possibleCause}:{})}
    }else if(appeared||changed.has(item.ref))related.push(row)
  }
  const pending=bound?board.nodes.get(before.id):null
  if(!strongest&&pending?.status==="check-result"){
    const checks=[pending.step.expect,...pending.step.also??[],...pending.step.reject??[],
      ...board.objective?.goals??[],...board.objective?.reject??[]].filter(Boolean)
    const expected=new Set(checks.map(c=>locate(scene,c.target).item?.ref).filter(Boolean))
    const surprise=related.find(r=>r.category==="new-status"&&r.change==="since-action"&&r.slot===before.slot&&!expected.has(r.ref))
    if(surprise)strongest={reason:"unexpected-feedback",ref:surprise.ref,category:surprise.category}
  }
  const blocked=strongest?.reason??null
  const observation={read:board.reads,source:scene.kind,reset:delta.reset,
    counts:delta.reset?null:countDelta(delta),signals:reports.sort((a,b)=>Number(b.blocking)-Number(a.blocking)).slice(0,8),feedback:related.slice(0,8),
    more:Math.max(0,reports.length-8)+Math.max(0,related.length-8),
    ...(bound?{afterStep:before.id,priorRead:before.read}:{}),
    ...(strongest?{block:strongest}:{}),causal:false}
  board.changes=observation
  if(blocked){
    board.stopReason=blocked;board.fresh=null;board.routes=[]
    if(pending?.status==="check-result"&&!pending.rejected&&blocked!=="app-busy"){
      pending.block={...strongest,field:"feedback",read:board.reads}
      pending.rejected=pending.evidence={read:board.reads,source:scene.kind,phase:"after",verdict:"uncertain",
        problem:pending.block,causal:false,simultaneous:false,businessConfirmed:false}
    }
    const last=board.incidents.at(-1)
    if(last&&last.block.ref===strongest.ref&&last.block.reason===blocked&&last.afterStep===observation.afterStep&&last.lastRead+1===board.reads){
      last.lastRead=board.reads;last.samples++
    }else{
      board.incidents.push({...observation,lastRead:board.reads,samples:1})
      if(board.incidents.length>8)board.incidents.shift()
    }
  }
  scene.changes=observation
  return observation
}

export function protectVerdict(scene,proof){
  const conflict=scene.changes?.block
  if(!conflict||proof.verdict==="rejected")return proof
  return {...proof,verdict:"uncertain",simultaneous:false,problem:conflict,
    conflict:proof.verdict==="met",observedVerdict:proof.verdict}
}

export function interruptedRead(board,error,source){
  const allowed=["window-blocked","text-limit","unstable-read","scene-changed","scene-expired","panel-busy","window-changed"]
  const reason=allowed.includes(error?.sceneIssue)?error.sceneIssue:"read-interrupted"
  board.fresh=null;board.routes=[];board.stopReason=reason
  board.changes={read:board.reads,source,block:{reason},causal:false,incomplete:true}
}
