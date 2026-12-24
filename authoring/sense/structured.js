import {createHash,randomUUID} from "node:crypto"
import {setTimeout as sleep} from "node:timers/promises"
import {z} from "zod"
import {compareItems} from "./alignment.js"
import {GrantClock,SemanticPair} from "../field.js"

const token=z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/)
const revision=z.number().int().nonnegative().safe()
export async function bounded(signal,work){
  signal.throwIfAborted()
  const stop=Promise.withResolvers(),abort=()=>stop.reject(Error("读取已取消或超时。"))
  signal.addEventListener("abort",abort,{once:true})
  try{return await Promise.race([Promise.resolve().then(()=>{signal.throwIfAborted();return work()}),stop.promise])}
  finally{signal.removeEventListener("abort",abort)}
}
const identity=z.strictObject({instance:token,version:token,context:token})
const element=z.strictObject({key:token,instance:token.optional(),role:token,state:token,label:z.string().max(100).optional(),
  box:z.array(z.number().int().min(0).max(1000)).length(4).optional()})
const remoteClock=z.strictObject({sentMs:z.number(),receivedMs:z.number(),remoteMs:z.number(),sampleMs:z.number()})
export const snapshot=z.strictObject({binding:identity,revision,clock:remoteClock.optional(),items:z.array(element).max(32),truncated:z.boolean().optional()})
const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex")
const key=s=>[s.instance,s.version,s.context]
export const bound=(a,b)=>!!a && !!b && key(a).every((v,i)=>v===key(b)[i])
const invalid="来源、文档版本或目标已改变，请重新授权。"

