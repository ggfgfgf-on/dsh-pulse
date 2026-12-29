import {createHash} from "node:crypto"
import {stableProgram} from "./program-recovery.js"
import {programBudget} from "./program-budget.js"

// Timing only, no frames or observations. Exact program and geometry, local
// to one owner. A caller never contributes samples to another transport.
export function cadenceCoach(){
  const rows=new Map(),stops=new Map()
  const key=(program,binding)=>createHash("sha256").update(stableProgram([program,binding])).digest("hex")
  const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)]
  function recent(id){
    const now=performance.now()
    return (rows.get(id)??[]).filter(x=>now-x.at<1800000)
  }
  function issue(program,binding,result){
    if(!result||!result.pending&&["complete","yield","halt","interrupted","cancelled","declined"].includes(result.reason))return
    const id=key(program,binding),r=stops.get(id),at=performance.now()
    const reason=result.pending?"unresolved":result.reason??"interrupted"
    const hint=reason==="unresolved"?"先按原号核对操作，不能重发":
      ["gap","deadline","wait-timeout"].includes(reason)?"检查取景成本与等待期限":
      ["track-uncertain","track-changed","target-changed","reacquire-timeout"].includes(reason)?"重新定位并核对可见范围":
      reason.startsWith("handoff-")?"重新核对两个来源及证据时效":"重新观察后再安排余项"
    const count=r&&at-r.at<1800000&&r.reason===reason?r.count+1:1
    stops.delete(id);stops.set(id,{at,reason,count,hint});rows.delete(id)
    if(stops.size>16)stops.delete(stops.keys().next().value)
  }
  function suggest(program,binding){
    const samples=recent(key(program,binding))
    const {tick}=programBudget(program),observations=samples.length
    const failure=stops.get(key(program,binding))
    if(observations<2&&failure&&performance.now()-failure.at<1800000){
      const {reason,count,hint}=failure
      return {observations,tick,eligible:false,reason:"recent-stop",prior:{reason,count,hint}}
    }
    if(observations<2)return {observations,tick,reason:"needs-history",eligible:false}
    const typical=median(samples.map(s=>s.typical)),tail=median(samples.map(s=>s.tail))
    const blocked=program.limit||program.strategy!=="monitor"||program.sync||program.on||
      Object.values(program.watch).some(v=>["track","sound","motion","diff"].includes(v[0]))
    const cap=Math.min(250,Math.floor((program.gap??450)/4),tick*2)
    const proposed=Math.max(tick,Math.min(cap,Math.ceil(typical)))
    const stable=samples.every(s=>s.tail<(program.gap??450)/2)&&tail<=(program.gap??450)/3
    const eligible=!blocked&&stable&&proposed>tick
    return {observations,tick,typical,tail,suggestedTick:eligible?proposed:tick,eligible,
      reason:blocked?"fixed-semantics":!stable?"variable-load":eligible?"observed-capture":"keep-pace"}
  }
  function note(program,binding,report){
    if(report?.reason!=="complete"||report.pending||report.sent!==0||report.outcome?.visual!==true||program.limit||report.stages!==1)return
    const m=report.metrics,t=m?.acquireMs,delay=m?.gapMs?.p95
    if(!t||t.n<8||!Number.isFinite(t.p50)||!Number.isFinite(delay))return
    const id=key(program,binding),v=recent(id)
    v.push({at:performance.now(),typical:t.p50,tail:delay})
    if(v.length>=2)stops.delete(id)
    rows.delete(id);rows.set(id,v.slice(-8));if(rows.size>16)rows.delete(rows.keys().next().value)
  }
  return {note,issue,suggest,clear(){rows.clear();stops.clear()}}
}
