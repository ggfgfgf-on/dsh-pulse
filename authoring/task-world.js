import {flowSlots,taskCap} from "./task-capacity.js"
import {createHash,randomUUID} from "node:crypto"
import {setTimeout as sleep} from "node:timers/promises"
import {z} from "zod"

const digest=data=>createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0,32)
const clean=z.string().min(1).max(120).refine(s=>s.trim()===s&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s))
const key=z.string().regex(/^[A-Z](?:P?[1-9][0-9]?|T(?:[1-9]|[1-9][0-9]|1[01][0-9]|12[0-8]))$/)
const ref=z.string().regex(/^[0-9a-f]{32}$/)
export const target=z.strictObject({label:clean,aliases:z.array(clean).max(5).optional(),role:clean.optional(),
  slot:z.enum(flowSlots).optional(),group:clean.optional(),ref:ref.optional()})
export const check=z.strictObject({target,state:clean})
export const nativeObject=z.strictObject({key,op:z.enum(["fill","press","scroll","toggle","range","tab","radio","item","branch","read","canvas"]),
  family:ref.nullable().optional(),label:clean,role:clean,group:z.union([z.literal(""),clean]),state:clean,ref,enabled:z.boolean(),stable:z.boolean(),feedback:z.enum(["status","alert"]).nullable().optional(),box:z.array(z.number().int().min(0).max(1000)).length(4).nullable().optional()})
const projection=z.strictObject({stamp:ref,remainingReads:z.number().int().min(0).max(taskCap.grantReads),textIncluded:z.boolean().optional(),hold:z.enum(["review","draft"]).nullable(),items:z.array(nativeObject).max(taskCap.sceneItems)})
const fold=s=>s.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu," ")

export function fits(item,want){
  if(item.op==="canvas")return item.state===want
  if(want==="visible")return item.state!=="hidden"
  if(want==="enabled")return item.enabled&&item.state!=="unavailable"
  if(want==="disabled")return item.state==="disabled"
  return item.state===want
}

// Slot numbers and screen positions are observations, never cross-read identities.
export function desktopScene(raw,lease){
  const parsed=projection.safeParse(raw)
  if(!parsed.success)throw Error("现场包含不支持的对象，请缩小窗口范围并重新读取。")
  const {items,stamp}=parsed.data
  if(new Set(items.map(x=>x.key)).size!==items.length||new Set(items.map(x=>x.ref)).size!==items.length)
    throw Error("控件身份重复，本次观察作废。")
  return {kind:"desktop",binding:lease,stamp,remainingReads:parsed.data.remainingReads,textIncluded:parsed.data.textIncluded===true,canvas:parsed.data.textIncluded===undefined,hold:parsed.data.hold,items:items.map(x=>({...x,slot:x.key[0],...(x.op==="canvas"?{appearanceOnly:true,identityVerified:false}:{})}))}
}

export async function structuredScene(feeds,agent,workspace,source,signal,attestTarget){
  const spec={action:"sample",source,mode:"window",durationMs:1200,channels:["structure","text"]}
  return feeds.use(agent,workspace,spec,signal,(feed,stop)=>readStructured(feed,stop,attestTarget))
}

// A caller holding a single live grant can take several bounded pairs inside
// that observation window. Never reopen or re-register the consumed grant.
export async function readStructured(feed,stop,attestTarget){
  if(!feed.readOnce?.semantic)throw Error("需要用户已开放的结构与文字来源。")
  const bounded=AbortSignal.any([stop,AbortSignal.timeout(1200)])
  if(attestTarget&&!feed.readOnce.attest)throw Error("需要支持独立读取记录的 API 来源及其 text history 授权。")
  let lastItems
  const capture=async()=>{
    const {values:{structure:s,text}}=await feed.readOnce(bounded)
    if(!text||s.truncated)throw Error("结构或标签不完整，不作为任务依据。")
    if(attestTarget)lastItems=s.items
    const labels=new Map(text.map(x=>[x.key,x.label])),keys=new Set(s.items.map(x=>x.key))
    if(labels.size!==text.length||keys.size!==s.items.length||text.some(x=>!keys.has(x.key)))
      throw Error("来源中存在重复编号或悬空标签，无法核对对象。")
    // A restarted provider can reuse all its public labels, instance and
    // revision numbers. Include the live registration in the evidence pin.
    const binding=digest([s.kind,s.sourceId,feed.readOnce.liveBinding??null])
    const items=s.items.map(x=>{
      const stable=!!x.instance&&![x.key,x.instance].some(v=>v.startsWith("local:"))
      return {key:x.key,label:labels.get(x.key)??"",role:x.role,state:x.state,stable,
        enabled:!["disabled","hidden","busy"].includes(x.state),ref:digest([binding,x.key,x.instance,x.role])}
    })
    return {kind:s.kind,binding,revision:s.revision,items,until:feed.readOnce.validUntil()}
  }
  const a=await capture();await sleep(80,undefined,{signal:bounded});const b=await capture()
  bounded.throwIfAborted()
  if(performance.now()>=Math.min(a.until,b.until,feed.expires)||a.binding!==b.binding||a.revision!==b.revision||
     digest(a.items)!==digest(b.items))throw Error("结构仍在变化或证据过期，请重新开放并读取。")
  b.until=Math.min(a.until,b.until,feed.expires)
  if(attestTarget){
    const match=locate(b,attestTarget).item
    if(!match||b.kind!=="api")throw Error("核对记录需要唯一稳定的 API 对象。")
    const row=lastItems.find(x=>x.key===match.key)
    const target={key:row.key,instance:row.instance,role:row.role}
    const receipt=await feed.readOnce.attest({target:{...target},revisions:[a.revision,b.revision],signal:bounded})
    bounded.throwIfAborted()
    if(!Number.isSafeInteger(receipt?.number)||receipt.number<1||!Array.isArray(receipt.events)||receipt.events.length!==2||
       ![0,1].every(i=>{
         const e=receipt.events[i]
         return e&&e.key===target.key&&e.instance===target.instance&&e.role===target.role&&e.revision===b.revision&&e.state===match.state
       }))throw Error("适配器的独立读取记录与两次观察不一致，未采用。")
    b.proof={kind:"api-read",number:receipt.number,reads:2,revision:b.revision,operationConfirmed:false}
  }
  if(performance.now()>=b.until)throw Error("两次读取已过期，请重新授权。")
  return b
}

