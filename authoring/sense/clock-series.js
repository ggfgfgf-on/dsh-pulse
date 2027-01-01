import {setTimeout as wait} from "node:timers/promises"
import {GrantClock} from "../field.js"

const down=n=>Math.floor(n*1000)/1000,up=n=>Math.ceil(n*1000)/1000
const interval=850,minimumSpan=1500,minimumGroups=3,maxGap=1600
const retryAfter=[1,2,4]
const fault={timeout:"响应超时",rtt:"往返超过 80 ms",connection:"连接中断",changed:"来源换代",
  gap:"应答跳号",inconsistent:"偏移区间不相容",stale:"组间隔过长"}
const labels={ready:"连续",recovered:"已重同步",warming:"新段不足",waiting:"等待重取",interrupted:"窗口结束，未恢复",exhausted:"已到重试上限"}
export class ClockBreak extends Error {
  constructor(reason="connection"){super(reason);this.reason=reason}
}

function subtract(a,b){return {lowMs:down(a.lowMs-b.highMs),highMs:up(a.highMs-b.lowMs)}}
function meaningful(points){return points.length>=minimumGroups&&points.at(-1).at-points[0].at>=minimumSpan}
// A fresh suffix is a diagnostic, never a grant or a hardware clock adjustment.
function rememberSegment(s){
  if(!s.watch||!meaningful(s.points))return
  const observations=[];compare(s,null,observations)
  const item=observations[0];if(!item)return
  s.closed.push(item);if(s.closed.length>8)s.closed.shift()
}
// Expand each actual bracket to cover the entire shared suffix before
// intersecting. One narrow middle probe can constrain two slow endpoints.
export function commonOffset(points){
  const first=points[0].at,last=points.at(-1).at
  let low=-Infinity,high=Infinity
  for(const point of points){
    const drift=up(Math.max(point.at-first,last-point.at)*.0001)
    low=Math.max(low,down(-point.highMs-drift));high=Math.min(high,up(-point.lowMs+drift))
  }
  if(!Number.isFinite(low+high)||low>high)throw Error("校时区间没有共同解。")
  return {low,high}
}
function alignment(lanes,rounds){
  const aligned=lanes.filter(s=>meaningful(s.points)&&s.points.at(-1).round===rounds)
  if(!aligned.length)return []
  const count=Math.min(...aligned.map(s=>s.points.length))
  if(!aligned.every(s=>meaningful(s.points.slice(-count))))return []
  return aligned.map(s=>{
    const last=s.points.at(-1),first=s.points.at(-count)
    const offsetRange=commonOffset(s.points.slice(-count))
    return {source:s.source,fromRound:first.round,toRound:last.round,groups:count,offsetRange,
      hostStart:up(first.at),hostEnd:down(last.at),
      usableRemoteMs:[up(first.at-offsetRange.low+.01),down(last.at-offsetRange.high-.01)],
      addToRemoteMs:{low:down(-last.highMs),high:up(-last.lowMs)},
      uncertaintyMs:up(last.highMs-last.lowMs),historical:true}
  })
}
function lane(id){
  return {source:id,points:[],breaks:[],closed:[],failures:0,restored:0,retryAt:0,retries:0,missed:0,attempts:0,valid:0,discarded:0}
}
function status(s,finished){
  const rows=s.points,ok=meaningful(rows)
  const state=ok?(s.breaks.length?"recovered":"ready"):rows.length?"warming":
    s.retryAt===Infinity?"exhausted":s.breaks.length?(finished?"interrupted":"waiting"):"warming"
  return {source:s.source,state,groups:rows.length,spanMs:rows.length?Math.floor(rows.at(-1).at-rows[0].at):0,
    attempts:s.attempts,validReplies:s.valid,usedReplies:finished&&ok?6*rows.length:0,retries:s.retries,
    ...(s.watch?{recoveries:s.restored,priorSegments:s.closed.map(t=>({...t,drift:{...t.drift}}))}:{}),
    ...(!finished&&state==="waiting"?{nextRound:s.retryAt}:{}),
    missedRounds:s.missed,discardedGroups:s.discarded,interruptions:s.breaks.map(b=>({...b}))}
}
function interrupt(s,reason,round){
  rememberSegment(s)
  s.breaks.push({round,reason,previousGroups:s.points.length})
  const budget=s.watch?12:retryAfter.length
  const backoff=s.watch?Math.min(s.failures++,retryAfter.length-1):s.retries
  s.discarded+=s.points.length;s.points=[];s.retryAt=s.retries<budget?round+retryAfter[backoff]:Infinity
  s.missed++
  // Clear continuity only. The highest observed timestamp/sequence and retired
  // generations stay with the command, including the reply that caused a break.
  s.previous=undefined
}

