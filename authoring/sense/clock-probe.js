import {randomUUID} from "node:crypto"
import {setTimeout as wait} from "node:timers/promises"
import {z} from "zod"
import {GrantClock} from "../field.js"
import {bounded} from "./structured.js"
import {ClockBreak,measureEach,reportEach} from "./clock-series.js"

const response=z.strictObject({id:z.string().uuid(),generation:z.union([z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/),z.number().int().nonnegative().safe()]),
  sequence:z.number().int().positive().safe(),stamp:z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER)})
const refused="校时未通过。请用 /pulse listen sources 核对来源名称，再检查连接。单次往返须 ≤80 ms。"
class ClockIntegrity extends Error {}
const integrityIssue=(source,issue)=>new ClockIntegrity(`校时未通过。${source}：${issue}，整次记录已作废。请核对来源后重新校时。`)

const floor3=n=>Math.floor(n*1000)/1000,ceil3=n=>Math.ceil(n*1000)/1000
function difference(a,b){
  return {lowMs:floor3(b.lowMs-a.highMs),highMs:ceil3(b.highMs-a.lowMs)}
}
function drift(first,last,elapsed){
  if(elapsed<1500)return null
  const d=difference(first,last)
  return {lowPpm:floor3(d.lowMs*1e6/elapsed),highPpm:ceil3(d.highMs*1e6/elapsed)}
}
function coherent(prior,now){
  const allowed=(now.at-prior.at)*.0001
  return allowed>=0&&now.at-prior.at<=1600&&now.ranges.every((r,i)=>
    r.lowMs<=prior.ranges[i].highMs+allowed&&r.highMs>=prior.ranges[i].lowMs-allowed)
}
function compareRange(names,series){
  const start=series[0],last=series.at(-1),elapsed=last.at-start.at
  const observations=[]
  const row=(i,j)=>{
    const range=point=>j===-1?point.ranges[i]:difference(point.ranges[j],point.ranges[i])
    observations.push({source:names[i],relativeTo:j===-1?null:names[j],...range(last),drift:drift(range(start),range(last),elapsed)})
  }
  for(let i=0;i<names.length;i++){row(i,-1);for(let j=0;j<i;j++)row(i,j)}
  return {observations,spanMs:Math.floor(elapsed),groups:series.length}
}

function render(summary){
  const {names,observations,groups,spanMs,restarted}=summary
  const note="仅为历史测量，不修改系统时钟，不证明物理设备同步，也不授予读取或操作权限。"
  const origin=names.some(n=>n.startsWith("local:"))?"本机进程的计时起点不同，时差包含启动先后，不代表音画延迟。\n":""
  if(summary.mode==="each")return origin+reportEach(summary)+"\n"+note
  const lines=observations.map(r=>{
    const direction=!r.drift?"":r.drift.lowPpm>0?"前者较快":r.drift.highPpm<0?"前者较慢":"区间含零，快慢未定"
    const rate=r.drift?`；平均相对漂移区间 [${r.drift.lowPpm}, ${r.drift.highPpm}] ppm（${direction}）`:""
    return `${r.source} 减 ${r.relativeTo??"本机"} 的时差区间 [${r.lowMs}, ${r.highMs}] ms${rate}`
  })
  return origin+[`校时来源 ${names.join("、")}：${summary.probes} 次应答连续，最长往返 ${summary.worstRoundTripMs} ms。首项比较宽度上界 ${summary.uncertaintyMs} ms。`,
    ...(groups>1?[`${restarted?"中断后全组重新同步，旧段未合并。":""}本段 ${groups} 组、首末相隔 ${spanMs} ms。漂移包含测量不确定度。`]:[]),
    ...lines,note].join("\n")
}

