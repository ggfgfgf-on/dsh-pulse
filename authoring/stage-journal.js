// A journal holds timings and counters, never frames, model answers, targets or input text.
const maxRows=64, lifetime=30*60*1000
const ms=n=>Math.max(0,Math.round(n))
const add=ns=>ns.reduce((a,b)=>a+b,0)
function median(values){
  const ns=[...values].sort((a,b)=>a-b),n=ns.length
  return n?Math.round((ns[(n-1)>>1]+ns[n>>1])/2):null
}
function safe(row){
  const {startMs,endMs,actions,seen,complete,pending}=row
  if(![startMs,endMs,actions,seen].every(n=>Number.isSafeInteger(n)&&n>=0)||endMs<startMs||
     actions>1000000||seen>actions||typeof complete!=="boolean"||typeof pending!=="boolean"||
     complete&&(pending||seen!==actions))throw Error("Invalid stage counters")
  return {startMs,endMs,actions,seen,complete,pending}
}

// Public import accepts caller-owned scalar rows from ONE task in a common monotonic timeline.
// No guessed model latency: betweenMs can include user review, process start and application waits.
export function summarizeStages(samples){
  if(!Array.isArray(samples)||samples.length>4096)throw Error("Expected at most 4096 ordered stage records")
  const rows=Array.from(samples,safe),gaps=[],merges=[]
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i],gap=b.startMs-a.endMs
    if(gap<0)throw Error("Overlapping or out-of-order stages")
    gaps.push(gap)
    if(a.complete&&b.complete&&a.actions>0&&b.actions>0&&a.actions+b.actions<=4&&gap>=500)
      merges.push({after:i,gapMs:gap})
  }
  const withinMs=add(rows.map(r=>r.endMs-r.startMs)),betweenMs=add(gaps),span=withinMs+betweenMs
  const pending=rows.filter(r=>r.pending).length,failed=rows.filter(r=>!r.complete).length
  const suggestions=[]
  if(pending)suggestions.push("review-original")
  if(!pending&&merges.length)suggestions.push("consider-stage")
  if(span&&betweenMs>withinMs)suggestions.push("measure-handoffs")
  return {stages:rows.length,actions:add(rows.map(r=>r.actions)),seen:add(rows.map(r=>r.seen)),
    withinMs,betweenMs,medianGapMs:median(gaps),maxGapMs:gaps.length?Math.max(...gaps):null,
    betweenPercent:span?Math.round(1000*betweenMs/span)/10:null,failed,pending,
    candidates:pending?[]:merges.sort((a,b)=>b.gapMs-a.gapMs).slice(0,5),suggestions,
    historical:true,authorized:false,dispatched:false}
}

// Only consecutive records of the same bound subject may suggest a merge. Change of binding
// or workspace starts a new window; interruption and unknown delivery break the chain.
export function stageJournal(){
  let history=[],binding
  const ids=new WeakMap()
  function identify(owner){
    if(!owner||typeof owner!=="object")return owner
    if(!ids.has(owner))ids.set(owner,Symbol())
    return ids.get(owner)
  }
  function clear(){history=[];binding=undefined}
  function prune(){
    const before=Math.floor(performance.now())-lifetime
    while(history.length&&history[0].endMs<before)history.shift()
  }
  function metrics(){prune();return summarizeStages(history)}
  function finish(owner,begin,result){
    owner=identify(owner)
    const endMs=ms(performance.now()),startMs=ms(begin)
    if(!owner||binding!==owner||history.at(-1)?.endMs>startMs)clear()
    binding=owner
    const actions=result.attempted??result.sent,seen=result.seen
    if(!Number.isSafeInteger(actions)||actions<0||actions>1000000||!Number.isSafeInteger(seen)||seen<0||seen>actions){
      clear();return
    }
    const pending=!!result.pending
    history.push({startMs,endMs,actions,seen,pending,complete:result.reason==="complete"&&!pending&&actions===seen})
    if(history.length>maxRows)history.shift()
    return metrics()
  }
  return {finish,metrics,clear,rows(){prune();return history.map(r=>({...r}))}}
}

export function stageAdvice(summary){
  if(summary?.pending)return "先核对原操作，不能重放或合并未决输入。"
  if(summary?.candidates.length)return "相邻短批次之间有空档。同一目标、授权范围和确认条件均可确定时，考虑用 steps 或 series 减少交接。"
  if(summary?.suggestions.includes("measure-handoffs"))return "批间时间超过批内时间。分别测量规划、进程启动和等待用户的区间。"
  return null
}

// A late completion cannot re-create a cleared journal or leak into a replacement session.
export class SessionJournals {
  #agents=new WeakMap()
  clear(agent){this.#agents.delete(agent)}
  begin(agent,workspace,channel,binding){
    let entry=this.#agents.get(agent)
    if(!entry||entry.workspace!==workspace){
      entry={workspace,window:stageJournal(),page:stageJournal()};this.#agents.set(agent,entry)
    }
    const started=performance.now()
    let done=false
    return result=>{
      if(done||this.#agents.get(agent)!==entry)return
      done=true
      return entry[channel].finish(binding,started,result)
    }
  }
  read(agent,workspace){
    const current=this.#agents.get(agent)
    const entry=current?.workspace===workspace?current:null
    return {window:entry?.window.metrics()??summarizeStages([]),page:entry?.page.metrics()??summarizeStages([])}
  }
}

export function efficiencyText(report){
  const rows=["Pulse · 当前会话的连续执行（最近 30 分钟）"]
  for(const [key,label] of [["window","窗口"],["page","页面"]]){
    const s=report[key]
    if(!s.stages)continue
    const gap=s.medianGapMs===null?"尚无交接":`批间共 ${s.betweenMs} ms，中位 ${s.medianGapMs} ms`
    rows.push(`${label} ${s.stages} 批 · ${s.actions} 次尝试，${s.seen} 次反馈 · 批内 ${s.withinMs} ms，${gap}`)
    const advice=stageAdvice(s);if(advice)rows.push(advice)
  }
  if(rows.length===1)rows.push("未记录可比较的窗口或页面程序。")
  rows.push("只统计当前绑定的历史结果。反馈不代表操作正确，空档不等于推理时间。外部 SDK 请查 session.status().efficiency。")
  return rows.join("\n")
}
