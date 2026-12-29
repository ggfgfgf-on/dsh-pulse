import {waitingForSignal,signalIssue} from "./task-input.js"
import {fits,locate} from "./task-world.js"
import {protectVerdict} from "./task-changes.js"
import {routeBudget,routeHistory} from "./task-recovery.js"
import {routeEvidence,strategies} from "./task-strategy.js"

export {fits}

// Missing positive evidence is pending. An absent failure signal is not a success.
// An unreadable/ambiguous failure signal must not silently clear a guard.
export function fact(scene,condition,field,pins){
  const {target,state}=condition
  if(scene.canvas&&target.role!=="canvas"||scene.kind==="desktop"&&!scene.canvas&&target.role==="canvas")
    return {field,reason:"different-scene",expected:state,ok:false}
  if(scene.kind==="desktop"&&(["read","text"].includes(target.role?.toLowerCase())||!target.role&&field.startsWith("reject:")&&!target.ref)&&!scene.textIncluded)
    return {field,reason:"text-not-shared",expected:state,ok:false}
  const result=locate(scene,target,pins?.get(field))
  if(result.status!=="found")return {field,expected:state,ok:false,reason:result.status,
    candidates:result.candidates.slice(0,3).map(x=>x.ref)}
  const item=result.item
  pins?.set(field,item.ref)
  const ok=fits(item,state)
  return {field,expected:state,actual:item.state,ref:item.ref,ok,reason:ok?"observed":item.state==="unavailable"?"unavailable":"state"}
}

export function assess(scene,goals,reject,pins,read){
  const results=goals.map((c,i)=>({number:i+1,...fact(scene,c,"expect:"+i,pins)}))
  const vetoes=reject.map((c,i)=>({number:i+1,...fact(scene,c,"reject:"+i,pins)}))
  const failed=vetoes.filter(r=>r.ok)
  const unclear=vetoes.find(r=>!["missing","state","observed"].includes(r.reason))??
    results.find(r=>!["observed","missing","state"].includes(r.reason))
  const achieved=results.length>0&&results.every(r=>r.ok)
  const verdict=failed.length?"rejected":unclear?"uncertain":achieved?"met":results.length?"waiting":"clear"
  const problem=failed[0]??unclear??results.find(r=>!r.ok)
  return protectVerdict(scene,{source:scene.kind,read,verdict,results,vetoes,conflict:achieved&&!!failed.length,
    ...(problem?{problem:failed.length?{...problem,reason:"failure-signal"}:problem}:{}),
    simultaneous:verdict==="met",businessConfirmed:false})
}

export function evaluateEffect(node,scene,read){
  const s=node.step
  const desired=s.expect?[s.expect,...s.also??[]]:[]
  const proof=assess(scene,desired,s.reject??[],node.pins,read)
  node.evidence={...proof,phase:node.status==="check-result"?"after":"before"}
  return proof
}

export function assessContract(scene,o,pins,read){
  const result=assess(scene,o.goals,o.reject,pins,read)
  if(!o.links||["rejected","uncertain"].includes(result.verdict))return result
  const refs=new Set(),families=new Set()
  for(const r of result.results){
    if(!r.ref)continue
    const x=scene.items.find(item=>item.ref===r.ref)
    const selecting=r.expected==="select"&&x?.enabled
    const sameVeto=result.vetoes.some(v=>v.ref===r.ref&&v.expected===r.expected)
    if(refs.has(r.ref)||selecting&&(!x.family||families.has(x.family))||sameVeto){
      return {...result,verdict:"uncertain",simultaneous:false,problem:{number:r.number,field:r.field,
        reason:sameVeto?"contradictory-goal":"goal-collision"}}
    }
    refs.add(r.ref);if(selecting)families.add(x.family)
  }
  return result
}

export function evaluateObjective(board,scene){
  if(!board.objective||scene.kind!==board.objective.source)return null
  const o=board.objective
  if(!o.binding)o.binding=scene.binding
  const proof=o.binding!==scene.binding?{source:scene.kind,read:board.reads,verdict:"uncertain",
    problem:{reason:"different-scene"},simultaneous:false,businessConfirmed:false}:
    assessContract(scene,o,o.pins,board.reads)
  board.lastObjective=proof
  return proof
}

export function issueFor(verdict){
  if(!verdict)return null
  if(verdict.verdict==="met")return "already-at-goal"
  if(["rejected","uncertain"].includes(verdict.verdict))return verdict.problem.reason
  return null
}

