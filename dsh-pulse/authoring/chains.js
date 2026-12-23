import {createHash,randomUUID} from "node:crypto"
import {z} from "zod"
import {jsonText} from "./isolate.js"
import {name,version,scene,pins,recipe,stream,fixtures,runChain} from "./chain-run.js"

const uuid=z.string().uuid(),count=z.number().int().safe().nonnegative()
const desc=z.string().trim().min(1).max(200)
const plan=z.strictObject({scene,steps:pins})
const check=z.strictObject({passed:count,total:count,failed:z.string().nullable()})
const revision=plan.extend({rev:version,uid:uuid,description:desc,used:z.boolean(),check:check.nullable()})
const record=z.strictObject({id:name,tag:uuid,active:version.nullable(),versions:z.array(revision).min(1).max(32)})
const stats=plan.extend({chain:uuid.nullable(),attempts:count,accepted:count,duplicates:count,cursor:count,
  streak:count,independent:z.boolean(),first:scene.nullable(),last:z.string().max(40),lastAt:count,
  lastVerifiedAt:count.nullable().default(null),lastFailure:z.string().max(40).nullable().default(null),
  times:z.array(count).max(32),dismissed:z.boolean()})
export const chainDomain={name:"pulse_review_chains",version:1,layout:"per-record",
  tables:{plans:{valueSchema:record},practice:{valueSchema:stats}}}
const edit={id:name,base:uuid},select={...edit,rev:version}
const draft={action:z.literal("draft"),id:name,base:z.union([uuid,z.literal("new")]),description:desc}
const req=z.union([
  z.strictObject({action:z.literal("list")}),
  z.strictObject({action:z.literal("records"),offset:count.optional()}),
  z.strictObject({action:z.literal("forget"),record:scene}),
  z.strictObject({action:z.literal("read"),id:name,rev:version.optional()}),
  z.strictObject({...draft,scene,steps:recipe}),z.strictObject({...draft,proposal:scene}),
  z.strictObject({action:z.literal("practice"),scene,steps:recipe,stream}),
  z.strictObject({action:z.literal("dismiss"),proposal:scene}),
  z.strictObject({action:z.literal("review"),...select,stream}),
  z.strictObject({action:z.enum(["test","activate","rollback"]),...select}),
  z.strictObject({action:z.enum(["disable","remove"]),...edit})
])
const fingerprint=parts=>createHash("sha256").update(JSON.stringify(parts)).digest("hex")
const publicSteps=steps=>steps.map(({uid,...rest})=>rest)
const digest=(p,chain)=>fingerprint([p.scene,chain,p.steps.map(s=>[s.id,s.rev,s.uid,s.expect,s.afterMs])])
const eligible=s=>!s.chain&&!s.dismissed&&s.streak>=3&&s.independent
const describe=s=>{
  if(!s)return null
  const times=s.times.slice().sort((a,b)=>a-b)
  const quantile=p=>times.length?times[Math.ceil(times.length*p)-1]:null
  return {attempts:s.attempts,accepted:s.accepted,duplicates:s.duplicates,streak:s.streak,
    distinctSessions:s.independent?"2+":s.first?"1":"0",last:s.last,lastAt:s.lastAt,
    lastVerifiedAt:s.lastVerifiedAt??null,lastFailure:s.lastFailure??null,handoffs:s.attempts-s.accepted-s.duplicates,
    p50Ms:quantile(.5),p95Ms:quantile(.95),window:times.length,eligible:eligible(s)}
}
const guide=[
  "只读技能链：从 pulse_skill 选择 2–4 个已经测试、启用的复查技能，固定子版本和驱动。每步独立读取同一目标。",
  "先 /pulse listen dom 或 /pulse listen api 名称，再 list 获取 scene 和一次性 source。组合只读 structure，不需要 text。",
  "若未知目标身份，先用 pulse_sense sample 查看结构，再重新授权。没有稳定 key、instance、role 时交还，不靠位置猜测。",
  "draft: id, base:new 或当前 tag, description, scene, steps:[{id,rev,expect,afterMs?:20|50|100}]。也可用 proposal 代替 scene 和 steps。",
  "子技能收到 observation:{key,instance,role,state,revision}, memory:{previous}（首步为 null，重试沿用本步记忆）, meta:{step,seq,...}。done.value 必须等于观察状态和 expect。",
  "test 用合成 row 测顺序、替换和消失；通过后 activate。测试、启用、review 和 rollback 都要 id,base:最新 tag,rev。read 可看版本；disable 后 remove。",
  "review: stream:{source,initial:{key,instance,role},limit:2..4,durationMs:100..3000}。可用 frames:[{atMs,observation}] 替代 source 做显式回放。失败不返回旧值。",
  "records 可分页查看未采用练习（offset 每页 16）。forget + record 清除独立示范统计，既有组合不受影响。",
  "practice: scene,steps,stream，限支持独立读取凭据的应用 history 授权。连续 3 次新凭据且至少 2 个会话才建议草稿。dismiss: proposal。回放不计，verified:false，不自动操作。"
].join("\n")

