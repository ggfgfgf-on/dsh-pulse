import {createHash,randomUUID} from "node:crypto"
import {z} from "zod"
import {describeRule,frameBatch,replayRule,ruleSpec} from "./reaction.js"
import {Patterns,savedPattern,savedView,sampleTables,patternKeys} from "./patterns.js"
import {sceneRequest} from "./visual-scene.js"
import {eventPreview,previewEvents} from "./event-preview.js"
import {receiptPreview,inspectReceipt} from "./receipt-preview.js"
import {takeoverPreview,inspectTakeover} from "./takeover-preview.js"
import {networkPreview,inspectNetwork} from "./network-preview.js"
import {outcomePreview,inspectOutcome} from "./outcome-preview.js"
import {policyChoice,policyText,preference} from "./policy-choice.js"
import {ruleTool} from "./panel-tools.js"
import {contextAdvice} from "./context-policy.js"

const id=z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),rev=z.number().int().min(1).max(32),tag=z.string().uuid()
const sample=z.strictObject({frames:frameBatch,expected:z.array(z.number().int().min(1).max(128)).max(64)})
const tests=z.array(sample).min(2).max(8).refine(a=>a.some(t=>t.expected.length)&&a.some(t=>!t.expected.length))
const version=z.strictObject({uid:tag,rev,rule:ruleSpec,passed:z.boolean(),used:z.boolean()})
const record=z.strictObject({id,tag,active:rev.nullable(),versions:z.array(version).min(1).max(32)})
const domainSpec={name:"pulse_reaction_rules",version:1,layout:"per-record",tables:{rules:{valueSchema:record}}}
// Keep enhanced records out of the strict v30 store, even when a later revision is single-target.
const extendedDomain={...domainSpec,name:"pulse_compound_rules"}
const patternDomain={...domainSpec,name:"pulse_visual_examples",tables:{...domainSpec.tables,patterns:{valueSchema:savedPattern}}}
const detailDomain={...patternDomain,name:"pulse_example_review"}
const viewDomain={...domainSpec,name:"pulse_appearance_views",tables:{views:{valueSchema:savedView}}}
const budgetDomain={...domainSpec,name:"pulse_adaptive_review"}
const contextDomain={...domainSpec,name:"pulse_context_rules"}
const stageDomain={...domainSpec,name:"pulse_stage_memory"}
const associationDomain={...domainSpec,name:"pulse_association_rules"}
export function splitRules(legacy,extended,examples,detail,budget,context,stages,association){
  function pick(key){
    if([legacy,extended,examples,detail,budget,context,stages,association].filter(t=>t?.get(key)).length>1)throw Error("规则名跨版本重复，请先处理同名定义。")
    return association?.get(key)?association:stages?.get(key)?stages:context?.get(key)?context:budget?.get(key)?budget:detail?.get(key)?detail:examples?.get(key)?examples:extended.get(key)?extended:legacy
  }
  return {
    get:key=>pick(key).get(key),delete:key=>pick(key).delete(key),
    *entries(){yield* legacy.entries();yield* extended.entries();if(examples)yield* examples.entries();if(detail)yield* detail.entries();if(budget)yield* budget.entries();if(context)yield* context.entries();if(stages)yield* stages.entries();if(association)yield* association.entries()},
    validate:destination,
    put:(key,row)=>destination(key,row).put(key,row)
  }
  function destination(key,row){
    const table=pick(key),compound=row.versions.some(v=>v.rule.pair||v.rule.anchor)
    if(table===association||row.versions.some(v=>v.rule.association)){
      if(!association||table!==association&&table.get(key))throw Error("请另取新名称保存对象关联规则。")
      return association
    }
    if(table===stages||row.versions.some(v=>v.rule.pattern?.stages)){
      if(!stages||table!==stages&&table.get(key))throw Error("阶段规则须另用新规则名，旧规则不自动升级。")
      return stages
    }
    if(table===context||row.versions.some(v=>v.rule.contextProfile)){
      if(!context||table!==context&&table.get(key))throw Error("启用情境判断请另取新规则名，旧版本保留。")
      return context
    }
    if(table===budget||row.versions.some(v=>v.rule.pattern?.adaptive)){
      if(!budget||table!==budget&&table.get(key))throw Error("请用新规则名启用自适应复查，原规则可继续使用。")
      return budget
    }
    if(table===detail||row.versions.some(v=>v.rule.pattern?.review||v.rule.pattern?.evidence)){
      if(!detail||table!==detail&&table.get(key))throw Error("请用新规则名启用细节或跨帧复查，原规则可继续使用。")
      return detail
    }
    if(table===examples||row.versions.some(v=>v.rule.pattern)){
      if(!examples||table!==examples&&table.get(key))throw Error("请用新规则名保存示范规则。")
      return examples
    }
    if(compound&&legacy.get(key))throw Error("旧版单目标规则保留原名。添加参照或组合时请另取名称。")
    return compound?extended:table
  }
}
async function openBook(storage){
  const domain=await storage.open(domainSpec)
  try{
    const extra=await storage.open(extendedDomain)
    try{
      const samples=await storage.open(patternDomain)
      try{
        const detail=await storage.open(detailDomain)
        try{
          const budget=await storage.open(budgetDomain)
          try{
            const context=await storage.open(contextDomain)
            try{
              const stages=await storage.open(stageDomain)
              try{
                const association=await storage.open(associationDomain)
                try{
                  const rules=splitRules(domain.table("rules"),extra.table("rules"),samples.table("rules"),detail.table("rules"),budget.table("rules"),context.table("rules"),stages.table("rules"),association.table("rules"))
                  const views=await storage.open(viewDomain)
                  try{
                    const items=sampleTables(samples.table("patterns"),detail.table("patterns"),views.table("views"))
                    return {domain,extra,samples,detail,budget,context,stages,association,views,book:new RuleBook(rules,new Patterns(items))}
                  }catch(e){await views.close();throw e}
                }catch(e){await association.close();throw e}
              }catch(e){await stages.close();throw e}
            }catch(e){await context.close();throw e}
          }catch(e){await budget.close();throw e}
        }catch(e){await detail.close();throw e}
      }catch(e){await samples.close();throw e}
    }
    catch(e){await extra.close();throw e}
  }catch(e){await domain.close();throw e}
}
const change={id,base:tag}
const schema=z.discriminatedUnion("action",[
  eventPreview,
  receiptPreview,
  takeoverPreview,
  networkPreview,
  outcomePreview,
  z.strictObject({action:z.literal("list")}),z.strictObject({action:z.literal("read"),id,rev:rev.optional()}),
  z.strictObject({action:z.literal("probe"),rule:ruleSpec,frames:frameBatch}),
  z.strictObject({action:z.literal("draft"),id,base:z.union([tag,z.literal("new")]),rule:ruleSpec}),
  z.strictObject({action:z.literal("test"),...change,rev,tests}),
  ...["activate","rollback"].map(k=>z.strictObject({action:z.literal(k),...change,rev})),
  ...["disable","remove"].map(k=>z.strictObject({action:z.literal(k),...change}))
])
const guide=[
  "Read-only recommend: pass profile speed (misses cost more), balanced or quiet (unwanted alerts cost more). Default is Pulse 34 history. Add context:true to check guarded Pulse 34/35 advice. Neither activates a rule. Compare errors and latency; do not assume transfer to a new application.",
  "Local history notices only. No capture, app calls, code or grants in a rule. Use synthetic frames only.",
  "views contains opaque references to user-saved appearance views. User: /pulse learn badge view after a selection; /pulse follow views name@version[,other@version] [seconds=4–12] after preview. Views are not trigger samples. No identity or action authority.",
  "For simultaneous appearance candidates the user can type /pulse follow scene A=key,alternate B=key [records=NAME] [pace=even] [seconds=4..300]. records requires an explicitly registered same-window adapter; never restore a replaced instance. Use 2 to 8 named groups of 1 to 3 view keys, 12 total. pulse_follow returns only current relations and separate history. Never infer identity or a business event.",
  "eventProbe: names:[星,叶], condition:星与叶持续靠近后，星进入区域(460,250,630,750)并停留300毫秒. Optional synthetic frames:[{ms,points:[[x,y],[x,y]],gap?}] in client thousandths, null for loss, partial for local evidence, conflict for ambiguity. Optional stress:dropOne tests 2–48 synthetic frames for missing evidence. Returns one-based indices where dropping a frame changes the count (fewer/more) or time (moved). No observation starts. User appends when=condition after seconds=N in follow scene. pulse_follow.scene.time has live pairs and bounded history, never a grant.",
  "receiptProbe: sample:{binding:{operation,instance,epoch,step,attempt,token},expected,events:[{ms,kind,binding?,value?}]}. Only synthetic labels (letters, digits, _, -). Use arrival order. queued, accepted and denied require binding; committed, receipt, observed require binding and value. stop, changed, timeout and exit have neither. Read-only consistency diagnostic, never authorization or re-dispatch.",
  "takeoverProbe: read-only synthetic restart reconciliation. sample:{workspace,job,instance,revision,owner,fence,signal:run|stop|change,initial,plan:[{key,after}],intents:[{key,attempt,verified}],remote:null|{workspace,instance,revision,owner,fence,values,entries:[{key,job,instance,revision,step,attempt,state:accepted|applied|skipped|denied|no_proof,before,after}]}}. Labels: ASCII aliases; states: 1–8 integer values; steps 1–8, attempts 1–2. after is the requested target even for denied; values is the actual observation. Prefix and next are diagnostics, never permission to retry.",
  "networkProbe: synthetic reconnect diagnostic. sample:{local:takeoverProbe fields except remote,request,minVersion,reply:null|{request,version,serverTime,detailsUntil,dedupUntil,remote}}. All times are integer ticks on one service clock. Earliest expiry is exclusive; both deadlines null only if no finalized records. Pass null reply on failed reads. Never authorizes writes.",
  "outcomeProbe for apps without receipts: sample:{context:{workspace,session,subject,frame,revision},kind:set|increment,before,wanted,application,file,binding:same|changed|duplicate|unknown,others:same|changed|unknown,dispatch:none|returned|uncertain,signal:run|stop|change,decision?:{...context,choice:adopt|stop,observed}}. Use synthetic ASCII aliases; revision is a positive integer, missing application/file is null. This only rehearses a decision; no proof of authorship, permission or retry.",
  "draft: id (lowercase, digits, _ or -, starts with a letter), base=new or current tag, rule:{target:红色圆形,source?:direct|rapid,area?:[left,top,right,bottom],when?:appear|clear,confirmFrames?:1..4,cooldownMs?:0..5000,maxAgeMs?:5..120}.",
  "Area is in client thousandths. Omit for full client. 画面变化 requires area and changePct:1..80 (percent of pixels changed vs first frame). rapid requests a 4 ms minimum interval on supported Windows. No automatic fallback.",
  "For an explicitly saved example use a new id, target:示范图案, pattern:{sample:key,radius:0..8,refs:[0..2 other keys]}. Choose keys from patterns. Radius in processed pixels near the selected box. No area, anchor, changePct or pair. Replay quality is required only with refs. User selects on preview then /pulse learn badge; /pulse patterns shows how to forget.",
  "With a fresh rule id, pattern.evidence:color|edge|both needs a target in detailedPatterns (user: /pulse learn badge detail); reference samples remain silhouettes. Optional pattern.review:{withinMs:8..120,recover?:boolean} for appear with confirmFrames=1: two clear source frames at least 4 ms apart. Recovery permits one ambiguous onset within withinMs of a clear absence, then two clear matches at least 4 ms apart within withinMs of that onset. A mismatch (ambiguous + rejectedBy:color|edge|both), lost reference, gap or stale frame cancels pending evidence.",
  "For an ordered loading sequence, use a fresh id and pattern.stages:{samples:[1..3 ordered keys],alternatives?:[up to 2 other terminal keys],firstFrames?:1|2 (default 1; 2 needs two opening samples >=4 ms apart),withinMs:40..240,hideMs?:0..48 < withinMs}. Main sample is a terminal. All must be distinct detail examples from the same box. Use rapid, appear, both, two nonoverlapping refs, cooldownMs=0, confirmFrames=1, no review/adaptive/contextProfile. Requires a prior absence and two matches of the same terminal >=4 ms apart. Only one blank interval may resume at the same preface. No identity proof.",
  "Stage tests: quality and stage required per frame, never grade/nativeMs. 0=absent or ambiguous mismatch, 1..N=ambiguous prefaces in order, N+1=present main, N+2 onward=present alternatives. Test at least one successful sequence and one silent case.",
  "Optional top-level association:motion|record on fresh rapid stages rules. Motion compares nearby hits only. Record also requires the user to append api NAME to the exact command, before seconds=N. Only a registered, window-bound reader can corroborate an instance. A missing or conflicting observation cancels the candidate. Use /pulse listen sources to check compatible readers. No reader name, identities or grants in the rule.",
  "Synthetic association frames: travel=none for no match, jump for rejected displacement, start|hold|move on matched stages. For record use evidence=idle|bound|same|changed|unknown|ambiguous. A test verdict never authorizes or supplies a live source.",
  "Optional pattern.adaptive:{budgetMs:8..40,withinMs:16..120,maxUncertain:0..4} uses a fresh id, both details, exactly 2 refs, appear only, confirmFrames=1, no review. Budget <= withinMs is a soft single-frame preference; never skips recovery checks. In synthetic frames include grade:strong|normal for present, partial for a consistent uncertain silhouette, other otherwise; nativeMs optional, defaults to ageMs. Only strong fresh onsets with stable history, ageMs and nativeMs below budget and predicted cost over budget may skip waiting. maxUncertain=0 disables recovery. Recovery needs two clear frames >=4 ms apart by the first candidate deadline.",
  "Optional top-level contextProfile: speed|balanced|quiet with fresh id, rapid, cooldownMs=0, maxAgeMs=120 and exact adaptive baseline from recommend (context:true). First 13 frames must all be clean absences with nativeMs, else keep baseline. Trigger logic never uses a manual timing summary. See rule.context for outcome.",
  "Use a fresh id for the first compound version of a legacy rule. Optional anchor:[l,t,r,b] is inside the selected area, in thousandths. Pick a stable high-contrast texture, never a moving region. Poor frames clear pending conditions. Supply quality:ok|flat|changed on every replay frame only when anchored.",
  "Optional pair:{mode:both,target:绿色圆形} or {mode:then,target:绿色圆形,withinMs:10..5000} requires a second distinct hue and other:state on every frame. both clear means joint condition no longer holds. then is appear-only: both absent, A alone, then B by source-frame deadline; consecutive B confirmations must finish in time.",
  "probe: rule + frames:[{ms,state,ageMs?,gap?}]. Increasing ms; state=absent|present|ambiguous|boundary. The first definite opposite state arms a fresh transition. Uncertain/stale resets; held and cooling signals never repeat.",
  "test: id,base,rev,tests:[{frames,expected:[one-based trigger ordinals]}]. Include a firing and a silent case. Test frames are not stored. A pass tests transition logic, not pixel quality.",
  "activate checked head with id,base,rev. rollback only to an adopted rev. disable before remove. read id [rev] for details; copy the exact returned user command after a preview. Each change cancels live watches."
].join("\n")
function describe(row){
  const v=row.active&&row.versions[row.active-1]
  return {id:row.id,tag:row.tag,head:row.versions.length,active:row.active,checked:row.versions.at(-1).passed,
    ...(v?.rule.association==="record"?{requiresReader:true}:{}),command:v?`/pulse react ${row.id}@${v.rev}.${v.uid.slice(0,8)}`:null,
    summary:v?`${describeRule(v.rule)} · ${v.rule.source}`:null}
}
const prefix=root=>createHash("sha256").update(root).digest("hex")+"_"
export class RuleBook {
  #queue=Promise.resolve();#open=new Map();#closed=false
  constructor(table,patterns){this.table=table;this.patterns=patterns}
  #families=new Map()
  #remember(pre,keys){
    // A family is an explicit set of alternate poses. Never infer membership
    // from names, proximity, a model response or two independent observations.
    const id=keys.toSorted().join(","),previous=this.#families.get(pre)??[]
    this.#families.delete(pre)
    this.#families.set(pre,[id,...previous.filter(r=>r!==id)].slice(0,4))
    if(this.#families.size>32)this.#families.delete(this.#families.keys().next().value)
  }
  #auto(root,raw){
    if(!root||this.#closed||!this.patterns)throw Error("当前工作区示范库不可用。")
    const supplied=/^follow auto views=([^ ]+)(?: |$)/.exec(raw)?.[1]
    const ids=supplied?[supplied]:this.#families.get(prefix(root))??[]
    const pins=[]
    try{
      for(const id of ids)pins.push(this.#views(root,"follow views "+id))
      const signal=AbortSignal.any(pins.map(p=>p.signal))
      return {root,signal,groups:pins.map(p=>p.views),fromHistory:!supplied,
        matched:(index,visible)=>pins[index-1]?.matched(visible),release:()=>{for(const p of pins)p.release()}}
    }catch(error){for(const p of pins)p.release();throw error}
  }
  patternCommand(root,raw,read,check){
    const p=this.#queue.then(async()=>{
      if(!root||this.#closed||!this.patterns)throw Error("当前工作区示范库不可用。")
      await check();const pre=prefix(root)
      if(raw.startsWith("learn "))return this.patterns.learn(pre,raw.slice(6),read,check)
      if(!raw.startsWith("forget "))throw Error("请检查示范命令。")
      const key=raw.slice(7);this.patterns.resolve(pre,key)
      this.#cancel(pre+"view:"+key)
      const families=this.#families.get(pre)
      if(families)this.#families.set(pre,families.filter(s=>!s.split(",").includes(key)))
      for(const [k,row] of this.table.entries()){
        if(!k.startsWith(pre))continue
        const spec=row.versions.find(v=>v.rev===row.active)?.rule.pattern
        if(spec&&patternKeys(spec).includes(key))this.#cancel(k)
      }
      await this.patterns.forget(pre,key);return key
    })
    this.#queue=p.catch(()=>{});return p
  }
  #cancel(key){
    const active=this.#open.get(key);if(!active)return
    this.#open.delete(key);for(const stop of active)stop.abort()
  }
  close(){this.#closed=true;this.#families.clear();for(const k of this.#open.keys())this.#cancel(k);return this.#queue}
  call(root,input,check=()=>{}){
    const p=this.#queue.then(async()=>{
      if(this.#closed||!root)throw Error("工作区规则不可用。")
      await check()
      const parsed=schema.safeParse(input)
      if(!parsed.success)throw Error("规则或示例不符合约定。只查建议用 recommend 和 profile，编排规则用 list 查看参数。")
      const q=parsed.data,pre=prefix(root),key=pre+q.id,table=this.table
      const visible=v=>{
        const item=describe(v),active=v.active&&v.versions[v.active-1]
        if(active?.rule.pattern)item.samples=patternKeys(active.rule.pattern)
        if(active?.rule.pattern){
          try{this.patterns.bind(pre,active.rule)}catch{item.command=null;item.missingSample=true}
        }
        return item
      }
      const list=()=>[...table.entries()].filter(([k])=>k.startsWith(pre)).map(([,v])=>visible(v))
      if(q.action==="list")return {guide,views:this.patterns?.views(pre)??[],detailedPatterns:this.patterns?.detailed(pre)??[],patterns:this.patterns?.list(pre)??[],items:list().sort((a,b)=>a.id.localeCompare(b.id))}
      if(q.action==="eventProbe")return previewEvents(q)
      if(q.action==="receiptProbe")return inspectReceipt(q)
      if(q.action==="takeoverProbe")return inspectTakeover(q)
      if(q.action==="networkProbe")return inspectNetwork(q)
      if(q.action==="outcomeProbe")return inspectOutcome(q)
      if(q.action==="probe")return replayRule(q.rule,q.frames)
      const row=table.get(key),v=row?.versions[(q.rev??row?.versions.length)-1]
      if(q.action==="read"){
        if(!v)throw Error("没有该规则版本。")
        return {...visible(row),version:v,history:row.versions.map(({rev,passed,used})=>({rev,passed,used}))}
      }
      if((row?.tag??"new")!==q.base)throw Error("定义已变化，请读取新 tag 后重试。")
      const save=async data=>{
        const updated=record.parse({...data,tag:randomUUID()})
        table.validate?.(key,updated)
        this.#cancel(key)
        await table.put(key,updated);return visible(updated)
      }
      if(q.action==="draft"){
        this.patterns?.bind(pre,q.rule)
        const versions=row?.versions??[]
        if(versions.length>=32||(!row&&list().length>=64))throw Error("已达规则或版本上限。")
        const next={rev:versions.length+1,uid:randomUUID(),rule:q.rule,passed:false,used:false}
        return save({id:q.id,active:row?.active??null,versions:[...versions,next]})
      }
      if(!row)throw Error("没有该规则。")
      if(q.action==="disable")return save({...row,active:null})
      if(q.action==="remove"){
        if(row.active)throw Error("请先停用该规则。")
        this.#cancel(key);await table.delete(key);return {removed:q.id}
      }
      if(!v)throw Error("没有该版本。")
      if(q.action==="test"){
        if(v.used||v.rev!==row.versions.length)throw Error("请测试新的草稿。")
        const actual=q.tests.map(t=>replayRule(v.rule,t.frames).ordinals)
        const passed=q.tests.every((t,i)=>JSON.stringify(t.expected)===JSON.stringify(actual[i]))
        const saved=await save({...row,versions:row.versions.map(r=>r===v?{...r,passed}:r)})
        return {...saved,passed,actual}
      }
      if(!v.passed||(q.action==="rollback"?!v.used:v.used||v.rev!==row.versions.length))throw Error("只能启用测试通过的新草稿，或回退到曾启用的版本。")
      this.patterns?.bind(pre,v.rule)
      return save({...row,active:v.rev,versions:row.versions.map(r=>r===v?{...r,used:true}:r)})
    })
    this.#queue=p.catch(()=>{});return p
  }
  pin(root,raw){
    const pending=this.#queue.then(()=>this.#pin(root,raw))
    this.#queue=pending.then(()=>{},()=>{})
    return pending
  }
  #views(root,raw,scene=null){
    const m=/^follow views ([a-z0-9_@,-]+)(?: seconds=([4-9]|1[0-2]))?$/.exec(raw)
    const keys=scene?.keys??m?.[1].split(",")??[]
    if(!root||this.#closed||!this.patterns||(!scene&&(!m||keys.length>3))||new Set(keys).size!==keys.length||
      !keys.every(k=>/^[a-z][a-z0-9_-]{0,23}@[0-9a-f]{16}$/.test(k)))
      throw Error("用法：/pulse follow views 完整编号[,备选编号] [seconds=4–12]。/pulse patterns 查看；每次 1–3 个不同的视图。")
    const pre=prefix(root),views=keys.map(k=>this.patterns.resolve(pre,k))
    if(views.some(v=>!v.shade))throw Error("请重新拖框并用 /pulse learn 名称 view 保存外观视图。")
    if(!scene&&new Set(views.map(p=>p.shade+":"+p.chroma.join())).size!==views.length)throw Error("两张示范完全相同，请只选一张。")
    if(scene){
      let pos=0;for(const group of scene.objects){
        const selected=views.slice(pos,pos+group.views.length);pos+=selected.length
        if(new Set(selected.map(p=>p.shade+":"+p.chroma.join())).size!==selected.length)throw Error("同一对象内的视图完全相同，请只选一张。")
      }
    }
    const controller=new AbortController(),entries=keys.map(k=>{
      const id=pre+"view:"+k,set=this.#open.get(id)??new Set()
      set.add(controller);this.#open.set(id,set);return [id,set]
    })
    let accepted=0,released=false
    const matched=(visible=true)=>{
      if(!visible){accepted=0;return}
      if(!released&&!scene&&!this.#closed&&!controller.signal.aborted&&++accepted===3)this.#remember(pre,keys)
    }
    return {views:structuredClone(views),matched,root,...(scene?{objects:scene.objects,condition:scene.condition,even:!!scene.even,...(scene.readerName?{readerName:scene.readerName}:{})}:{}),seconds:scene?.seconds??Number(m?.[2]??6),signal:controller.signal,release:()=>{
      released=true
      for(const [id,set] of entries){set.delete(controller);if(!set.size&&this.#open.get(id)===set)this.#open.delete(id)}
    }}
  }
  #pin(root,raw){
    if(raw==="follow auto"||raw.startsWith("follow auto "))return this.#auto(root,raw)
    const scene=sceneRequest(raw);if(scene)return this.#views(root,raw,scene)
    if(raw==="follow views"||raw.startsWith("follow views "))return this.#views(root,raw)
    const match=/^react ([a-z][a-z0-9_-]{0,31})@([1-9][0-9]?)\.([a-f0-9]{8})(?: api ([a-z][a-z0-9-]{0,31}))?(?: seconds=([4-9]|[1-5][0-9]|60))?$/.exec(raw)
    if(!match||!root||this.#closed)throw Error("请用 /pulse rules 查看可用版本，复制完整命令；可加 seconds=4–60。")
    const key=prefix(root)+match[1],row=this.table.get(key),v=row?.versions[Number(match[2])-1]
    if(!v?.used||!v.passed||row.active!==v.rev||!v.uid.startsWith(match[3]))throw Error("规则已变更或停用，请重新查看 /pulse rules。")
    if((v.rule.association==="record")!==!!match[4])throw Error(v.rule.association==="record"?"本版本要求独立实例记录。请在版本后加 api 来源名，可用 /pulse listen sources 查看。":"只有记录关联规则可用 api 来源名。")
    const exemplar=this.patterns?.bind(prefix(root),v.rule)
    const controller=new AbortController(),active=this.#open.get(key)??new Set()
    active.add(controller);this.#open.set(key,active)
    return {id:row.id,rev:v.rev,root,exemplar,readerName:match[4],seconds:Number(match[5]??8),rule:structuredClone(v.rule),signal:controller.signal,
      release:()=>{active.delete(controller);if(!active.size&&this.#open.get(key)===active)this.#open.delete(key)}}
  }
}

export function mountRules(ctx){
  let command
  ctx.inject(["tools","storageDomain","workspaceFiles"],scope=>{
    const life=new AbortController();let opening
    async function invoke(input,agent,signal,user=false,follow){
      const selected=follow?.selection
      if(!user&&input?.action==="recommend"){
        const query=z.strictObject({action:z.literal("recommend"),profile:preference,context:z.boolean().optional()}).safeParse(input)
        if(!agent?.id||!query.success)throw Error("请指定 profile: speed、balanced 或 quiet；可另加 context:true 查询情境。")
        life.signal.throwIfAborted();signal?.throwIfAborted();return query.data.context?contextAdvice(query.data.profile):policyChoice(query.data.profile)
      }
      if(!agent?.id)throw Error("需要当前会话。")
      if(!user&&input?.action==="outcomeProbe"){
        life.signal.throwIfAborted();signal?.throwIfAborted();return inspectOutcome(input)
      }
      if(!user&&input?.action==="networkProbe"){
        life.signal.throwIfAborted();signal?.throwIfAborted();return inspectNetwork(input)
      }
      if(!user&&input?.action==="takeoverProbe"){
        life.signal.throwIfAborted();signal?.throwIfAborted();return inspectTakeover(input)
      }
      const stop=AbortSignal.any([life.signal,signal].filter(Boolean))
      const address=async()=>{
        stop.throwIfAborted();const r=await scope.workspaceFiles.scopeOf(agent.id,stop);stop.throwIfAborted()
        if(!r?.workspaceRoot||r.sessionId!==agent.id)throw Error("无有效工作区。")
        return r.workspaceRoot
      }
      const root=await address()
      opening??=openBook(scope.storageDomain).catch(e=>{opening=undefined;throw e})
      const {book}=await opening
      const check=async()=>{if(await address()!==root)throw Error("工作区已改变。")}
      if(user&&typeof input==="string"&&/^(learn|forget) /.test(input)){
        const detail=input.startsWith("learn ")&&input.endsWith(" detail"),view=input.startsWith("learn ")&&input.endsWith(" view")
        return book.patternCommand(root,detail?input.slice(0,-7):view?input.slice(0,-5):input,()=>follow.learnSelection(root,stop,selected,detail,view,input),check)
      }
      if(user){await check();return book.pin(root,input)}
      const answer=await book.call(root,input,check);await check();return answer
    }
    command=invoke
    scope.effect(()=>async()=>{
      life.abort();if(command===invoke)command=undefined
      if(opening){const {domain,extra,samples,detail,budget,context,stages,association,views,book}=await opening;await book.close()
        try{await views.close()}finally{
          try{await association.close()}finally{
            try{await stages.close()}finally{
              try{await context.close()}finally{
                try{await budget.close()}finally{
                  try{await detail.close()}finally{try{await samples.close()}finally{try{await extra.close()}finally{await domain.close()}}}
                }
              }
            }
          }
        }
      }
    })
    scope.effect(()=>scope.tools.register(ruleTool(invoke)))
  })
  return async(raw,agent,signal,follow)=>{
    if(raw==="recommend")return ["speed","balanced","quiet"].map(p=>policyText(p).split("\n")[0]+` /pulse recommend ${p}`).join("\n")+"\n仅提供历史建议，不改规则。加 context 查看情境门槛，如 /pulse recommend speed context。"
    if(raw.startsWith("recommend ")&&raw.endsWith(" context")){
      const key=preference.safeParse(raw.slice(10,-8));if(!key.success)throw Error("用法：/pulse recommend speed context（也可用 balanced、quiet）。")
      const v=contextAdvice(key.data),changed=Object.values(v.cells??{}).filter(r=>r.reason==="selected").length
      return [`${policyChoice(key.data).label} · 初始预算 ${v.adaptive.budgetMs} ms。`,v.cells?`第 34、35 版共 42 窗、18 个独立种子。四种环境中，${changed} 种支持改变预算。`:"情境资料不可用。",
        v.note,"只查建议不改变当前观察。/pulse stats 查实际状态。/pulse patterns 核对示范。"].join("\n")
    }
    if(raw.startsWith("recommend ")){
      const p=preference.safeParse(raw.slice(10));if(!p.success)throw Error("用法：/pulse recommend speed、balanced 或 quiet。")
      return policyText(p.data)
    }
    if(!command)throw Error("此宿主未启用工作区规则。")
    if(raw.startsWith("learn ")){
      const id=await command(raw,agent,signal,true,follow)
      if(raw.endsWith(" view"))return `已保存外观视图 ${id}（本地量化纹理和分区色差）。重新预览后输入 /pulse follow views ${id}。多对象用 /pulse follow scene，/pulse patterns 可查分组示例和删除命令。`
      return `已保存本地示范 ${id}。保存了明暗轮廓和相对位置${raw.endsWith(" detail")?"，另含色差与边缘计数":""}。/pulse patterns 查看和删除。`
    }
    if(raw.startsWith("forget "))return `已删除示范 ${await command(raw,agent,signal,true)}，相关观察已停止。旧规则需要重新指定示范。`
    if(raw==="patterns"){
      const {patterns,items,detailedPatterns,views}=await command({action:"list"},agent,signal)
      const lines=patterns.map(k=>{
        const linked=items.filter(v=>v.samples?.includes(k)).map(v=>v.id)
        return `${k} · ${detailedPatterns.includes(k)?"含颜色和边缘":"仅轮廓"} · ${linked.length?"关联规则："+linked.join("、"):"未被启用的规则引用"}\n/pulse forget ${k}`
      })
      if(views.length>=2)lines.push(`多对象：空格分组，英文逗号连接同一对象的外观。若下列两个视图分别代表不同对象，可用：\n/pulse follow scene 甲=${views[0]} 乙=${views[1]}`)
      if(views.length>=2)lines.push(`事件：/pulse follow scene 甲=${views[0]} 乙=${views[1]} seconds=6 when=甲与乙持续靠近后，甲进入区域(460,250,630,750)并停留300毫秒`)
      if(views.length>=2)lines.push(`需要均匀节拍时可先 /pulse prepare scene，再用 /pulse follow scene 甲=${views[0]} 乙=${views[1]} pace=even seconds=6。可设置 4–300 秒；超过 60 秒时按 30 秒统计有框与撤框帧。可继续追加 when=条件。如需同窗记录，在 pace 前加 records=来源名，用 /pulse listen sources 查支持。`)
      for(const k of views)lines.push(`${k} · 外观视图\n/pulse follow views ${k}\n/pulse forget ${k}`)
      return ["请用 /pulse uniform precise 选窗预览。拖框后 20 秒内输入 /pulse learn badge 保存明暗轮廓与相对位置；另需色差和边缘时用 /pulse learn badge detail。复杂图案可分别用 /pulse learn icon_off view、/pulse learn icon_on view 和 /pulse learn cursor view 保存。示范名须以小写英文字母开头，对象称呼可以用中文。可把同一对象的 1–3 个视图编号用英文逗号连接，作为 /pulse follow views 的参数。分组示例：/pulse follow scene 图标=普通编号,选中编号 指针=指针编号。请用下方完整编号替换占位词。已保存的示范可跨会话复用。下面的删除命令会停止引用该样本的观察。",...lines].join("\n\n")
    }
    if(raw!=="rules")return command(raw,agent,signal,true)
    const list=await command({action:"list"},agent,signal)
    const entries=list.items.filter(r=>r.command).map(r=>`${r.id} · 第 ${r.active} 版 · ${r.summary}\n${r.command}${r.requiresReader?" api <来源名>":""}`)
    const missing=list.items.filter(r=>r.missingSample).map(r=>`${r.id} · 第 ${r.active} 版缺少示范。请用 /pulse patterns 核对，重新选框后修订并测试规则。`)
    const usage=entries.length?"/pulse recommend 查历史建议。先 /pulse uniform precise，选窗并点「仅预览所选窗口」。复制单行命令，可追加 seconds=9。":"暂无可直接运行的规则。/pulse recommend 可查看历史建议。可让我按“优先捕捉短闪”或“优先减少误报”创建并测试只读提醒。/pulse patterns 查看示范；启用后仍须你选窗启动。"
    const stageHelp="按加载顺序提醒：用 /pulse learn 名称 detail 在相同位置保存前奏和终态，另存两处稳定参照，再让我另建阶段规则。同位同貌替换也可能提醒。"
    const associationHelp="关联规则：motion 只核对位移。record 要求已声明实例核对的同窗来源；在命令后加 api 来源名，再按需加 seconds=9。/pulse listen sources 查名称。"
    return [usage,stageHelp,associationHelp,...entries,...missing].join("\n\n")
  }
}