// A caller may add stricter checks. Only a versioned plan change can drop a
// previously agreed veto, and verification never combines two different scenes.
export function verifyGoals(board,scene,args){
  const o=board.objective
  if(!o||args.standalone){
    if(!args.goals)throw Error("独立核验必须提供 goals。")
    return {...assess(scene,args.goals,args.reject??[],new Map(),board.reads),scope:"standalone"}
  }
  if(o.source!==scene.kind)throw Error("请在原来源核验目标；独立检查请指定 standalone 和 goals。")
  const original=evaluateObjective(board,scene)
  board.stopReason=issueFor(original)
  const repeated=!args.goals||JSON.stringify(args.goals)===JSON.stringify(o.goals)
  if(repeated&&!args.reject?.length)return {...original,scope:"plan"}
  if(o.binding!==scene.binding)return {...original,scope:"plan"}
  const goals=repeated?o.goals:args.goals
  const pins=new Map([...o.pins].filter(([name])=>repeated||name.startsWith("reject:")))
  const result=assessContract(scene,{...o,goals,reject:[...o.reject,...args.reject??[]],links:repeated&&o.links},pins,board.reads)
  return {...result,scope:repeated?"plan-plus-checks":"additional",planVerdict:original.verdict}
}

export function feedbackFor(board){
  if(board.stopReason==="stage-guard"&&!board.waiting())return {verdict:"stage-guard"}
  const blocker=board.waiting()?.block
  if(blocker?.reason==="settling"&&blocker.read===board.reads)return {verdict:"settling",scope:"settle",
    watchNote:"原操作正在连续核对 "+blocker.count+"/"+blocker.required+" 轮。"+(blocker.nativeReview?"完成后仍须人工核对。":"请等待反馈，不重发。")}
  const candidates=[board.lastObjective,...[...board.nodes.values()].map(n=>n.evidence)].filter(p=>p?.read===board.reads)
  return candidates.find(p=>p.verdict==="rejected"&&p.conflict)??candidates.find(p=>p.verdict==="rejected")??
    candidates.find(p=>p.verdict==="uncertain")??candidates.find(p=>p===board.lastObjective)??candidates.filter(p=>p.stage).at(-1)??null
}