export class Chains {
  #tail=Promise.resolve();#jobs=new Set();#life=new AbortController()
  constructor(library,domain){
    this.library=library;this.plans=domain.table("plans");this.practice=domain.table("practice")
  }
  async close(){this.#life.abort();await Promise.allSettled([...this.#jobs].map(j=>j.work));await this.#tail}
  #queue(fn){const job=this.#tail.then(fn);this.#tail=job.catch(()=>{});return job}
  #cancel(key){for(const j of this.#jobs)if(j.key===key)j.stop.abort()}
  async call(workspace,raw,signal,session){
    if(!workspace||!session?.owner?.id||workspace!==session.workspace)throw Error("组合需要当前工作区。")
    if(this.#jobs.size>=8)throw Error("组合繁忙，请稍后重试。")
    jsonText(raw,98304)
    const parsed=req.safeParse(raw)
    if(!parsed.success)throw Error("组合参数不完整或含多余字段，请先用 pulse_chain list 核对格式。")
    const request=parsed.data,prefix=fingerprint([workspace])+"_"
    const stop=new AbortController(),active=AbortSignal.any([signal,this.#life.signal,stop.signal])
    active.throwIfAborted()
    const key=request.action==="review"?prefix+request.id:null
    const job={key,stop,work:this.#execute(prefix,request,active,session)}
    this.#jobs.add(job)
    try{const value=await job.work;active.throwIfAborted();return value}finally{this.#jobs.delete(job)}
  }
  async #execute(prefix,r,signal,session){
    const {workspace}=session,scope=async()=>{signal.throwIfAborted();await session.checkScope?.(signal);signal.throwIfAborted()}
    const entries=t=>Array.from(t.entries()).filter(([k])=>k.startsWith(prefix))
    const pin=steps=>this.library.pinReviews(workspace,steps)
    const readStats=v=>this.practice.get(prefix+digest(v,v.uid))
    const check=v=>{try{pin(v.steps);return null}catch(e){return e.message}}
    const info=row=>{
      const head=row.versions.at(-1),live=row.active&&row.versions[row.active-1]
      const blocked=live?check(live):null
      return {id:row.id,tag:row.tag,head:head.rev,active:row.active,description:head.description,
        activeDescription:live?.description??null,scene:live?.scene??head.scene,runnable:!!live&&!blocked,blocked,lastCheck:head.check}
    }
    const key=prefix+r.id,row=this.plans.get(key)
    const current=()=>{
      signal.throwIfAborted()
      if((this.plans.get(key)?.tag??"new")!==r.base)throw Error("组合版本已变化，请先 read 最新 tag。")
    }
    const save=async data=>{
      const item=record.parse({...data,tag:randomUUID()})
      await this.plans.put(key,item);this.#cancel(key);return info(item)
    }
    if(r.action==="list")return this.#queue(async()=>{
      await scope()
      const proposals=entries(this.practice).filter(([,s])=>eligible(s)).map(([k,s])=>({
        proposal:k.slice(prefix.length),scene:s.scene,steps:publicSteps(s.steps),blocked:check(s),stats:describe(s)}))
      const items=entries(this.plans).map(([,entry])=>info(entry))
      return {guide,items,total:items.length,proposals,sources:session.feeds.list(session.owner,workspace).filter(s=>s.scene)}
    })
    if(r.action==="records")return this.#queue(async()=>{
      await scope()
      const rows=entries(this.practice).filter(([,s])=>!s.chain).sort(([a],[b])=>a.localeCompare(b))
      const offset=r.offset??0
      return {total:rows.length,items:rows.slice(offset,offset+16).map(([id,s])=>({
        record:id.slice(prefix.length),scene:s.scene,steps:publicSteps(s.steps),dismissed:s.dismissed,
        blocked:check(s),stats:describe(s)}))}
    })
    if(r.action==="forget")return this.#queue(async()=>{
      await scope();const id=prefix+r.record,s=this.practice.get(id)
      if(!s||s.chain)throw Error("找不到对应练习记录。请用 records 查看。")
      await this.practice.delete(id);return {forgotten:true}
    })
    if(r.action==="dismiss")return this.#queue(async()=>{
      await scope();const id=prefix+r.proposal,s=this.practice.get(id)
      if(!s||!eligible(s))throw Error("候选不可用。")
      await this.practice.put(id,{...s,dismissed:true});return {dismissed:true}
    })
    if(r.action==="read")return this.#queue(async()=>{
      await scope();const row=this.plans.get(key)
      if(!row)throw Error("找不到组合。")
      const v=row.versions[(r.rev??row.versions.length)-1];if(!v)throw Error("找不到组合版本。")
      return {...info(row),version:{rev:v.rev,scene:v.scene,description:v.description,steps:publicSteps(v.steps),
        blocked:check(v),check:v.check,used:v.used,stats:describe(readStats(v))},
        history:row.versions.map(s=>({rev:s.rev,used:s.used,description:s.description,check:s.check}))}
    })
    if(r.action==="draft")return this.#queue(async()=>{
      await scope();current()
      const from=r.proposal?this.practice.get(prefix+r.proposal):r
      if(r.proposal&&(!from||!eligible(from)))throw Error("候选已失效或未达到练习条件。")
      if(!row&&entries(this.plans).length>=32)throw Error("当前工作区最多可保存 32 条组合。")
      const versions=row?.versions??[];if(versions.length>=32)throw Error("组合修订已达 32 版。")
      const v={steps:pin(from.steps).pins,scene:from.scene,rev:versions.length+1,description:r.description,
        uid:randomUUID(),used:false,check:null}
      return save({id:r.id,active:row?.active??null,versions:[...versions,v]})
    })
    const practice=r.action==="practice"
    if(!practice){current();if(!row)throw Error("找不到组合。")}
    if(r.action==="disable"||r.action==="remove")return this.#queue(async()=>{
      await scope();current()
      if(r.action==="disable")return save({...row,active:null})
      if(row.active!==null)throw Error("请先停用组合。")
      for(const v of row.versions){const id=prefix+digest(v,v.uid);if(this.practice.get(id))await this.practice.delete(id)}
      await this.plans.delete(key);this.#cancel(key);return {removed:r.id}
    })
    const v=practice?{scene:r.scene,steps:pin(r.steps).pins,uid:null}:row.versions[r.rev-1]
    if(!v)throw Error("组合版本不存在。")
    const bundle=pin(v.steps)
    if(r.action==="activate"||r.action==="rollback")return this.#queue(async()=>{
      await scope();current();bundle.check()
      if(r.action==="activate"?(v.used||v.rev!==row.versions.length):!v.used)throw Error("只能采用新草稿，或回退到已经采用过的版本。")
      if(!v.check||v.check.failed!==null||v.check.passed!==v.check.total)throw Error("先通过组合测试。")
      return save({...row,active:v.rev,versions:row.versions.map(s=>s.uid===v.uid?{...s,used:true}:s)})
    })
    return this.library.withPins(bundle,signal,async(stop,pinned,publish)=>{
      const guard=()=>{pinned();if(!practice)current()}
      if(r.action==="test"){
        if(v.used||v.rev!==row.versions.length)throw Error("只能测试最新未启用的版本。")
        const cases=fixtures(v.steps),result={passed:0,total:cases.length,failed:null}
        for(const c of cases){
          const outcome=await runChain({session,plan:v,bundle,spec:c.stream,signal:stop,guard,commit:project=>project()})
          if(outcome.status!==c.status||(c.reason&&outcome.reason!==c.reason)){result.failed=c.name;break}
          result.passed++
        }
        return publish(()=>this.#queue(async()=>{
          await scope();guard()
          return save({...row,versions:row.versions.map(s=>s.uid===v.uid?{...s,check:result}:s)})
        }))
      }
      if(!practice&&(!v.used||row.active!==v.rev||v.check?.failed!==null))throw Error("需要已启用的组合版本。")
      const commit=(project,receipt,counted)=>publish(()=>this.#queue(async()=>{
        await scope();guard()
        const first=project()
        const change=counted?await this.#credit(prefix,v,session.owner.id,first,receipt()):null
        let final
        try{
          if(change)await scope()
          guard();final=project()
        }catch(error){await change?.undo();throw error}
        // The write queue still owns this record: an expired observation
        // must not leave a successful example available to the next caller.
        const expired=change && first.status==="done" && final.status!=="done"
        if(expired)await change.undo()
        return {...final,...(practice?{}:{id:r.id,rev:v.rev}),...(!expired&&change?{practice:change.stats}:{})}
      }))
      return runChain({session,plan:v,bundle,spec:r.stream,signal:stop,guard,practice,commit})
    })
  }
  async #credit(prefix,v,session,run,receipt){
    const key=prefix+digest(v,v.uid),old=this.practice.get(key)
    if(!old){
      let count=0;for(const [id] of this.practice.entries())if(id.startsWith(prefix))count++
      if(count>=128)throw Error("练习记录已满，用 records 查看独立示范，forget 清除不需要的记录，或移除已停用的组合。")
    }
    const s=old?{...old}:{scene:v.scene,steps:v.steps,chain:v.uid,attempts:0,accepted:0,duplicates:0,cursor:0,
      streak:0,independent:false,first:null,times:[],dismissed:false}
    s.attempts++;s.lastAt=Date.now();s.times=[...s.times,run.elapsedMs].slice(-32)
    if(run.status==="done" && receipt!==null){
      if(receipt>s.cursor){
        const who=fingerprint([prefix,session]);s.first??=who;s.independent||=who!==s.first
        s.cursor=receipt;s.accepted++;s.streak++;s.last="matched";s.lastVerifiedAt=s.lastAt
      }else{s.duplicates++;s.last="duplicate"}
    }else{
      s.streak=0;s.independent=false;s.first=null;s.last=run.reason;s.lastFailure=run.reason
    }
    await this.practice.put(key,stats.parse(s))
    const undo=()=>old?this.practice.put(key,old):this.practice.delete(key)
    return {undo,stats:{...describe(s),...(eligible(s)?{proposal:key.slice(prefix.length)}:{})}}
  }
}
