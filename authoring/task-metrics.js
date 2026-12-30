const now=()=>Math.floor(performance.now())
export function newMetrics(){
  return {since:now(),reads:0,attempts:0,matched:0,unknown:0,refused:0,applied:0,manual:0,
    correctionAttempts:0,correctionReads:0,withdrawals:0,modelCalls:0,modelWithheld:0,
    routeReviews:0,auditedPatterns:0,audits:0,pairedAudits:0,inconclusiveAudits:0,surveys:0,scoutVisits:0,scoutFinds:0,
    durations:{controls:[],feedback:[],model:[],gesture:[],audit:[],survey:[],question:[],receipt:[],file:[]}}
}
export function sampleCost(metrics,kind,ms){
  if(!Number.isFinite(ms)||ms<0)return
  const list=metrics.durations[kind];list.push(Math.ceil(ms));if(list.length>256)list.shift()
}
export function evidenceTime(metrics,node,kind){
  if(!["file","receipt"].includes(kind)||!node.attempt||node.runningId!==node.attempt||
    !Number.isFinite(node.sentAt)||!metrics.durations[kind])return
  sampleCost(metrics,kind,now()-node.sentAt)
}
export function transition(metrics,n,status){
  if(!n.attempt||n.status===status)return
  const correction=n.correction||n.amendment?.op==="replace"||n.reissued
  if(status==="started"&&n.runningId!==n.attempt){
    metrics.attempts++;if(correction)metrics.correctionAttempts++
    n.runningId=n.attempt;n.sentAt=now()
  }
  if(status==="withdrawn")metrics.withdrawals++
  if(status==="user-confirmed")metrics.manual++
  if(status==="retired")metrics.refused++
  if(status==="unknown"||status==="visual-change")metrics.unknown++
  if(n.runningId!==n.attempt||n.sampledId===n.attempt)return
  if(["postcondition","matched","same","unknown","visual-change","retired","withdrawn"].includes(status)){
    n.sampledId=n.attempt
    if(status==="postcondition"||status==="matched"){
      metrics.matched++;if(correction)metrics.correctionReads++
      sampleCost(metrics,"feedback",now()-n.sentAt)
    }
    if(n.signal?.elapsedMs!=null)sampleCost(metrics,"gesture",n.signal.elapsedMs)
  }
}
export function metricsReport(board,channel){
  const m=board.metrics,status=board.status(channel),timing={}
  for(const [kind,raw] of Object.entries(m.durations)){
    const sorted=raw.slice().sort((a,b)=>a-b),q=f=>sorted[Math.ceil(sorted.length*f)-1]??null
    timing[kind]={n:raw.length,p50:q(.5),p95:q(.95),p99:q(.99),max:sorted.at(-1)??null}
  }
  const current=board.currentRead(channel)&&!board.waiting()&&!board.lastHold&&!board.changePaused&&!board.hasRetired()
  const verified=!!board.objective&&board.lastObjective?.read===board.reads&&board.lastObjective.verdict==="met"&&
    board.objective.binding===channel?.link&&!board.waiting()&&!board.lastHold&&!board.hasRetired()&&!board.changePaused
  const {durations,since,...counts}=m
  const review=status.evidence?.reviewQueue??[]
  const evidence={currentPartOnly:true,awaitingReview:review.length,
    receipt:review.filter(r=>r.needs.includes("review-receipt")).length,
    file:review.filter(r=>r.needs.includes("review-file")).length,
    effect:review.filter(r=>r.needs.includes("review-effect")).length,
    pairedConflict:!!status.evidence?.pairedReview,next:status.evidence?.next??null}
  return {format:"pulse-observation/1",windowMs:Math.max(0,now()-since),counts,timing,evidence,
    part:status.program?.part??1,parts:status.program?.total??1,restored:!!board.restored,
    current:!!current,allConditionsObserved:!!verified&&status.allObserved,unresolved:!!board.waiting()||board.hasRetired()||evidence.pairedConflict||evidence.receipt>0||evidence.file>0,
    effects:{recent:board.environment?.history.length??0,forecasts:board.environment?.forecasts??0,mismatches:board.environment?.mismatches??0,
      fileChecks:[...board.nodes.values()].filter(n=>!!n.fileObservation).length,
      appeared:[...board.nodes.values()].filter(n=>n.fileText==="appeared").length,
      missingText:[...board.nodes.values()].filter(n=>n.fileText==="missing").length},
    ...(board.lastAudit&&board.lastAudit.version===board.version?{lastAudit:{...board.lastAudit,historical:true}}:{}),
    automaticSuccess:false,authorized:false,businessConfirmed:false,
    note:"仅本次内存记录；分段接续保留，重启接续重新计时。时延含模型或人工等待，不含未观测的系统效果。"}
}