// A visual slot is scoped to this observation and segment. It cannot become a control.
const trackingIds=new WeakMap()
export async function visualScene(follow,signal){
  const run=follow?.current
  if(!run||run.done||!run.visual||!run.terms)throw Error("需要用户已启动的多对象跟随或场景观察。")
  const reporting=await follow.read(signal)
  if(run!==follow.current||run.done||reporting.ageMs==null||!reporting.targets?.length)throw Error("没有新鲜的同帧视觉结果。")
  if(!trackingIds.has(run))trackingIds.set(run,randomUUID())
  const binding=trackingIds.get(run)
  const items=reporting.targets.map(t=>{
    const label=t.name??run.terms[t.slot-1]?.name??String(t.slot),state=["candidate","following"].includes(t.state)&&t.region?"candidate":"withheld"
    return {key:String(t.slot),label,role:"visual",state,enabled:false,stable:false,
      ref:digest([binding,t.generation,t.slot,t.segment]),...(state==="candidate"?{box:t.region}:{})}
  })
  return {kind:"vision",binding,items,until:performance.now()+Math.max(0,119-reporting.ageMs),frame:reporting.frames,ageMs:reporting.ageMs,relations:reporting.scene?.relations??reporting.relativeMotion??[]}
}

function similar(a,b){
  if(!a||!b)return 0
  if(a===b)return 1
  if(a.includes(b)||b.includes(a))return .5+.4*Math.min(a.length,b.length)/Math.max(a.length,b.length)
  const pairs=s=>new Set(Array.from(s.slice(1),(_,i)=>s.slice(i,i+2)))
  const left=pairs(a),right=pairs(b)
  return 2*[...left].filter(p=>right.has(p)).length/Math.max(1,left.size+right.size)
}

// Fuzzy matches are only hints for the model. Only a unique exact alias can bind.
export function locate(scene,selector,pin){
  const labels=new Set([selector.label,...selector.aliases??[]].map(fold))
  const pool=scene.items.filter(x=>(!selector.slot||selector.slot===x.slot)&&
    (!selector.role||[x.role,x.op].some(r=>r&&fold(r)===fold(selector.role)))&&
    (!selector.group||fold(x.group??"")===fold(selector.group)))
  const named=pool.filter(x=>labels.has(fold(x.label)))
  const hits=selector.ref?named.filter(x=>x.ref===selector.ref):named
  const result=(status,items)=>({status,candidates:items.slice(0,6),total:items.length})
  if(!hits.length){
    if(named.length)return result("replaced",named)
    const hints=pool.map(x=>({x,score:Math.max(...[...labels].map(s=>similar(s,fold(x.label))))}))
      .filter(v=>v.score>=.34).sort((a,b)=>b.score-a.score).map(v=>v.x)
    return result("missing",hints)
  }
  if(hits.length>1)return result("ambiguous",hits)
  const item=hits[0]
  if(scene.kind==="vision")return result("appearance-only",hits)
  if(pin&&pin!==item.ref)return result("replaced",hits)
  if(item.op==="canvas"&&selector.ref!==item.ref)return result("appearance-only",hits)
  if(!item.stable)return result("unstable",hits)
  return {status:"found",item}
}

export function compare(previous,scene){
  const current=new Map(scene.items.map(x=>[x.ref,{key:x.key,state:x.state,enabled:x.enabled,description:digest([x.label,x.group,x.role,x.op,x.box,x.feedback])}]))
  const reset=!previous||previous.binding!==scene.binding||previous.kind!==scene.kind
  const before=reset?new Map():previous.current
  const added=[],removed=[],moved=[],changed=[]
  for(const [ref,row] of current){
    const old=before.get(ref)
    if(!old)added.push(ref)
    else{
      if(old.key!==row.key)moved.push({ref,previous:old.key,key:row.key})
      if(row.state!==old.state||row.enabled!==old.enabled||row.description!==old.description)changed.push(ref)
    }
  }
  for(const ref of before.keys())if(!current.has(ref))removed.push(ref)
  return {previous:{current,kind:scene.kind,binding:scene.binding,revision:scene.revision},
    delta:{reset,added,removed,moved,changed}}
}

// Count future reads, excluding the completed read: preview, adoption,
// proposal preflight and result. Adoption itself computes the ready list.
export function editBudget(board,remaining,phase){
  const need={offer:4,preview:3,adopt:2}[phase]
  if(board.readLimit-board.reads<need||board.offers>=board.offerLimit)return "task-budget"
  if(remaining<need)return "share-budget"
  return null
}
