import {setTimeout as delay} from "node:timers/promises"
import {partHold,hasEffect} from "./task-holds.js"
import {compare} from "./task-world.js"
import {assess,assessContract} from "./task-outcome.js"
import {inspectChanges} from "./task-changes.js"
import {measure} from "./task-pilot.js"
import {corroborate,checkOther} from "./task-corroborate.js"
import {sampleCost} from "./task-metrics.js"
import {learnAudited} from "./task-learning.js"

const done=new Set(["observed","same","postcondition","matched","user-confirmed"])
const states=new Set(["on","off","expand","collapse","select"])

function finalCheck(n,lease){
  const s=n.step,pins=new Map(n.pins)
  if(s.stage||s.source&&s.source!=="desktop"||n.redacted||n.boundLease!==lease||n.rejected||n.exploration)return null
  if(states.has(s.do)&&s.expect?.state===s.do&&pins.get("target")&&pins.get("target")===pins.get("expect:0"))return {s,pins}
  if(!done.has(n.status))return null
  if(s.do==="press"&&s.expect&&pins.get("expect:0")&&n.status==="postcondition"&&n.proposedScope===lease&&n.attempt)
    return {s,pins}
  if(!pins.get("target"))return null
  if(s.do==="observe"||s.do==="set"&&!s.expect||states.has(s.do)&&!s.expect){
    const state=s.do==="observe"?s.state??"visible":s.do==="set"?"set "+String(Number(s.value)):s.do
    pins.set("expect:0",pins.get("target"))
    return {s:{...s,expect:{target:s.target,state}},pins}
  }
  return null
}

export function evidenceSummary(board,channel){
  const items=[...board.nodes.values()],waiting=items.filter(n=>!done.has(n.status)).map(n=>n.step.id)
  const proof=board.lastAudit?.version===board.version?board.lastAudit:null
  const paired=board.pairedAudit?.version===board.version?board.pairedAudit:null
  const effects=items.filter(hasEffect)
  const original=effects.filter(n=>n.step.receipt&&n.receipt!=="applied").map(n=>n.step.id)
  const files=effects.filter(n=>n.step.fileEvidence&&(n.fileObservation!=="changed"||!["appeared","not-requested"].includes(n.fileText))).map(n=>n.step.id)
  const uncertain=items.filter(n=>n.rejected||["unknown","visual-change","retired"].includes(n.status)).map(n=>n.step.id)
  const unverified=effects.filter(n=>n.step.do==="press"&&!n.step.receipt||n.step.do==="tap").map(n=>n.step.id)
  const current=!!proof&&!!channel?.link&&channel.link===board.auditLease&&board.reads===proof.read&&board.epoch===proof.epoch&&!board.changePaused&&!board.waiting()
  // A finished control read cannot settle an already dispatched write.
  // Do not send the operator looking for receipts for unstarted future steps.
  const reviewQueue=[],originalSet=new Set(original),fileSet=new Set(files),uncertainSet=new Set(uncertain),unverifiedSet=new Set(unverified)
  for(const n of items){
    const id=n.step.id,needs=[]
    if(uncertainSet.has(id))needs.push("check-original")
    if(originalSet.has(id))needs.push("review-receipt")
    if(fileSet.has(id))needs.push("review-file")
    if(unverifiedSet.has(id))needs.push("review-effect")
    if(needs.length)reviewQueue.push({id,needs,mayReplay:false})
  }
  const priority=["check-original","review-receipt","review-file","review-effect"]
  reviewQueue.sort((a,b)=>priority.indexOf(a.needs[0])-priority.indexOf(b.needs[0]))
  const blocked=partHold(board)??reviewQueue[0]?.needs[0]
  return {pending:waiting.length,uncertain,receiptOutstanding:original,fileReview:files,externalEffectUnverified:unverified,
    historicalEffects:items.filter(n=>n.restoredEffect).map(n=>n.step.id),
    reviewQueue,firstReview:reviewQueue[0]??null,audit:!current?"needs-recheck":proof.stable?"observed":"unconfirmed",pairedReview:!!paired?.review,
    next:blocked&&blocked!=="review-effect"?blocked:waiting.length?"observe":
      original.length?"review-receipt":files.length?"review-file":!current||!proof.stable?"audit":
      blocked||!board.program?.remaining?.length?"review-effect":"proceed",automaticSuccess:false}
}