// Diagnostic only. It never opens the application reader or changes the clock of a later grant.
export class ClockProbes {
  #active=new Map();#last=new WeakMap();#removals=new Set()
  revoke(agent){this.#last.get(agent)?.remove();this.#active.get(agent)?.abort();this.#active.delete(agent)}
  close(){
    for(const agent of this.#active.keys())this.revoke(agent)
    for(const remove of this.#removals)remove()
    this.#last=new WeakMap()
  }
  #remember(agent,workspace,life,summary){
    const target=new WeakRef(agent)
    const remove=()=>{
      const owner=target.deref()
      if(owner&&this.#last.get(owner)?.remove===remove)this.#last.delete(owner)
      clearTimeout(expiry);life.removeEventListener("abort",remove);this.#removals.delete(remove)
    }
    const expiry=setTimeout(remove,60000);expiry.unref?.()
    this.#last.set(agent,{summary,life,workspace,until:performance.now()+60000,remove})
    this.#removals.add(remove);life.addEventListener("abort",remove,{once:true})
  }
  running(agent){return this.#active.has(agent)}
  progress(agent,workspace){
    const job=this.#active.get(agent)
    if(!job)return null
    if(job.workspace!==workspace){this.revoke(agent);return null}
    if(job.signal.aborted||job.stop.aborted)return null
    return structuredClone(job.progress??{mode:"group",finished:false,authorized:false})
  }
  report(agent,workspace){
    const progress=this.progress(agent,workspace)
    if(progress)return progress.mode==="each"?reportEach(progress)+(progress.watch?"\n仅报告最近完整轮次，尚未定稿。":"\n尚未完成，不提供时差或漂移。"):"正在全组校时，结束后可查看历史摘要。"
    const item=this.last(agent,workspace)
    if(!item)return "当前没有可用的校时记录。请用 /pulse listen sources 查看本会话支持的时钟。"
    const left=Math.max(1,Math.ceil((this.#last.get(agent).until-performance.now())/1000))
    return `最近一次校时 · 历史摘要剩余 ${left} 秒。\n`+render(item)
  }
  last(agent,workspace){
    const item=this.#last.get(agent)
    if(!item)return null
    if(item.workspace!==workspace||item.life.aborted||performance.now()>=item.until){item.remove();return null}
    return structuredClone(item.summary)
  }
  async run(name,ctx,registry,agent,workspace,signal,other,span=0,each=false,watch=false){
    this.revoke(agent)
    const names=[name,...(Array.isArray(other)?other:other?[other]:[])]
    if(names.length>4||new Set(names).size!==names.length)throw Error("需要一到四个不同的校时来源。")
    if(watch&&!each)throw Error("持续校时须选逐源恢复。")
    if(span!==0&&(!Number.isInteger(span)||span<3||span>(watch?180:30)))throw Error("普通校时 3–30 秒，watch 为 3–180 秒。")
    if(each&&!span)throw Error("逐源恢复须同时指定 seconds=3..30。")
    const sources=names.map(id=>({id,peer:registry.clockProbe(id),retired:new Set()}))
    const missing=sources.filter(s=>!s.peer).map(s=>s.id)
    if(missing.length)throw Error(`${missing.join("、")} 不支持独立校时或尚未就绪。用 /pulse listen sources 查看本会话的可用时钟。`)
    const local=new AbortController(),deadline=AbortSignal.timeout(span*1000+1800)
    const life=AbortSignal.any(sources.map(s=>s.peer.life))
    const stop=AbortSignal.any([signal,life,local.signal,deadline])
    local.workspace=workspace;local.stop=stop;this.#active.set(agent,local)
    const publish=summary=>{
      stop.throwIfAborted()
      if(this.#active.get(agent)!==local)throw Error()
      const text=render(summary)
      this.#remember(agent,workspace,life,summary)
      return text
    }
    const checkScope=async()=>{
      const at=await bounded(stop,()=>ctx.workspaceFiles.scopeOf(agent.id,stop))
      if(at?.sessionId!==agent.id||at.workspaceRoot!==workspace||this.#active.get(agent)!==local)throw new ClockIntegrity("校时未通过。会话或工作区已改变，未保留记录。")
      stop.throwIfAborted()
    }
    async function read(s,run){
      const id=randomUUID(),sentMs=performance.now()
      let raw
      try{raw=await bounded(run,()=>s.peer.probe({id,agent,workspace,signal:run}))}
      catch{stop.throwIfAborted();throw new ClockBreak()}
      if(run.aborted){stop.throwIfAborted();throw new ClockBreak("timeout")}
      const receivedMs=performance.now(),data=response.safeParse(raw),previous=s.previous
      if(!data.success)throw integrityIssue(s.id,"应答格式不符")
      const reply=data.data
      if(reply.id!==id)throw integrityIssue(s.id,"应答编号不符")
      if(s.retired.has(reply.generation))throw integrityIssue(s.id,"已结束的代次再次应答")
      const floor=s.floor
      if(floor?.generation===reply.generation&&(reply.sequence<=floor.sequence||reply.stamp<=floor.stamp))throw integrityIssue(s.id,"同一代次的序号或时间重复、倒退")
      if(floor&&floor.generation!==reply.generation)s.retired.add(floor.generation)
      s.floor=reply
      if(receivedMs-sentMs>80)throw new ClockBreak("rtt")
      if(previous&&reply.generation!==previous.generation)throw new ClockBreak("changed")
      if(previous&&reply.sequence!==previous.sequence+1)throw new ClockBreak("gap")
      try{s.clock.read({sentMs,receivedMs,remoteMs:reply.stamp,sampleMs:reply.stamp},sentMs,receivedMs,reply.generation)}
      catch{throw new ClockBreak("inconsistent")}
      s.rtt.push(receivedMs-sentMs);s.previous=reply
    }
    const burst=async()=>{
      for(const s of sources)s.clock=new GrantClock()
      for(let i=0;i<6;i++){
        if(i)await wait(45,null,{signal:stop})
        await checkScope()
        const batch=new AbortController(),run=AbortSignal.any([stop,batch.signal,AbortSignal.timeout(180)])
        try{await Promise.all(sources.map(s=>read(s,run)));run.throwIfAborted()}
        finally{batch.abort()}
      }
      await checkScope()
      const at=performance.now(),ranges=sources.map(s=>s.clock.offsetAt(at))
      if(ranges.some(r=>!r))throw new ClockBreak()
      return {at,ranges}
    }
    const start=performance.now(),until=start+span*1000
    const series=[];let restarted=false,discarded=0
    for(const s of sources)s.rtt=[]
    try{
      if(each){
        const result=await measureEach(sources,read,checkScope,stop,until,progress=>{local.progress=progress},watch)
        await checkScope()
        return publish({...result,names})
      }
      for(;;){
        try{
          const point=await burst()
          if(series.length&&!coherent(series.at(-1),point))throw new ClockBreak()
          series.push(point)
          if(point.at>=until)break
          await wait(Math.min(680,Math.max(1,until-point.at)),null,{signal:stop})
        }catch(e){
          stop.throwIfAborted()
          if(!span||restarted||!(e instanceof ClockBreak)||performance.now()+1500>until)throw e
          // Discard every endpoint together. Never estimate drift across a break.
          restarted=true;discarded=series.length;series.length=0
          for(const s of sources){s.previous=undefined;s.rtt=[]}
          await wait(160,null,{signal:stop});await checkScope()
        }
      }
      await checkScope()
      const {observations,spanMs,groups}=compareRange(names,series)
      if(span&&(spanMs<1500||groups<3))throw new ClockBreak()
      const rtt=sources.flatMap(s=>s.rtt),{lowMs,highMs}=observations.find(r=>names.length===1?r.relativeTo===null:r.relativeTo===name)
      const summary={source:name,...(names.length>1?{secondSource:names[1]}:{}),probes:rtt.length,worstRoundTripMs:Math.ceil(Math.max(...rtt)*100)/100,
        uncertaintyMs:ceil3(highMs-lowMs),lowMs,highMs,historical:true,physicalDevicesVerified:false,authorized:false,verified:false,
        observations,groups,spanMs,restarted,discardedGroups:discarded}
      return publish({...summary,names,mode:"group",finished:true,complete:true})
    }catch(error){
      if(signal.aborted||local.signal.aborted)throw Error("校时已取消，未保留结果。")
      if(life.aborted)throw Error("校时未通过。来源已注销或所选进程已关闭，整次结果已撤销。请重新查看 /pulse listen sources。")
      if(deadline.aborted)throw Error("校时未通过。计时窗口已超时，未保留结果。请检查往返延迟。")
      if(error instanceof ClockIntegrity)throw error
      throw Error(refused)
    }finally{
      if(this.#active.get(agent)===local)this.#active.delete(agent)
      local.abort()
    }
  }
}