function commit(s,round,at){
  const r=s.clock.offsetAt(at),prev=s.points.at(-1)
  if(!r||s.rtt.length!==6)return interrupt(s,"stale",round)
  const worst=Math.max(...s.rtt)
  // The remote stamp can occur anywhere inside its host round trip.
  const slack=worst*.0001+Math.max(1,Math.abs(r.lowMs),Math.abs(r.highMs))*Number.EPSILON*2
  const point={round,at,worst,lowMs:down(r.lowMs-slack),highMs:up(r.highMs+slack)}
  let lo=point.lowMs,hi=point.highMs
  if(prev){
    const elapsed=at-prev.at
    if(round!==prev.round+1||elapsed<=0||elapsed>maxGap)return interrupt(s,"stale",round)
    // Propagate the intersection of the ENTIRE segment. Adjacent intersections
    // alone can hide a jump behind one very wide intermediate observation.
    lo=Math.max(lo,down(prev.lo-elapsed*.0001));hi=Math.min(hi,up(prev.hi+elapsed*.0001))
    if(lo>hi)return interrupt(s,"inconsistent",round)
  }
  s.points.push({...point,lo,hi})
  if(s.watch&&s.failures&&meaningful(s.points)){s.failures=0;s.restored++}
}

function compare(s,ref,observations){
  // Only the shared suffix ending in the same completed round is comparable.
  const length=ref?Math.min(s.points.length,ref.points.length):s.points.length
  if(length<minimumGroups)return
  const a=s.points.slice(-length),b=ref?.points.slice(-length)
  if(!meaningful(a)||b&&a.some((p,i)=>p.round!==b[i].round||p.at!==b[i].at))return
  const elapsed=a.at(-1).at-a[0].at
  const relative=i=>b?subtract(a.at(i),b.at(i)):a.at(i)
  // Use unconstrained endpoint brackets for observed mean drift. The 100 ppm
  // continuity assumption must not be returned as a measurement of the rate.
  const last=relative(-1),delta=subtract(last,relative(0))
  const lowPpm=down(delta.lowMs*1e6/elapsed),highPpm=up(delta.highMs*1e6/elapsed)
  observations.push({source:s.source,relativeTo:ref?.source??null,groups:length,spanMs:Math.floor(elapsed),
    fromRound:a[0].round,toRound:a.at(-1).round,lowMs:last.lowMs,highMs:last.highMs,
    uncertaintyMs:up(last.highMs-last.lowMs),drift:{lowPpm,highPpm,
      direction:lowPpm>0?"faster":highPpm<0?"slower":"unresolved"}})
}

function describe(lanes,rounds,finished){
  const sources=lanes.map(s=>status(s,finished))
  const base={mode:"each",rounds,sources,historical:finished,authorized:false,verified:false,physicalDevicesVerified:false}
  if(lanes[0].watch){
    base.watch=true;base.alignment=alignment(lanes,rounds)
    base.common=base.alignment.length===lanes.length
  }
  if(!finished)return {...base,finished:false}
  const observations=[]
  for(let n=0;n<lanes.length;n++){
    compare(lanes[n],null,observations)
    for(let k=0;k<n;k++)compare(lanes[n],lanes[k],observations)
  }
  const accepted=lanes.filter(s=>meaningful(s.points)).flatMap(s=>s.points)
  return {...base,finished:true,complete:observations.length===lanes.length*(lanes.length+1)/2,
    probes:accepted.length*6,worstRoundTripMs:accepted.length?up(Math.max(...accepted.map(x=>x.worst))):null,observations}
}

// Six synchronised send slots per round. A failed lane leaves the current
// burst immediately; its backoff skips whole rounds, never other sources.
export async function measureEach(sources,read,checkScope,signal,until,progress,watch=false){
  const lanes=sources.map(s=>({...s,...lane(s.id),watch}))
  let round=0
  progress(describe(lanes,round,false))
  while(performance.now()<until){
    const began=performance.now()
    round++
    const active=[]
    for(const s of lanes){
      if(round<s.retryAt){s.missed++;continue}
      if(s.retryAt){s.retries++;s.retryAt=0}
      s.rtt=[];s.clock=new GrantClock();active.push(s)
    }
    for(let i=0;i<6;i++){
      const participants=active.filter(s=>!s.retryAt)
      if(!participants.length)break
      if(i)await wait(45,null,{signal})
      await checkScope()
      const batch=new AbortController()
      try{
        await Promise.all(participants.map(async s=>{
          const timeout=AbortSignal.timeout(180)
          const run=AbortSignal.any([signal,batch.signal,timeout])
          s.attempts++
          try{await read(s,run);s.valid++}
          catch(error){
            signal.throwIfAborted();batch.signal.throwIfAborted()
            if(!(error instanceof ClockBreak))throw error
            interrupt(s,timeout.aborted?"timeout":error.reason,round)
          }
        }))
      }finally{batch.abort()}
    }
    await checkScope()
    const at=performance.now()
    for(const s of active)if(!s.retryAt)commit(s,round,at)
    progress(describe(lanes,round,false))
    if(lanes.every(s=>s.retryAt===Infinity))break
    const next=began+interval
    if(next>=until)break
    if(next>at)await wait(next-at,null,{signal})
  }
  await checkScope()
  return describe(lanes,round,true)
}