// A final state claim is narrower than a causal or transactional claim. Re-evaluate
// the complete contract within each native snapshot, never union partial rounds.
export async function audit(board,channel,args,context,signal,current){
  const {verify}=context
  const lease=channel.link,version=board.version,epoch=board.epoch,rounds=args.rounds??2
  const nodes=[...board.nodes.values()],o=board.objective
  if(!version||version!==args.version||channel.canvas||!lease||board.changePaused||board.waiting()||board.channel||board.bridge||board.hasRetired())
    throw Error("核验需当前版本的控件共享，先核对未决或已停用的操作。")
  const effects=nodes.filter(hasEffect)
  const applied=effects.filter(n=>n.step.receipt&&n.receipt==="applied").map(n=>n.step.id)
  const missing=effects.filter(n=>n.step.receipt&&n.receipt!=="applied").map(n=>n.step.id)
  const pending=nodes.filter(n=>!done.has(n.status)).map(n=>n.step.id)
  const all=nodes.length>0&&!pending.length&&!missing.length
  const files=effects.filter(n=>n.step.fileEvidence).map(n=>({id:n.step.id,observation:n.fileObservation??"unknown",textCheck:n.fileText??"unknown",historical:true,contentVerified:false}))
  const fileReview=files.filter(f=>f.observation!=="changed"||!["not-requested","appeared"].includes(f.textCheck)).map(f=>f.id)
  const base={version,applied,missing,pending,files,fileReview,historicalEffects:nodes.filter(n=>n.restoredEffect).map(n=>n.step.id),historicalSteps:all,moreParts:board.program?.remaining.length??0,
    authorized:false,dispatched:false,causal:false,businessConfirmed:false,taskSuccess:false}
  const fixed=o?[]:nodes.map(n=>finalCheck(n,lease))
  const inferred=!o&&fixed.length>0&&fixed.every(Boolean)
  if(!o&&!inferred)return {...base,verdict:"needs-contract",next:fileReview.length?"review-file":missing.length?"review-receipt":"verify",
    needsConditions:nodes.filter((_,i)=>!fixed[i]).map(n=>n.step.id),
    hint:"缺少可复查的终态，请用 verify 明确列出条件。文字填写与系统输入仍须另查实际内容。"}
  if(o&&(o.source!=="desktop"||o.binding!==lease))return {...base,verdict:"different-scene",next:"observe-or-rebind"}
  if(args.source&&(!o||!board.currentRead(channel)))throw Error("联合核验需要原桌面目标及最新 observe 的读数。")
  if(board.readLimit-board.reads<rounds*(args.source?2:1)||channel.remainingReads<rounds)
    throw Error("请在面板追加读取次数，再核对整组结果。")
  const pins=new Map(o?.pins),history=[],started=performance.now()
  const series=args.source?{seed:board.fresh,localPins:pins,remotePins:new Map(),receipts:new Set()}:null
  const unresolvedPair=board.pairedAudit?.version===version&&board.pairedAudit.review
  if(series){
    checkOther(args,context)
    if(board.lastHold||board.stopReason&&board.stopReason!=="already-at-goal")throw Error("请先核对原任务的警示或未决操作。")
  }
  board.fresh=null;board.routes=[];board.lastAudit=null
  async function collect(signal){
    for(let i=0;i<rounds;i++){
      if(i)await delay(Math.max(120,Math.min(600,board.pace?.readMs??180)),undefined,{signal})
      if(!current()||version!==board.version||epoch!==board.epoch||lease!==channel.link||board.waiting())throw Error("任务或授权已变化。")
      signal.throwIfAborted();const at=performance.now()
      let scene,pair=null
      if(series){
        pair=await corroborate(board,channel,args,context,async()=>{
          await verify();if(!current())throw Error("原任务已结束。")
        },signal,series)
        scene=series.controls
      }else{
        board.reads++;scene=await channel.read(signal);await verify();signal.throwIfAborted()
      }
      if(!current()||version!==board.version||epoch!==board.epoch||lease!==channel.link||scene.binding!==lease||board.waiting())throw Error("复读已失效。")
      if(!pair){
        measure(board,scene,at,channel)
        const {delta,previous}=compare(board.previous.get("desktop"),scene)
        inspectChanges(board,scene,delta,previous);board.previous.set("desktop",previous)
      }
      const proof=pair?.controls??(o?assessContract(scene,o,pins,board.reads):null)
      const list=o?[proof]:fixed.map(({s,pins})=>assess(scene,[s.expect,...s.also??[]],s.reject??[],pins,board.reads))
      if(pair)list.push(pair.external)
      const reason=scene.hold??scene.changes?.block?.reason
      const problem=list.find(x=>x.verdict==="rejected")??list.find(x=>x.verdict!=="met")
      const verdict=pair?.verdict==="veto"?"rejected":reason||pair?.verdict==="uncertain"?"uncertain":
        pair?.verdict==="divergent"?"divergent":problem?.verdict??"met"
      const refs=list.flatMap(p=>p.results.map(x=>x.ref))
      const identical=i===0||JSON.stringify(refs)===JSON.stringify(history[0].refs)
      const item={read:board.reads,verdict:verdict==="met"&&!identical?"uncertain":verdict,refs,
        ...(pair?{pair:{source:pair.source,verdict:pair.verdict,controls:proof.verdict,external:pair.external.verdict,
          timing:pair.timing,...(pair.readReceipt?{receipt:pair.readReceipt.number}:{})}}:{}),
        count:refs.length,reason:reason??problem?.problem?.reason??(!identical?"identity-changed":pair&&pair.verdict!=="consistent"?pair.verdict:null)}
      history.push(item);board.lastHold=scene.hold??null
      if(o)board.lastObjective=proof
      if(item.verdict!=="met"||i===rounds-1){
        const stable=item.verdict==="met"&&history.length===rounds
        const hold=!series?partHold(board):!stable&&unresolvedPair?"check-paired-evidence":null
        const report={...base,scope:pair?"paired":inferred?"state-steps":"objective",verdict:item.verdict,stable,rounds:history.length,
          lastRead:board.reads,history:history.map(({refs,...r})=>r),elapsedMs:Math.ceil(performance.now()-started),
          next:hold==="check-paired-evidence"?hold:!stable?"inspect":hold??(fileReview.length?"review-file":missing.length?"review-receipt":!all?"observe":base.moreParts?"proceed":"review-effect"),
          hint:hold==="check-paired-evidence"?"原联合核验仍未通过。需要在当前共享中重新核对两个来源。":
            pair&&!stable&&item.verdict!=="waiting"?"联合结果冲突或不确定，已暂停自动推进。核实后请重新观察并用新来源联合核验。":
            !stable?"未取得连续一致的整组证据。请先核对变化，不重发。":fileReview.length?"界面条件已满足，原文件或指定原文仍需核对。":
            missing.length?"界面条件已满足，仍缺原业务回执。":pair?"控件与另一来源连续达标。仅代表所列条件，不代表业务已提交。":
            "所列界面条件连续成立。实际保存或提交需另查对应证据。"}
        return {scene,report}
      }
    }
  }
  let result
  if(series){
    const {agent,workspace,feeds}=context
    const spec={action:"sample",source:args.source,mode:"window",durationMs:3000,channels:["structure","text"]}
    const bounded=AbortSignal.any([signal,AbortSignal.timeout(spec.durationMs)])
    result=await feeds.use(agent,workspace,spec,bounded,async(feed,stop)=>{
      if(!feed.readOnce?.semantic||args.attest&&!feed.readOnce.attest)throw Error("来源未授权所需的结构或历史记录。")
      board.pairedAudit={version,read:board.reads,verdict:"interrupted",stable:false,review:true}
      series.feed=feed
      return collect(stop)
    })
  }else result=await collect(signal)
  signal.throwIfAborted()
  if(!current()||!channel.available||channel.link!==lease||epoch!==board.epoch||version!==board.version||board.waiting()||
     board.changePaused||board.channel||board.bridge||board.reads!==result.report.lastRead)throw Error("核验已失效。")
  const {scene,report}=result
  sampleCost(board.metrics,"audit",report.elapsedMs)
  board.metrics.audits++;if(series)board.metrics.pairedAudits++
  if(!report.stable)board.metrics.inconclusiveAudits++
  board.auditLease=lease
  board.lastAudit={version,epoch,read:board.reads,verdict:report.verdict,stable:report.stable,rounds:history.length,scope:report.scope}
  if(series)board.pairedAudit={...board.lastAudit,review:!report.stable&&(!!unresolvedPair||report.verdict!=="waiting")}
  if(learnAudited(board,scene,report))report.pattern={learned:true,persisted:false,authorized:false}
  channel.report(scene,{verdict:"watch-ended",scope:"watch",watchNote:report.hint})
  return report
}

