import {planRepair,recoveryState,stageEvidence,stableProgram} from "./program-recovery.js"

const lookup={
  "landmark-unstable":"inspect-neighbors","landmark-changed":"inspect-neighbors","landmark-detail":"rebind-landmark",
  "reader-lost":"check-capture-source","reader-timeout":"inspect-capture","reader-binding":"rebind-window",
  "anchor-changed":"rebind-anchor","target-changed":"locate-again","track-changed":"reacquire","track-uncertain":"reacquire",
  "guard":"recheck-guard","guard-changed":"recheck-guard","veto":"inspect-veto","outcome-changed":"audit-result",
  "handoff-expired":"refresh-both","handoff-mismatch":"inspect-both","reacquire-timeout":"reacquire","entry-timeout":"inspect-destination","handoff-changed":"inspect-both","gap":"reduce-capture-cost","stale":"capture-again",
  "deadline":"divide-remaining","finish-timeout":"audit-result","wait-timeout":"inspect-signal","yield":"next-segment"
}
export function handoff(r){
  const {pending,blocked,canRevise,ledger}=recoveryState(r)
  const f=r.report??{},stage=ledger?.stage??1,history=ledger?f.history:[]
  const used=ledger?.used??0,done=!!ledger&&!pending&&f.reason==="complete"&&r.phase==="finished"
  const remaining=done?[]:r.parts.slice(stage-1).map(({view,program,carry},i)=>({stage:stage+i,view,
    sent:i?0:used,available:!ledger||pending?null:i?program.limit??0:ledger.available,needFrame:true,
    compare:program.compare??null,dependsOn:i?carry:[],goal:program.finish?.slice(0,2)??null,guard:program.guard??null,veto:program.veto??[]}))
  const chain=r.phase==="finished"?stageEvidence(r.parts,f,r.audits):null
  const review=chain?.review.filter(s=>s.reviewFrom||s.issues.includes("audit-conflict")||s.issues.includes("refresh-both"))??[]
  const upstream=[...new Set(review.map(r=>r.reviewFrom??r.previousStage??r.stage))]
  const awaiting=!!f.sent&&!r.review,reason=f.reason??r.phase
  return {attempt:r.attempt,reason,stage,view:r.view,blocked,ledger,completed:history.map(s=>s.stage).concat(done?[stage]:[]),remaining,
    input:{sent:f.sent??0,seen:f.seen??0,pending,review:r.review??null},checkpoint:f.point&&canRevise?{label:f.point.label,names:Object.keys(f.point.memory)}:null,
    problem:pending?"uncertain-input":r.auditConflict?"audit-conflict":Object.hasOwn(lookup,reason)?lookup[reason]:done?"inspect-result":"review-context",
    attemptedBranches:f.metrics?.mission?.taken??[],confirmedBranches:f.metrics?.mission?.confirmed??[],
    pendingBranches:f.metrics?.mission?.pending??[],chain,upstream,evidence:f.outcome??null,lastAudit:r.audit??null,canRevise,authorized:false,businessConfirmed:false,
    next:blocked==="not-final"?"status":pending||awaiting||r.auditConflict?"check-original":upstream.length?"recheck-upstream":done&&chain?.resultReview.length?"inspect-result-signal":done?"audit-or-finish":canRevise?"frame-then-replan":"diagnose"}
}

// Preserve the original sequence and remaining budgets. The model edits the
// first unfinished program, and may trim later stages, never their permissions.
export function reviseSeries(r,stages,scene){
  const info=handoff(r),offset=info.stage-1
  if(!info.canRevise||!scene?.available||r.lease!==scene.link||stages.length>info.remaining.length)throw Error("请先核对原号、剩余段和原共享。")
  const frozen=r.parts.slice(offset)
  for(const [i,s] of stages.entries()){
    const old=frozen[i]
    if(old.view!==s.view||scene.view(s.view)?.tag!==old.tag||s.frame===old.frame)throw Error("按原顺序为各个剩余窗口取得新图。")
    if(i===0&&s.carry?.length||i&&stableProgram(s.carry??[])!==stableProgram(old.carry??[]))throw Error("不能从完成段重放旧值或新增跨段传值。")
    if(i&&stableProgram(old.program)!==stableProgram(s.program))throw Error("后续段只能重绑帧。需要改写时先单独修订当前段。")
  }
  const protectNext=stages.slice(1).some(s=>(s.program.limit??0)>0)
  const change=planRepair(r,stages[0].program,protectNext)
  // A read-only replacement may still steer a later write through carry.
  // Its new values must be reviewed separately from the old downstream plan.
  if(protectNext&&stages[1].carry?.length&&change.changed.length)
    throw Error("本段改动可能影响后段输入使用的变量。先单独核对本段，再根据新值安排余项。")
  return {change,preserved:stages.slice(1).map(s=>s.view),
    deferred:info.remaining.slice(stages.length).map(s=>s.stage),prior:info.attempt,completed:info.completed}
}

