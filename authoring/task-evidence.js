// A readback streak belongs to a single dispatch and a single grant. A gap,
// another tool read, or a failed condition must break the streak.
export function followEffect(node,scene,decision,read){
  const required=node.step.settle
  if(!required||node.status!=="check-result")return decision
  const previous=node.streak,now=performance.now()
  const nativeReview=decision.reason==="native-review"&&scene.hold==="review"&&node.evidence?.read===read&&
    node.evidence.phase==="after"&&node.evidence.verdict==="met"
  if(!nativeReview&&(decision.done!=="postcondition"||scene.hold)||scene.changes?.block){
    node.streak=null;return decision.done?{reason:"native-review"}:decision
  }
  const continuing=previous?.read===read-1&&previous.attempt===node.attempt&&previous.lease===scene.binding&&now-previous.at<=4000
  const count=continuing?previous.count+1:1
  node.streak={read,count,at:now,lease:scene.binding,attempt:node.attempt}
  return count>=required?decision:{reason:"settling",read,count,required,next:"wait",nativeReview}
}

export function streakStatus(n,read){
  if(!n.step.settle)return null
  const current=n.streak?.read===read&&n.streak.attempt===n.attempt&&performance.now()-n.streak.at<=4000
  return {required:n.step.settle,consecutive:n.status==="postcondition"?n.step.settle:current?Math.min(n.step.settle,n.streak.count):0,
    lastRead:n.streak?.read??null,confirmed:n.status==="postcondition",manual:n.status==="user-confirmed"}
}

const category={
  permission:"应用报告了权限或访问限制，先核对账号和访问范围。",
  connectivity:"出现网络或连接提示，先查原应用是否仍在处理。",
  validation:"反馈可能与输入格式或缺项有关，先对照关联控件。",
  conflict:"对象可能被占用或发生冲突，先核对目标及当前版本。",
  unspecified:"出现新的提示，现有证据无法说明原因。"
}
const routes={missing:"locate",ambiguous:"disambiguate",replaced:"confirm-identity",
  unavailable:"wait",state:"check-condition",dependency:"inspect-parent","outcome-dependency":"inspect-parent",
  "stage-guard":"replan",settling:"wait","app-busy":"wait","different-scene":"rebind"}

export function trackObstacles(board,scene){
  if(scene.kind!=="desktop"||scene.canvas)return
  const old=board.obstacles?.lease===scene.binding?board.obstacles.rows:new Map(),rows=new Map()
  for(const node of board.nodes.values()){
    const block=node.block,reason=block?.reason
    if(!reason||node.status==="retired")continue
    const id=node.step.id,prior=old.get(id),slot=node.step.target.slot
    const signal=scene.changes?.block,linked=scene.changes?.afterStep===id
    const windows=new Set([slot,node.step.from?.slot,node.step.expect?.target.slot,
      ...[...node.step.when??[],...node.step.also??[],...node.step.reject??[]].map(c=>c.target.slot)].filter(Boolean))
    const mentions=(scene.changes?.signals??[]).filter(r=>r.blocking&&(!r.slot||windows.has(r.slot)))
    if(signal?.possibleCause&&!mentions.some(r=>r.ref===signal.ref)){
      const slot=scene.items.find(x=>x.ref===signal.ref)?.slot
      if(!slot||windows.has(slot))mentions.push({...signal,slot})
    }
    const causes=[...new Set(mentions.map(r=>r.possibleCause).filter(Boolean))]
    const signature=JSON.stringify([reason,block.field,block.actual,signal?.ref,causes])
    const same=prior&&board.obstacles.version===board.version&&prior.read===board.reads-1&&prior.signature===signature
    const evidence={reason,field:block.field,read:board.reads,firstRead:same?prior.firstRead:board.reads,
      observations:same?prior.observations+1:1,afterThisStep:linked,windows:[...windows],
      possibleCauses:causes,clues:mentions.slice(0,3).map(r=>({ref:r.ref,slot:r.slot,change:r.change,category:r.category})),
      explanation:causes.length>1?"出现多种异常线索，不能据此确定原因。":category[causes[0]],
      next:node.rejected||["unknown","visual-change"].includes(node.status)?"review":causes.length?"inspect-feedback":
        (routes[reason]??block.next??"inspect"),causal:false,authorized:false}
    rows.set(id,{...evidence,signature})
  }
  board.obstacles={lease:scene.binding,version:board.version,rows}
}

// Collapse chains of downstream blockers without conflating a pending
// operation with an unavailable prerequisite or guessing which one caused it.
export function explainObstacles(board,channel,result){
  const log=board.obstacles
  if(!log||log.lease!==channel?.link||log.version!==board.version||board.changePaused)return
  for(const item of result.issues){
    const evidence=log.rows.get(item.id)
    if(!evidence||evidence.read!==board.reads||evidence.reason!==item.reason)continue
    const {signature,...publicFields}=evidence
    const roots=new Set(),visited=new Set()
    function visit(id){
      if(visited.has(id))return
      visited.add(id)
      const n=board.nodes.get(id),parents=n?.block?.missing
      if(n?.block?.reason==="dependency"&&parents?.length)parents.forEach(visit)
      else roots.add(id)
    }
    visit(item.id)
    item.analysis={...publicFields,rootSteps:[...roots],historical:true}
  }
}
