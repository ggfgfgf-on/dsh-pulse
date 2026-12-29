import {createHash,randomUUID} from "node:crypto"
import {z} from "zod"
import {planBytes} from "./program-budget.js"
import {rebind,taskShape} from "./program-experience.js"
import {explainEffects} from "./program-recovery.js"

const key=z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,23}$/)
const signature=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex")
const schema={name:"pulse_program_routes",version:1,layout:"per-record",tables:{routes:{valueSchema:z.strictObject({
  id:key,tag:z.string().uuid(),title:z.string().max(100),source:z.string().max(100000),count:z.number().int().min(1)})}}}
function recipe(parts){
  const roles=new Map()
  return parts.map(({view,program,carry})=>{
    if(!roles.has(view))roles.set(view,"R"+(roles.size+1))
    return {role:roles.get(view),program,carry:carry??[]}
  })
}
function structure(parts){return signature(parts.map(s=>[s.role,s.carry,taskShape(s.program)]))}
function describe(parts){return parts.map(({role,program:p,carry},i)=>({stage:i+1,role,carry,
  zones:Object.keys(p.zones),parameters:Object.keys(p.init??{}),signals:Object.entries(p.watch).map(([key,v])=>[key,v[0]]),
  actions:explainEffects(p),compare:p.compare??null,requiresNewFrame:true,entry:p.entry??null,finish:p.finish??null}))}
function eligible(r){return r?.phase==="finished"&&r.multi&&!r.discard&&!r.continuation&&r.report?.reason==="complete"&&r.report.outcome?.visual===true&&
  !r.report.pending&&r.report.sent===r.report.seen&&(!r.report.sent||r.review==="confirmed")&&r.report.history?.length===r.parts.length-1&&
  r.report.history.every((v,i)=>v.reason==="complete"&&v.stage===i+1&&v.sent===v.seen&&v.outcome?.visual)&&r.audit?.consistent!==false&&!r.auditConflict}