const advice={
  "scout-found":["探路目标已经出现或原身份不再明确。先重新核对目标，再移除未派发的探路段。","reshape"],
  "settling":["结果已出现，仍需连续核对。请等待原号反馈，不重发。","wait"],
  "settle-budget":["剩余读数不足以核对本步的连续结果，请查看任务与共享额度。","inspect"],
  "recovery-used":["本次恢复已提议过，不能重复。核对原号后请重新规划。","revise"],
  "recovery-expired":["原恢复项只在旧共享有效，请完整修订未执行部分并重新观察。","revise"],
  "outcome-dependency":["前置目标未在本轮同时满足，请先查看 frontier 的依赖和窗口。","observe"],
  "contradictory-goal":["同一控件状态被同时要求和禁止，请先核对最终目标。","inspect"],
  "outcome-conflict":["当前动作会与最终状态或同组选择冲突，请调整动作。","revise"],
  "missing-live-guard":["这个动作的 when 缺少总目标声明的前置条件。请按 draft 补回。","revise"],
  "stage-guard":["选段条件已不成立、对象已变化，或本段会改写选段控件。已停发；请重读现场，按需要修改余段。","observe"],
  "unexpected-alert":["观察到未事先声明的警示或疑似失败文字。请核对对应对象，不能据此判定成功。","inspect-feedback"],
  "failure-state":["来源返回了错误或拒绝状态。先查原界面或原操作回执。","inspect-feedback"],
  "unexpected-feedback":["动作后出现未预期的状态栏提示，需核实含义。","review"],
  "app-busy":["应用仍在处理，不要重复派发。","wait"],
  "window-blocked":["原窗口被阻塞，可能有弹窗。需回到窗口并核对归属。","check-window"],
  "unstable-read":["读数仍在变化，请等界面稳定。","wait"],
  "panel-busy":["面板仍有未处理的操作或草稿。","panel"],
  "scene-changed":["原现场已改变，本次提议已失效。","observe"],
  "share-exhausted":["本次共享的读数已用完。保留最后一次核对结果，继续前请重新共享和观察。","share"],
  "scene-expired":["共享或读取已到期，需重新核对原窗口。","share"],
  "text-limit":["可见文字超过每窗 128 项，请缩小范围再共享；不依赖文字时可只共享控件和状态。","share"],
  "read-interrupted":["未取得可比较的完整读数。","observe"],
  "restore-input":["恢复不带旧值、画面标记或触发区。请补回输入，或重新标记再修订。","revise"],
  "waiting-signal":["已核对一次动作，正在等待信号。可按 Esc 或撤回。","wait"],
  missing:["目标尚未出现。","locate"],
  ambiguous:["存在多个相同目标，请核对窗口和分组。","locate"],
  unstable:["对象没有稳定的实例标识。","observe"],
  replaced:["原对象已换件，不能沿用旧引用。","locate"],
  "appearance-only":["外观命中不能证明身份。请在最新画面重新标记。","frame"],
  "input-scope":["请按手势选择共享画面、系统输入一次或跨窗拖放一次，重新取图标记。不同授权不能混用。","review"],
  "business-pending":["请点「查业务回执」，只按原号查询，不要再次提交。","查业务回执"],
  "wrong-role":["当前对象不支持所要求的动作。","revise"],
  "invalid-source":["转填来源不唯一、不可用或与目标相同。","locate"],
  "target-returned":["原目标已经出现。先修订余项；skip-navigation 只移除尚未提议的探路步骤。","revise"],
  "route-obsolete":["原目标、入口或依赖已改变。请移除失效的导航，再重新观察。","revise"],
  "text-not-shared":["该条件需要可见文字。请在面板选择另含可见文字，再重新绑定。","share-text"],
  unavailable:["目标当前不可用或不可读。","wait"],
  state:["实际状态与要求不符，等待变化后再核对。","wait"],
  dependency:["依赖尚未满足，先处理列出的前置步骤。","prerequisite"],
  source:["需使用步骤指定的观察来源。","observe"],
  budget:["观察或提议次数已到上限；更改版本不会重置总额度。","stop"],
  "different-scene":["原授权已改变。先核对未决项；换控件共享后可用 rebind 加当前版本重查。","rebind"],
  "failure-signal":["命中了明确的失败条件。先检查对应的失败项。","inspect-failure"],
  "already-at-goal":["整组目标已经同时满足，不再提议其他写入。","verify"],
  "user-unconfirmed":["用户已结束该步，未判定成功。移除原步骤并重新规划依赖。","revise"],
  "effect-not-confirmed":["只观察到画面变化，需核对上次。","review"],
  "native-review":["原操作仍待核对，即使观察到预期状态也不能推断业务生效。","review"],
  "unverified-result":["目标需要新的同源读数。不能重复原动作。","observe"],
  "result-rejected":["派发后出现了明确失败信号，已保留证据。先核对原号。","review"],
  "stage-collision":["当前阶段出现重复目标或单选冲突，请检查新显现的对象并修订。","revise"],
  "goal-collision":["新现场中存在重复对象、冲突目标或互斥选项。请先修订整组目标。","revise"],
  "route-changed":["候选路径已改变。请重新观察并按最新版本修订。","observe"],
  "branch-target":["分支动作标记不可用。先复查所有候选标记并重新预演。","frame"],
  "drive-scope":["反馈动作只用一个标记。结束画面后重新共享窗口 A，只标记固定锚点和独立结果区。","renew-canvas"],
  "follow-scope":["请点「结束画面」，重新共享窗口 A，只标一个目标，再修订跟随步骤。取新图不会清除旧标记。","renew-canvas"],
  moving:["图案仍在移动。","wait"],resized:["窗口尺寸已变化。","frame"],spent:["标记已使用，不能重放。","review"],
  unknown:["动作可能已发出，禁止重试。请按原号核对。","review"],
  cancelled:["提议已被退回。再次提议须修订未执行步骤。","revise"],
  preview:["面板正在等待这一步的确认。","panel"],started:["操作正在处理中，请等待结果。","wait"],
  proposing:["提议正在传递中。","wait"],withheld:["上次提议没有派发，需重读现场。","observe"],
  waiting:["尚无本版本的有效现场读数。","observe"]
}

function explain(reason){
  const [detail,next]=Object.hasOwn(advice,reason)?advice[reason]:["需重新核对现场。","observe"]
  return {reason,detail,next}
}