// These questions describe the task ledger only. Never speak UI text, file names
// or model-supplied strings, and never use a progress answer to authorize input.
export function spokenProgress(status,topic){
  const e=status.evidence
  if(!status.version||!e)return "当前没有正在跟进的通用任务。"
  const position=status.program?"第 "+status.program.part+" 段，共 "+status.program.total+" 段。":""
  const summary=position+"本段 "+status.steps.length+" 个步骤中，已有 "+status.satisfied+" 个留下核对记录。"
  const prompt=e.uncertain.length||status.needsReview?.length?"上次结果不明确。请按原操作号核对，不要重发。":
    e.pairedReview?"两处证据未能确认一致。请查看原结果并重新联合核对。":
    status.steps.some(s=>s.receipt==="unresolved"||s.receipt==="pending")?"请先查原业务回执。":
    status.steps.some(s=>s.fileEvidence&&s.attempts&&e.fileReview.includes(s.id))?"请先核对原文件和指定文字。":
    status.editing?"有待核对的修改。请在会话中采纳或撤回。":
    status.checkpoint?.writeFailed?"断点未保存。请在本机数据中核对。":
    status.steps.some(s=>s.status==="preview"||s.status==="proposing")?"有待核对的提议，请先在面板确认或撤回。":
    e.pending?"仍有未完成步骤。请检查当前读数和阻塞原因。":
    e.audit!=="observed"?"整组条件需要复查。":
    status.program?.remaining?"本段已有连续读数。请回会话要求复查并续接下一段，尚未执行。":
    "已有整组条件的连续读数。保存和提交要另查实际结果。"
  return topic==="next"?prompt:summary+prompt
}