export class Routines {
  #memory=new WeakMap();#open;#scope;#queue=Promise.resolve();#closed=false
  constructor(scope){this.#scope=scope}
  forget(agent){this.#memory.delete(agent)}
  observe(agent,r){
    if(!eligible(r)||r.routeLearned)return
    const parts=recipe(r.parts),hash=structure(parts),fields=new Map()
    for(const [i,s] of parts.entries())for(const p of ["watch","zones","init"])for(const [k,v] of Object.entries(s.program[p]??{}))fields.set((i+1)+"."+p+"."+k,signature(v))
    const map=this.#memory.get(agent)??new Map(),key=signature([r.workspace,hash]),prior=map.get(key)
    const vary=new Set(prior?.vary??[]);if(prior)for(const [k,v] of fields)if(prior.fields.get(k)!==v)vary.add(k)
    const spans=[...r.report.history,r.report].map((v,i)=>({stage:i+1,
      ms:i===r.report.history.length?Math.max(0,v.elapsedMs-r.report.history.reduce((sum,x)=>sum+x.elapsedMs,0)):v.elapsedMs,
      feedbackMs:v.metrics?.feedbackMs?.p95??null,relocks:v.metrics?.recovery?.repositioned??0,
      compared:v.metrics?.link?.verified===true}))
    const samples=[...(prior?.samples??[]),spans].slice(-8)
    const stages=spans.map((s,i)=>{
      const times=samples.map(v=>v[i].ms).toSorted((a,b)=>a-b)
      return {...s,typicalMs:times[Math.floor(times.length/2)],examples:times.length,
        nearDeadline:times.at(-1)>=(parts[i].program.ms??10000)*.8,
        recommendedReserveMs:times.length<2?null:Math.ceil(times.at(-1)*1.2),
        recurringRechecks:samples.filter(v=>v[i].relocks>0).length}
    })
    const row={samples,vary:[...vary],fields,runs:1+(prior?.runs??0),durations:[...(prior?.durations??[]),r.report.elapsedMs].slice(-12)}
    map.delete(key);map.set(key,row);if(map.size>12)map.delete(map.keys().next().value)
    this.#memory.set(agent,map);r.routeLearned={stageHistory:stages,runs:row.runs,vary:row.vary,medianMs:row.durations.toSorted((a,b)=>a-b)[Math.floor(row.durations.length/2)]}
  }
  learn(agent,r){
    if(!eligible(r))return {eligible:false,authorized:false,reason:"所有段都需完成并满足 finish，有输入时须在原窗口核对。未决、续段或复核冲突不入库。"}
    this.observe(agent,r)
    return {eligible:true,kind:"routine",saved:false,authorized:false,...r.routeLearned,stages:describe(recipe(r.parts)),next:"saveRoute"}
  }
  async request(a,ctx,signal,getRun,validate){
    const run=async()=>{
      const verify=async()=>{await ctx.verify();signal.throwIfAborted();if(this.#closed)throw Error("程序库已关闭。")}
      await verify();this.#open??=this.#scope.storageDomain.open(schema).catch(e=>{this.#open=null;throw e})
      const table=(await this.#open).table("routes"),prefix=signature(ctx.workspace)+"_";await verify()
      const items=()=>Array.from(table.entries()).filter(([k])=>k.startsWith(prefix)).map(([,v])=>v)
      const brief=({id,tag,title,count})=>({id,tag,title,count,hasPrevious:!!table.get("last_"+prefix+id)})
      if(a.action==="routes"){
        const words=(a.query??"").normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean)
        const list=items().map(row=>{
          const parts=JSON.parse(row.source),signals=[...new Set(parts.flatMap(s=>Object.values(s.program.watch).map(v=>v[0])))]
          const hay=[row.title,row.id,...signals,...parts.flatMap(s=>Object.keys(s.program.zones))].join(" ").normalize("NFKC").toLowerCase()
          return {...brief(row),roles:new Set(parts.map(s=>s.role)).size,signals,matched:words.filter(w=>hay.includes(w)).length}
        }).filter(t=>!words.length||t.matched).sort((a,b)=>b.matched-a.matched)
        return {routes:list,authorized:false,next:"readRoute"}
      }
      const k=prefix+a.id,prior="last_"+k,old=table.get(k)
      if(a.action!=="readRoute"&&(old?.tag??"new")!==a.base)throw Error("路线版本变化，请先查 routes。")
      if(a.action==="saveRoute"){
        const r=getRun();if(!eligible(r)||r.attempt!==a.attempt||r.workspace!==ctx.workspace)throw Error("只保存经过核对的完整原路线。")
        if(!old&&items().length>=16)throw Error("工作区已有 16 条路线，请先清理不用的路线。")
        const parts=recipe(r.parts),source=JSON.stringify(parts);if(Buffer.byteLength(source)>planBytes)throw Error("请拆分路线。")
        const row={id:a.id,tag:randomUUID(),title:r.title,source,count:parts.length}
        if(old)await table.put(prior,old);await verify()
        if(getRun()!==r||!eligible(r))throw Error("原任务已变化。")
        await table.put(k,row);return {...brief(row),saved:true,authorized:false}
      }
      if(!old)throw Error("没有该路线。")
      if(a.action==="removeRoute"){await table.delete(k);if(table.get(prior))await table.delete(prior);return {removed:a.id}}
      const row=a.previous||a.action==="rollbackRoute"?table.get(prior):old
      if(!row||row.id!==a.id)throw Error("没有该版本。")
      const parts=JSON.parse(row.source);if(parts.length!==row.count||!validate(parts).ok)throw Error("已存路线需要重新校验。")
      if(a.action==="readRoute")return {...brief(row),parts,stages:describe(parts),authorized:false}
      if(a.action==="rollbackRoute"){
        const restored={...row,tag:randomUUID()};await table.put(k,restored);await table.delete(prior);return {...brief(restored),restored:true}
      }
      if(a.bindings.length!==parts.length)throw Error("按段重新绑定全部区域和画面。")
      const assigned=new Map(),taken=new Set()
      const stages=parts.map((s,i)=>{
        const b=a.bindings[i],prev=assigned.get(s.role)
        if(prev?(prev.view!==b.view||prev.frame!==b.frame):taken.has(b.view))throw Error("同一角色需绑定同一新图，不同角色需绑定不同窗口。")
        assigned.set(s.role,b);taken.add(b.view)
        return {view:b.view,frame:b.frame,program:rebind(s.program,b),carry:s.carry}
      })
      return {stages,tag:old.tag,authorized:false}
    }
    const job=this.#queue.then(run);this.#queue=job.catch(()=>{});return job
  }
  async close(){this.#closed=true;await this.#queue;if(this.#open)await (await this.#open).close()}
}