export function reportEach(report){
  const {finished,complete,observations,sources}=report
  const title=!finished?"逐源校时进行中，仅列已结束轮次":complete?"逐源校时已结束，全部来源可比较":
    observations.length?"逐源校时已结束，只有部分来源可比较":"逐源校时已结束，没有足够的连续记录"
  const lines=[`${title}。共 ${report.rounds} 轮。`]
  if(finished&&report.probes)lines.push(`计入末段的应答共 ${report.probes} 次，最长往返 ${report.worstRoundTripMs} ms。`)
  if(report.watch){
    lines.push(report.common?"最近完整轮次有共同时间段。":"部分来源尚未恢复，不将缺失来源当作已同步。")
    for(const item of report.alignment){
      const range=item.addToRemoteMs
      lines.push(`${item.source}：第 ${item.fromRound}–${item.toRound} 轮，换算到本机时间需加 [${range.low}, ${range.high}] ms。仅对应最近轮次，不能外推。`)
    }
    lines.push("断开后重建独立片段。连续恢复三组后重新计算退避，每源最多重取 12 次。")
  }
  for(const s of sources){
    const lost=s.interruptions.map(b=>`第 ${b.round} 轮${fault[b.reason]}`).join("、")
    const state=s.nextRound?`剩余时间允许时，第 ${s.nextRound} 轮重取`:labels[s.state]
    lines.push(`${s.source}：${state}，末段 ${s.groups} 组 / ${s.spanMs} ms，已重取 ${s.retries} 次。${lost}`)
    if(report.watch)lines.push(`  已恢复 ${s.recoveries} 段，保留 ${s.priorSegments.length} 段历史，未拼接到当前段。`)
  }
  for(const r of observations??[]){
    const {lowPpm,highPpm,direction}=r.drift
    const trend=direction==="faster"?"前者较快":direction==="slower"?"前者较慢":"区间含零，快慢未定"
    lines.push(`${r.source} 减 ${r.relativeTo??"本机"}：末次时差 [${r.lowMs}, ${r.highMs}] ms；第 ${r.fromRound}–${r.toRound} 轮共 ${r.groups} 组 / ${r.spanMs} ms，平均漂移 [${lowPpm}, ${highPpm}] ppm（${trend}）。`)
  }
  if(finished&&!complete)lines.push("只比较连续至少三组、首末相隔至少 1.5 秒的共同末段。缺项请检查连接后重新校时。")
  return lines.join("\n")
}

// No extrapolation outside the continuous common suffix. Report the full
// range from both endpoint brackets plus the measured clock uncertainty.
export function alignEvents(summary,events){
  if(!summary?.finished||!summary.watch||!summary.common||!summary.alignment?.length)
    throw Error("需当前工作区最近一次完成且有共同末段的 resync=watch 校时。")
  const lanes=summary.alignment,bySource=new Map(lanes.map(lane=>[lane.source,lane]))
  const reference=Math.max(...lanes.map(m=>m.hostStart)),end=Math.min(...lanes.map(m=>m.hostEnd))
  if(bySource.size!==lanes.length||!Number.isFinite(reference+end)||reference>=end||lanes.some(m=>
    m.fromRound!==lanes[0].fromRound||m.toRound!==lanes[0].toRound||
    !Number.isFinite(m.offsetRange?.low+m.offsetRange?.high)||m.offsetRange.low>m.offsetRange.high))
    throw Error("校时来源缺失、重复或没有可用的共同时间段。")
  const times=events.map((event,index)=>{
    const {stampMs,source,uncertaintyMs}=event
    const model=bySource.get(source)
    if(!model||!Number.isFinite(stampMs)||!Number.isFinite(uncertaintyMs)||uncertaintyMs<0)
      throw Error("事件不在这次校时的来源中，或时间不完整。")
    const {offsetRange}=model
    const low=down(stampMs-uncertaintyMs+offsetRange.low),high=up(stampMs+uncertaintyMs+offsetRange.high)
    if(low<reference||high>end)throw Error("事件超出共同连续时段，不向前后外推。")
    return {number:index+1,source,earliestMs:down(low-reference),latestMs:up(high-reference)}
  })
  const pairs=[]
  for(const [i,a] of times.entries())for(const b of times.slice(i+1)){
    pairs.push({first:a.number,second:b.number,order:a.latestMs<b.earliestMs?"before":b.latestMs<a.earliestMs?"after":"uncertain",
      gapMs:[down(b.earliestMs-a.latestMs),up(b.latestMs-a.earliestMs)]})
  }
  return {times,pairs,commonSpanMs:down(end-reference),relativeTo:"common-start",historical:true,causal:false,authorized:false,verified:false,physicalDevicesVerified:false}
}
