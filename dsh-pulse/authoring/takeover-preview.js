import {z} from "zod"

const key=z.string().regex(/^[A-Za-z0-9_-]{1,48}$/)
const sequence=z.number().int().min(1).max(1_000_000)
const vector=z.array(z.number().int().min(-1_000_000).max(1_000_000)).min(1).max(8)
const attempt=z.number().int().min(1).max(2)
const fact=z.strictObject({key,job:key,instance:key,step:sequence,revision:sequence,attempt,
  state:z.enum(["accepted","applied","skipped","denied","no_proof"]),before:vector,after:vector})
const remote=z.strictObject({workspace:key,owner:key,fence:sequence,instance:key,revision:sequence,values:vector,entries:z.array(fact).max(8)})
export const takeoverPreview=z.strictObject({action:z.literal("takeoverProbe"),sample:z.strictObject({
  workspace:key,job:key,instance:key,revision:sequence,owner:key,fence:sequence,signal:z.enum(["run","stop","change"]),
  initial:vector,plan:z.array(z.strictObject({key,after:vector})).min(1).max(8),
  intents:z.array(z.strictObject({key,attempt,verified:z.boolean()})).max(8),remote:remote.nullable()
})})
const equal=(a,b)=>a.length===b.length&&a.every((n,i)=>n===b[i])
const message={
  stale_owner:"持有者或代次已变，旧执行者不能继续。",binding:"工作区、实例或版本不符，先核对原任务。",
  layout:"计划、意图或回执的顺序不完整，不能跨过缺口。",different:"回执与该步业务编号、尝试或预期变化不符。",
  unreachable:"没有可用的独立查询结果，先保留未决。",missing:"本地已有意图，服务没有提供可核实结果。",
  pending:"服务仍在处理，先查原业务号，不得重发。",observed:"独立读回与已核实的业务前缀不符。",
  denied:"收到明确未应用的记录；下一次尝试仍需重新确认。",limit:"已达到两次尝试上限，交还复核。",
  stopped:"停止仍然有效。单列已生效的步骤，不继续下一步。",changed:"目标已变，原结果不能沿用到新目标。",
  grant:"这个步骤没有派发记录，继续前需要新的单步确认。",done:"给出的各步记录和读回一致。仅为输入诊断。"
}

// Reconstruct a contiguous prefix. The local checkpoint alone is never evidence.
export function inspectTakeover(input){
  const {sample:s}=takeoverPreview.parse(input),{plan,intents,remote:r,initial,signal}=s
  let prefix=0,verified=0,current=initial
  const finish=(result,reason)=>({simulation:true,result,reason,prefix,verified,total:plan.length,
    next:result==="confirm"?prefix+1:null,signal,actionable:false,canResend:false,notice:message[reason]})
  if(new Set(plan.map(t=>t.key)).size!==plan.length||plan.some(t=>t.after.length!==initial.length)||intents.length>plan.length||
     intents.some((t,i)=>t.key!==plan[i].key||!t.verified&&i<intents.length-1))return finish("review","layout")
  verified=intents.filter(t=>t.verified).length
  if(!r)return finish("unknown","unreachable")
  if(r.owner!==s.owner||r.fence!==s.fence)return finish("fenced","stale_owner")
  if(r.workspace!==s.workspace||r.revision!==s.revision||r.instance!==s.instance)return finish("review","binding")
  if(r.entries.length>intents.length||r.entries.some((v,i)=>v.step!==i+1))return finish("review","layout")
  let gap=null
  for(const [i,t]of intents.entries()){
    const a=r.entries[i],want=plan[i].after
    if(!a){if(t.verified||i!==intents.length-1)return finish("review","layout");gap="missing";break}
    if(a.job!==s.job||a.instance!==s.instance||a.revision!==s.revision||a.key!==t.key||a.attempt!==t.attempt||
       !equal(a.before,current)||!equal(a.after,want))return finish("review","different")
    if(a.state!=="applied"&&a.state!=="skipped"){
      if(t.verified||i!==intents.length-1)return finish("review","layout")
      gap=a.state==="denied"?(a.attempt===1?"denied":"limit"):a.state==="accepted"?"pending":"missing";break
    }
    if((a.state==="skipped")!==equal(current,want))return finish("review","different")
    current=want;prefix++
  }
  if(gap==="missing"){
    if(!equal(current,r.values)&&!equal(plan[prefix].after,r.values))return finish("review","observed")
    return finish("unknown",gap)
  }
  if(!equal(current,r.values))return finish("review","observed")
  if(gap==="pending")return finish("waiting",gap)
  if(signal==="change")return finish("review","changed")
  if(signal==="stop")return finish("stopped","stopped")
  if(gap==="limit")return finish("review","limit")
  if(prefix===plan.length)return finish("done","done")
  return finish("confirm",gap??"grant")
}