// A saved label alone is ambiguous inside a branch, loop or function.
// Only cut a straight-line program at the exact native yield location.
export function remainingDraft(r,scene,check){
  const no=reason=>({ok:false,reason,authorized:false,dispatched:false})
  const state=recoveryState(r),f=r.report
  if(!state.canRevise)return no(state.blocked)
  const part=r.parts[state.ledger.stage-1],old=part.program
  if(!scene?.available||scene.link!==r.lease||scene.view(part.view)?.tag!==part.tag)return no("refresh-source")
  const cut=yieldSuffix(old,f,state.ledger,check)
  if(!cut.ok)return cut
  const change=planRepair(r,cut.program)
  return {...cut,stage:state.ledger.stage,view:part.view,change,
    laterStages:r.parts.length-state.ledger.stage,needsNewFrame:true,next:"repair",
    notice:"只包含当前段未执行的后缀。请核对入口和目标，用原窗口新图预检并重新送审。后续段需另行安排。"}
}

export function yieldSuffix(old,f,ledger,check){
  const no=reason=>({ok:false,reason,authorized:false,dispatched:false})
  if(f.reason!=="yield"||!f.point||f.point.label!==f.stopped)return no("need-explicit-yield")
  const at=old.code.findIndex((cmd,i)=>cmd[0]==="yield"&&cmd[1]===f.point.label&&f.where==="code."+(i+1))
  if(at<0||Object.keys(old.fn??{}).length||Object.keys(old.on??{}).length||
      old.code.some(cmd=>["while","if","call","pursue","halt"].includes(cmd[0])))return no("manual-control-flow")
  const prefix=old.code.slice(0,at),code=old.code.slice(at+1)
  if(!code.length||prefix.some(cmd=>cmd[0]==="yield")||prefix.filter(cmd=>cmd[0]==="send").length!==ledger.used)return no("check-cut")
  const sends=code.filter(cmd=>cmd[0]==="send").length
  if(sends>ledger.available)return no("insufficient-budget")
  const program={...old,limit:sends,code}
  const valid=check([{program}],f.point.memory)
  if(!valid.ok)return {...no("check-remainder"),issues:valid.issues}
  return {ok:true,cutAfter:at+1,program,authorized:false,dispatched:false}
}

export function auditSpec(p){
  if(!p.finish||Object.values(p.watch).some(a=>a[0]==="sound"))throw Error("复看需要已声明的纯画面 finish 目标。")
  const wanted=new Set([p.finish[0],p.guard,...(p.also??[]).map(x=>x[0]),...(p.veto??[])])
  const watch=Object.fromEntries(Object.entries(p.watch).filter(([k])=>wanted.has(k)))
  if(Object.values(watch).some(v=>["motion","diff","sound"].includes(v[0])))throw Error("时序否决证据不能离线复用，请重新观察。")
  // A separate audit cannot relax the window reader selected for the attempt.
  return {zones:p.zones,watch,code:[["frame"]],ms:2000,gap:Math.min(p.gap??450,1000),
    ...(p.capture==="isolated"?{capture:"isolated"}:{}),finish:[...p.finish.slice(0,2),1800,40],
    ...(p.anchor?{anchor:p.anchor}:{}),...(p.guard?{guard:p.guard}:{}),...(p.veto?{veto:p.veto}:{}),...(p.also?{also:p.also}:{})}
}