export function diagnosis(board,id,channel){
  const empty={authorized:false,businessConfirmed:false,historical:true,dispatched:false}
  if(!board?.version)return {...empty,version:null,issues:[],routes:[],
    ...(board?.changes?{changes:board.changes,incidents:board.incidents.slice(-4)}:{}),
    next:board?.changes?.block?explain(board.changes.block.reason).next:"plan"}
  if(id&&!board.nodes.has(id))throw Error("没有这个步骤 id。")
  const issues=[],independent=[]
  for(const node of board.nodes.values()){
    const b=node.block??{}
    if(node.status==="ready"){independent.push(node.step.id);continue}
    if(id&&node.step.id!==id||["observed","matched","same","postcondition","user-confirmed"].includes(node.status))continue
    const reason=b.reason??({"check-result":"unverified-result","visual-change":"effect-not-confirmed",withdrawn:"cancelled",retired:"user-unconfirmed"}[node.status]??node.status)
    const issue={id:node.step.id,status:node.status,...b,...explain(reason)}
    if(reason==="settle-budget")issue.next=b.next
    if(node.status==="waiting-signal")issue.detail=waitingForSignal(node.step)
    if(node.signal?.issue){
      issue.signalIssue=node.signal.issue
      if(["unknown","withdrawn","visual-change"].includes(node.status))issue.detail=signalIssue(node.signal.issue)+" "+issue.detail
    }
    if(!node.rejected&&node.status==="check-result"&&reason!=="settling")issue.next=["different-scene","native-review","unexpected-feedback","unexpected-alert","failure-state"].includes(reason)?"review":"observe"
    if(node.step.receipt&&["unknown","check-result"].includes(node.status)){
      if(node.receipt!=="applied")Object.assign(issue,explain("business-pending"))
      else{
        issue.next=node.rejected?"review":channel?.link===node.proposedScope?"observe":"rebind"
        issue.detail="原号已生效。"+(node.rejected?"出现冲突，请点「核对上次」→「结束本步核验」，修订余项。":"请在原窗口组复读界面结果；更换共享后用 rebind。若无法核实，可在「核对上次」结束本步核验。")
      }
    }else if(node.rejected){issue.next="review";issue.detail+=" 请点「待核对上次」。未达成可选「未确认，结束此步」并修订余项。"}
    const expired=node.manualOnly||node.recheckUntil&&performance.now()>=node.recheckUntil
    if(!expired&&node.status==="unknown"&&node.step.do==="tap"&&channel?.canvas&&node.proposedScope===channel.link)issue.next="recheck"
    if(node.step.choices&&node.status==="unknown"&&!node.signal?.branch){issue.next="review";issue.detail="未收到所选分支回执，请按原号人工核对。"}
    if(node.signal?.issue==="drive-release"||node.signal?.issue==="release-uncertain")issue.next="review"
    if(node.evidence)issue.evidence={...node.evidence,historical:node.evidence.read!==board.reads}
    if(expired&&node.status==="unknown"){issue.next="review";issue.detail=(signalIssue(node.signal?.issue)??"")+"复查已到期或用完，请点「核对上次」，不要重发。"}
    issues.push(issue)
  }
  const same=board.currentRead(channel)
  const exhausted=board.reads>=board.readLimit||board.offers>=board.offerLimit
  const limit=channel?.available&&board.changes?.source==="desktop"&&!board.waiting()&&!board.stopReason&&
    issues.some(i=>i.field==="target"&&["missing","unavailable"].includes(i.reason))?routeBudget(board,channel.remainingReads):null
  const barrier=board.changePaused?"goal-edit":board.waiting()?.status??board.lastHold??board.stopReason??(board.hasRetired()?"retired":null)
  const active=same&&!barrier&&!limit&&!channel.canvas
  const available=active?board.routes.filter(r=>!id||r.id===id||r.summary.forStep===id).map(r=>r.summary):[]
  const routes=available.slice(0,12)
  return {...empty,version:board.version,read:board.reads,issues,routes,paths:routeHistory(board,id,channel),
    routeHistory:routeEvidence(board,id,channel),strategies:active?strategies(board,available,issues,channel):[],
    ...(routes.length<available.length?{moreRoutes:available.length-routes.length,routeHint:"用 diagnose 和步骤 id 查看该项全部路线。"}:{}),
    ...(same&&!barrier&&board.drift?.length?{goalDrift:board.drift.filter(row=>!id||id===row.id)}:{}),
    ...(limit?{routeLimit:limit}:{}),remainingShareReads:channel?.remainingReads??0,
    ...(board.changes?{changes:board.changes}:{}),incidents:board.incidents.slice(-4),
    ...(board.lastObjective?{lastObjective:board.lastObjective}:{}),
    ...(barrier?{blockedBy:barrier,...(board.stopReason?{objectiveIssue:explain(board.stopReason)}:{})}:{}),
    independent:same&&!barrier&&!exhausted?independent:[],
    ...(board.changePaused?{editing:true,hint:board.changeAction==="evolve"||board.reissueEdit?"请在有效期内采纳，失效后用 withdraw 撤回再 observe。":"改口未采纳。请重新预览，或 withdraw 后 observe 恢复原计划。"}:{}),
    next:board.receiptPhase()?issues.find(i=>i.id===board.waiting()?.step.id)?.next??"inspect":board.changePaused?((board.changeAction==="evolve"||board.reissueEdit)&&!board.pendingEdit(channel)?"withdraw":board.changeAction??"retarget"):board.waiting()?.rejected?"review":barrier?"resolve-block":exhausted?"stop":limit?.next??
      (!same?"observe":routes.length||board.drift?.some(r=>r.repairGoal)?"revise":independent.length?"propose":"inspect")}
}