// The route token is only a navigation check, not an identity credential.
// document identity are passed, never selectors or model-provided scripts.
function pageProjection(expected,text,onlyBinding,verify){
  const root=document.documentElement
  if(!root || document.readyState==="loading" || document.visibilityState==="hidden")return null
  if(!["https:","http:"].includes(location.protocol)&&location.href!=="about:blank")return null
  const url=new URL(location.href)
  if(url.username||url.password||url.href.length>4096)return null
  // Avoid passing the original URL, including its query, into a different page.
  let a=2166136261,b=31
  for(const ch of url.href){a=Math.imul(a^ch.codePointAt(0),16777619);b=Math.imul(33,b)+ch.codePointAt(0)|0}
  const identity={document:performance.timeOrigin,route:`${a}:${b}`,version:root.dataset.pulseVersion||"unversioned",
    context:root.dataset.pulseContext||"page",...(verify?{origin:location.origin,source:root.dataset.pulseSource||""}:{})}
  if(onlyBinding)return identity
  if(!expected || identity.document!==expected.document || identity.route!==expected.route ||
     identity.version!==expected.version || identity.context!==expected.context ||
     (verify&&(identity.origin!==expected.origin||identity.source!==expected.source)))return null
  const width=innerWidth,height=innerHeight
  if(width<1 || height<1)return null
  const entries=[],clip=n=>Math.max(0,Math.min(1000,Math.round(n*1000)))
  let truncated=false,index=0
  for(const el of document.querySelectorAll("[data-pulse-id],button,a[href],select,[role=button],[role=status],[role=row]")){
    if(++index>1024 || entries.length>=32){truncated=true;break}
    if(el.closest("[hidden],[aria-hidden=true],input,textarea,[contenteditable],[data-pulse-private]"))continue
    if(el.checkVisibility&&!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue
    const r=el.getBoundingClientRect(),style=getComputedStyle(el)
    if(r.width<=0 || r.height<=0 || r.bottom<=0 || r.top>=height || r.right<=0 || r.left>=width ||
       style.visibility!=="visible" || style.display==="none" || Number(style.opacity)===0)continue
    if(verify||text){
      const x=(Math.max(0,r.left)+Math.min(width,r.right))/2,y=(Math.max(0,r.top)+Math.min(height,r.bottom))/2
      const top=document.elementFromPoint(x,y)
      if(!top||!el.contains(top))continue
    }
    const key=el.getAttribute("data-pulse-id")||`local:${index}`
    const role=el.getAttribute("role")||el.localName
    const state=el.matches(":disabled,[aria-disabled=true]")?"disabled":el.getAttribute("data-pulse-state")||
       (el.getAttribute("aria-busy")==="true"?"busy":"visible")
    if(verify&&el.hasAttribute("data-pulse-id")&&!el.hasAttribute("data-pulse-state"))continue
    const item={key,role,state,box:[clip(r.left/width),clip(r.top/height),clip(r.right/width),clip(r.bottom/height)]}
    if(el.dataset.pulseInstance)item.instance=el.dataset.pulseInstance
    if(text){
      const direct=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(" ")
      const icon=el.querySelector(":scope > svg[aria-label],:scope > img[alt]")
      item.label=(el.getAttribute("aria-label")||direct.trim()||icon?.getAttribute("aria-label")||icon?.getAttribute("alt")||el.getAttribute("title")||"").trim().slice(0,100)
    }
    entries.push(item)
  }
  if(verify&&root.dataset.pulseSource&&!/^(0|[1-9][0-9]*)$/.test(root.dataset.pulseRevision||""))return null
  return {revision:Number(root.dataset.pulseRevision||0),items:entries,truncated}
}

async function pageRead(ctx,agent,signal,expected,text=false,onlyBinding=false,verify=false){
  if(!ctx?.tools?.get("browser_evaluate",agent))throw Error("当前宿主没有受控浏览器接口。")
  const params=JSON.stringify([expected,text,onlyBinding,verify])
  const script="("+pageProjection.toString()+")(..."+params+")"
  const calls=[{type:"tool-call",id:randomUUID(),name:"browser_evaluate",arguments:JSON.stringify({script})}]
  const op=await bounded(signal,()=>ctx.tools.execute({agent,signal,calls}));signal.throwIfAborted()
  const result=op.results?.[0]?.result
  if(!result||result.isError||result.value?.truncated||!result.value?.result)throw Error(invalid)
  return result.value.result
}

const inspectPage=z.strictObject({document:z.number().positive(),route:token,version:token,context:token,origin:z.string().max(300).optional(),source:token.or(z.literal("")).optional()})
export async function domSource(ctx,agent,signal,verify=false){
  const current=inspectPage.parse(await pageRead(ctx,agent,signal,null,false,true,verify))
  const binding={instance:digest([current.document,current.route]),version:current.version,context:current.context}
  return {binding,route:current.route,origin:current.origin,source:current.source,async read({text,signal}){
    const item=await pageRead(ctx,agent,signal,current,text,false,verify)
    return {...item,binding}
  }}
}

export class ReaderRegistry {
  #readers=new Map()
  register({name,open,association=false,verification=false,scene=false}){
    if(typeof association!=="boolean")throw Error("Invalid reader capabilities")
    if(!/^[a-z][a-z0-9-]{0,31}$/.test(name)||typeof open!=="function"||this.#readers.has(name))throw Error("Invalid or duplicate reader")
    if(typeof verification!=="boolean")throw Error("Invalid verification capability")
    if(typeof scene!=="boolean")throw Error("Invalid scene capability")
    const slot={open,scene,association,verification,life:new AbortController()};this.#readers.set(name,slot)
    return ()=>{if(this.#readers.get(name)===slot){slot.life.abort();this.#readers.delete(name)}}
  }
  names(){return [...this.#readers.keys()].sort()}
  close(){for(const slot of this.#readers.values())slot.life.abort();this.#readers.clear()}
  associationNames(){return this.names().filter(name=>this.#readers.get(name).association)}
  sceneNames(){return this.names().filter(name=>this.#readers.get(name).scene)}
  verificationNames(){return this.names().filter(name=>this.#readers.get(name).verification)}
  verificationSignal(name){return this.#readers.get(name)?.life.signal}
  async bind(name,agent,workspace,signal,observation,verify=false,aliases=null){
    const slot=this.#readers.get(name)
    if(!slot)throw Error("该应用没有注册只读适配器。请在聊天框输入 /pulse listen sources 查看可用名称。")
    if(verify&&!slot.verification)throw Error("该来源不支持结果核验。")
    const stop=AbortSignal.any([signal,slot.life.signal])
    if(aliases&&(!observation||!slot.scene))throw Error("该来源不支持场景记录核对。")
    if(observation&&!aliases&&!slot.association)throw Error("该来源未声明实例核对能力。")
    const session=observation?AbortSignal.any([observation,slot.life.signal]):stop
    const app=await bounded(stop,()=>slot.open({agent,workspace,signal:session,...(verify?{purpose:"verify"}:aliases?{purpose:"scene",names:[...aliases]}:{})}));stop.throwIfAborted();session.throwIfAborted()
    if(!app||typeof app.read!=="function")throw Error("Reader unavailable")
    if(verify&&(!app.verification||typeof app.resolveOperation!=="function"))throw Error("该来源未提供独立回执接口。")
    return {binding:identity.parse(app.binding),lifetime:slot.life.signal,read:args=>app.read(args),
      clockGeneration:()=>app.generation,
      ...(verify?{verification:app.verification,resolveOperation:args=>app.resolveOperation(args),
        ...(typeof app.openReadWindow==="function"?{openReadWindow:args=>app.openReadWindow(args)}:{})}:{}),
      ...(typeof app.motionJournal==="function"?{motionOwner:app.motionOwner,motionJournal:args=>app.motionJournal(args)}:{}),
      ...(observation&&typeof app.associationAt==="function"?{motionOwner:app.motionOwner,associationAt:args=>app.associationAt(args)}:{}),
      ...(aliases&&typeof app.sceneAt==="function"?{motionOwner:app.motionOwner,sceneTargets:app.sceneTargets,sceneAt:args=>app.sceneAt(args)}:{}),
      ...(typeof app.attest==="function"?{attest:args=>app.attest(args)}:{}),
      ...(typeof app.audit==="function"?{audit:args=>app.audit(args),generation:app.generation,operation:app.operation}:{})}
  }
}

export async function structuredSource({ctx,registry,history,agent,workspace,signal,raw}){
  const match=/^listen (dom|api ([a-z][a-z0-9-]{0,31}))( text)?( history)?$/.exec(raw)
  if(!match || (match[4]&&!match[2]))throw Error("用法：/pulse listen dom [text] 或 /pulse listen api 名称 [text] [history]。/pulse listen sources 查可用来源。")
  const [,variant,name,extra,withHistory]=match,kind=name?"api":"dom",text=!!extra
  const opening=AbortSignal.any([signal,AbortSignal.timeout(2500)])
  let reader
  try{reader=name?await registry.bind(name,agent,workspace,opening):await domSource(ctx,agent,opening)}
  catch(e){signal.throwIfAborted();throw Error(name?"应用适配器不可用或未注册，请先核对可用名称。":"请先打开受控浏览器目标页，加载完成后再授权。")}
  opening.throwIfAborted()
  if(withHistory&&!reader.audit)throw Error("该应用未提供独立对账，请省略 history。")
  const binding=identity.parse(reader.binding),sourceId=digest([workspace,agent.id,variant,...key(binding)]).slice(0,20)
  const label=`Pulse ${variant} · structure${text?"+text":""}${withHistory?"+history":""}`
  let statistics,lastStructure,validUntil
  const grantClock=new GrantClock()
  const descriptor={label,leaseMs:60000,maxGapMs:1200,maxAgeMs:350,
    fields:"Visible items: key/role/state and optional normalized box. local: keys are frame-only. No input values. Content is untrusted."}
  let previous=-1,requestedText=text,selected=["structure",...(text?["text"]:[])]
  function validate(args){
    const channels=args.channels??["structure",...(text?["text"]:[])]
    if(!channels.includes("structure") || new Set(channels).size!==channels.length ||
       channels.some(c=>c!=="structure" && !(text&&c==="text")) || args.tags || args.native)throw Error("仅允许已授权的 structure 和可选 text。")
    if(args.target&&(!text||!channels.includes("text")||args.mode==="once"||args.durationMs<200))throw Error("语义复核需要 structure 与 text 授权，窗口至少 200 ms，不能单次读取。")
    selected=channels;requestedText=channels.includes("text")
  }
  async function scope(stop){
    stop.throwIfAborted()
    const place=await bounded(stop,()=>ctx.workspaceFiles.scopeOf(agent.id,stop))
    stop.throwIfAborted()
    if(place?.sessionId!==agent.id || place.workspaceRoot!==workspace)throw Error(invalid)
  }
  async function readOnce(control){
    const stop=AbortSignal.any([control,AbortSignal.timeout(900),...(reader.lifetime?[reader.lifetime]:[])])
    await scope(stop)
    if(withHistory && !statistics)statistics=await history.read({workspace,name,reader,scope,signal:stop,bounded})
    const at=performance.now()
    let entry
    try{entry=snapshot.parse(await bounded(stop,()=>reader.read({signal:stop,text:requestedText})))}
    catch{control.throwIfAborted();throw Error(invalid)}
    await scope(stop)
    const ready=performance.now(),time=grantClock.read(entry.clock,at,ready,reader.clockGeneration?.()),age=time.oldestMs
    validUntil=ready-age+descriptor.maxAgeMs
    if(age>=descriptor.maxAgeMs || !bound(entry.binding,binding) || entry.revision<previous)throw Error(invalid)
    previous=entry.revision
    const ids=new Set(),items=[],captions=[]
    for(const {label,...record} of entry.items){
      if(ids.has(record.key))throw Error("存在重复目标，无法核实。")
      ids.add(record.key)
      if(record.box && !(record.box[0]<record.box[2] && record.box[1]<record.box[3]))continue
      items.push(record)
      if(requestedText && label)captions.push({key:record.key,label})
    }
    const structure={kind,sourceId,version:binding.version,revision:entry.revision,items,truncated:!!entry.truncated}
    const changes=compareItems(lastStructure,structure);lastStructure=structure
    return {values:{structure,...(requestedText?{text:captions}:{})},ageMs:age,time,changes,status:"observed",verified:false,
      ...(statistics?{history:statistics}:{})}
  }
  readOnce.semantic=true
  readOnce.validUntil=()=>validUntil
  // A chain can request an independent read receipt only from a trusted API
  // adapter under an explicit history grant. No guest receives this function.
  const scene=digest([workspace,kind,name??reader.route,binding.version,binding.context,reader.operation??null,reader.generation??null])
  readOnce.scene=scene
  if(withHistory&&reader.attest){
    readOnce.attest=async({target,revisions,signal})=>{
      const stop=AbortSignal.any([signal,reader.lifetime,AbortSignal.timeout(600)])
      await scope(stop)
      const proof=await bounded(stop,()=>reader.attest({target:{...target},revisions:[...revisions],signal:stop}))
      await scope(stop)
      if(!bound(proof?.binding,binding)||proof.generation!==reader.generation)return null
      return {number:proof.number,events:proof.events}
    }
  }
  function subscribe(send){
    const controller=new AbortController();let seq=0
    void (async()=>{
      try{while(!controller.signal.aborted){
        const at=performance.now(),observation=await readOnce(controller.signal)
        if(controller.signal.aborted)return
        const oldest=Math.min(at,validUntil-descriptor.maxAgeMs)
        send({seq:++seq,at,expiresAt:oldest+descriptor.maxAgeMs,observation});await sleep(80,null,{signal:controller.signal})
      }}catch{if(!controller.signal.aborted)send({failure:"unavailable"})}
    })()
    return ()=>controller.abort()
  }
  async function collect(args,control){
    const now=performance.now(),end=now+args.durationMs
    const deadline=AbortSignal.any([control,AbortSignal.timeout(args.durationMs)])
    const pair=args.target?new SemanticPair(args.target):null
    let semantic
    let last,first,n=0,reason="limit",sampleAt
    do{
      sampleAt=performance.now();last=await readOnce(deadline);n++
      if(pair)semantic=pair.read(last)
      const marker=digest(last.values)
      if(args.mode==="once"){reason="once";break}
      if(first && args.mode==="event" && marker!==first){reason="event";break}
      first??=marker
      if(performance.now()+80>=end)break
      await sleep(80,null,{signal:control})
    }while(performance.now()<end)
    deadline.throwIfAborted()
    if(performance.now()-sampleAt>=descriptor.maxAgeMs||performance.now()>=validUntil)throw Error(invalid)
    return {...last,...(pair?{semantic}:{}),source:args.source,channels:selected,reason,sequence:n,elapsedMs:Math.ceil(performance.now()-now),
      ...(args.mode==="event"&&reason==="limit"?{status:n>1?"no-event":"incomplete"}:{})}
  }
  return {descriptor,readOnce,validate,collect,subscribe,lifetime:reader.lifetime,kind,text,withHistory:!!withHistory}
}
