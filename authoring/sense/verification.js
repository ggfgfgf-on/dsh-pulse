import {createHash,randomUUID} from "node:crypto"
import {z} from "zod"
import {boundedAge} from "./alignment.js"
import {bound,bounded,domSource,snapshot} from "./structured.js"

const token=z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/)
const stable=token.refine(k=>!k.startsWith("local:"))
const revision=z.number().int().nonnegative().safe()
const target=z.strictObject({key:stable,instance:token,role:token})
const batch=z.strictObject({id:token,index:z.number().int().min(1).max(4),size:z.number().int().min(2).max(4)}).refine(v=>v.index<=v.size).optional()
const base={operation:token,batch,target,kind:z.enum(["set","increment"]),before:token,wanted:token,initialRevision:revision,epoch:revision}
const plan=z.strictObject({...base,clock:z.enum(["local","remote"]),origin:z.string().max(300).optional(),streamId:token.optional()})
const evidence=z.strictObject({streamId:token,sequence:revision,challenge:z.string().uuid()}).optional()
const apiSnapshot=snapshot.extend({owner:revision,evidence})
const witness=z.strictObject({...base,evidence,binding:snapshot.shape.binding,clock:snapshot.shape.clock,challenge:z.string().uuid(),
  owner:revision,revision,observed:token,changes:z.number().int().min(0).max(1).nullable(),
  state:z.enum(["applied","refused","pending","unknown","settled"])})
const fingerprint=parts=>createHash("sha256").update(JSON.stringify(parts)).digest("hex")
const sameTarget=(a,b)=>a.key===b.key&&a.instance===b.instance&&a.role===b.role
const changed="目标不唯一、对象已变或读数不完整。请重新核对。"
const expired="选择已用过、已过期或现场已变，请重新核对。"
const unavailable="来源不可用、读回超时或格式不符，无法确认。请检查适配器与来源。"
const unwritten="本次核验没有写入或重发操作。"
// Only checks in this module may supply a diagnostic. Adapter exceptions are opaque.
const faults=new WeakMap()
class Halt extends Error {
  constructor(code,message){super(message);faults.set(this,{code,message})}
}
function requireCheck(code,ok,message=changed){if(!ok)throw new Halt(code,message)}
function parseReply(schema,value){
  const result=schema.safeParse(value)
  if(result.success)return result.data
  const field=result.error.issues[0]?.path[0]
  if(field==="evidence"||field==="challenge")throw new Halt("ordered-evidence","响应顺序或查询标识格式无效，请核对来源。")
  if(field==="clock")throw new Halt("clock-stale","时钟格式无效，请重新同步。")
  throw new Halt("verification-unavailable",unavailable)
}
function verificationError({code,message}){
  const advice=code==="receipt-mismatch"?"请查原操作的业务流水，不要重复提交。":""
  return Object.assign(Error(`[verify:${code}] ${message}${advice}${unwritten}`),{code})
}
function describeFailure(error,deadline,sourceLife,stop){
  if(deadline.aborted)return {code:"deadline",message:"核验超过 2.5 秒，请检查来源后重新核对。"}
  if(sourceLife?.aborted)return {code:"source-revoked",message:"应用来源已撤销，核验已取消。请先恢复来源再核对。"}
  if(stop.aborted)return {code:"cancelled",message:"核验已取消。原操作的结果尚未确认，请勿据此重发。"}
  return faults.get(error)??{code:"verification-unavailable",message:unavailable}
}

// A registered producer owns the intent and the journal query. No tool argument can supply either.
function compare(p,a,row){
  requireCheck("receipt-mismatch",a.batch?.id===p.batch?.id&&a.batch?.index===p.batch?.index&&a.batch?.size===p.batch?.size,"回执批次或步骤不符。")
  requireCheck("receipt-mismatch",a.operation===p.operation&&sameTarget(a.target,p.target)&&
    ["initialRevision","epoch","kind","before","wanted"].every(k=>a[k]===p[k]),"回执不属于这次操作。")
  requireCheck("receipt-mismatch",a.owner===p.epoch,"持有代次已变，旧任务不能继续。")
  requireCheck("receipt-mismatch",a.revision===row.revision&&a.observed===row.state&&a.revision>=p.initialRevision,"回执版本或内容与应用不一致。")
  const original=a.revision===p.initialRevision&&a.observed===p.before
  const matches=a.revision===p.initialRevision+1&&a.observed===p.wanted&&p.before!==p.wanted
  if(a.state==="applied"){
    requireCheck("receipt-mismatch",matches&&a.changes===1,"生效回执与实际变化不一致。")
    return {status:"applied",message:"独立业务回执和两次应用读回相符，本次操作已生效。"}
  }
  if(a.state==="refused"){
    requireCheck("receipt-mismatch",original&&a.changes===0,"拒绝回执与实际变化不一致。")
    return {status:"refused",message:"应用明确拒绝本次操作，读回仍为原值。"}
  }
  requireCheck("receipt-mismatch",a.changes===null,"未决事件不能声明已确认的变更次数。")
  if(a.state==="pending")return {status:"pending",message:"旧请求仍在处理。稍后查原操作，不能重发。"}
  if(p.kind==="increment")return {status:"unknown",message:"当前计数不能证明累加事件，请查业务流水。"}
  if(a.state==="settled"&&matches)return {status:"offer",message:"没有在途请求，现值达到目标，但不能证明由谁写入。"}
  return {status:"unknown",message:"缺少可归属的结果或结算证据。保留未决，不能按现值重做。"}
}

function lookup(sample,expected){
  const rows=sample.items.filter(r=>r.key===expected.key)
  requireCheck("binding-mismatch",!sample.truncated&&rows.length===1&&sameTarget(rows[0],expected))
  return {state:rows[0].state,revision:sample.revision}
}

// Include time spent waiting on the other sources. A once-fresh first observation can expire.
function auditClock(now,streamId,prior){
  let sequence=prior?.sequence??-1
  let oldest=Infinity,remoteAt=prior?.remoteAt??-Infinity,sampleAt=-Infinity
  let offsetLow=-Infinity,offsetHigh=Infinity
  // Only adoption and its one-use comparison carry a calibration across commands.
  if(prior){
    const elapsed=now()-prior.measuredAt
    requireCheck("clock-stale",elapsed>=0,"本地时钟倒退，请从头核验。")
    const slack=2+elapsed*0.0001 // 2 ms bracket tolerance + 100 ppm between reads.
    offsetLow=prior.offsetLow-slack;offsetHigh=prior.offsetHigh+slack
  }
  function observe(clock,start,remote,reply,challenge){
    if(reply!==undefined&&!challenge)throw new Halt("ordered-evidence","来源未声明远端顺序核验，请检查适配器。")
    requireCheck("clock-stale",remote===!!clock,"缺少声明的时钟依据，或时间域不一致。请先同步时钟。")
    const end=now();let age
    try{age=boundedAge(clock,start,end)}catch{throw new Halt("clock-stale","时钟校准无效或误差过大，请重新同步。")}
    if(clock){
      requireCheck("clock-stale",clock.remoteMs>=remoteAt,"来源时钟倒退，请重新同步。")
      if(challenge){
        requireCheck("ordered-evidence",reply?.challenge===challenge,"读回不属于本次查询，请重新核对。")
        requireCheck("ordered-evidence",reply.streamId===streamId,"服务已重启或来源代次已变，请从头核对。")
        requireCheck("ordered-evidence",reply.sequence>sequence,"读回序号重复或倒退，请重新核对。")
        requireCheck("clock-stale",clock.sampleMs>=remoteAt&&clock.remoteMs-clock.sampleMs<=clock.receivedMs-clock.sentMs,
          "读到较早的快照，请重新核对。")
        // A fresh observation must fit after the request left this host.
        offsetHigh=Math.min(offsetHigh,clock.sampleMs-clock.sentMs)
        sequence=reply.sequence
      }
      requireCheck("clock-stale",clock.sampleMs>=sampleAt,"来源时钟倒退，请重新同步。")
      // All three samples must admit one common offset, even after a forward clock jump.
      offsetLow=Math.max(offsetLow,clock.remoteMs-clock.receivedMs)
      offsetHigh=Math.min(offsetHigh,clock.remoteMs-clock.sentMs)
      requireCheck("clock-stale",offsetLow<=offsetHigh,"来源时钟校准区间不一致，请重新同步。")
      remoteAt=clock.remoteMs;sampleAt=clock.sampleMs
    }
    oldest=Math.min(oldest,end-age.oldestMs)
    requireCheck("clock-stale",end-oldest<350,"最早的证据已过期，请重新核对。")
  }
  return {observe,cursor:()=>streamId?{sequence,remoteAt,offsetLow,offsetHigh,measuredAt:now()}:null,finish(){
    const age=Math.ceil(now()-oldest);requireCheck("clock-stale",age>=0&&age<350,"最早的证据已过期，请重新核对。")
    return age
  }}
}

// A verification window belongs to one command. An opener that finishes after cancellation
// still owes the host a close; that cleanup must never publish an observation.
async function beginWindow(app,signal){
  let opened,closing
  const close=()=>closing??=Promise.resolve().then(()=>opened.close())
  try{
    await bounded(signal,async()=>{
      const handle=await app.openReadWindow({signal})
      if(typeof handle?.close!=="function")throw Error(unavailable)
      opened=handle
      if(signal.aborted){await close();return}
      if(typeof handle.read!=="function")throw Error(unavailable)
    })
    signal.throwIfAborted()
    return {read:args=>opened.read(args),close}
  }catch(error){
    if(opened)void close().catch(()=>{})
    throw error
  }
}

const flowTarget=z.strictObject({pid:z.number().int().positive(),birth:z.string().regex(/^[0-9]{1,20}$/),window:z.string().regex(/^-?[0-9]{1,20}$/)})
const localAction=z.strictObject({owner:flowTarget,control:z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/),
  operation:token,link:token,state:z.enum(["prepared","recorded"])})
// The producer supplies both the application operation and its native button
// binding. The saved digest names this exact operation, never a latest-record alias.
export class FlowReceipts {
  #pending=new WeakMap()
  revoke(agent){this.#pending.delete(agent)}
  async check(ctx,registry,agent,workspace,request,signal){
    if(request.action==="issuers")return {issuers:registry.flowNames(agent,workspace,request.owner,request.control).slice(0,32)}
    const {action,issuer}=request,stored=this.#pending.get(agent)
    this.revoke(agent)
    const lifetime=registry.flowSignal(issuer),id=agent.id,now=()=>performance.now()
    if(!lifetime)return {issue:"source"}
    const stop=AbortSignal.any([signal,lifetime,AbortSignal.timeout(2500)])
    const scope=async()=>{
      const place=await bounded(stop,()=>ctx.workspaceFiles.scopeOf(id,stop));stop.throwIfAborted()
      if(agent.id!==id||place?.sessionId!==id||place.workspaceRoot!==workspace||registry.flowSignal(issuer)!==lifetime)throw Error()
    }
    const resolving=action==="resolve",confirming=action==="confirm"
    if(confirming&&(!stored||stored.until<=now()||stored.workspace!==workspace||stored.ticket!==request.ticket||stored.life!==lifetime||stored.issuer!==issuer))throw Error()
    const run=resolving?request.operation:confirming?stored.operation:null
    if(!resolving&&!registry.flowNames(agent,workspace,request.owner,request.control).includes(issuer))return {issue:"source"}
    await scope()
    const app=await registry.bind(issuer,agent,workspace,stop,undefined,true,null,{phase:action,operation:run})
    if(app.lifetime!==lifetime)throw Error()
    const p=plan.parse(app.verification),origin=localAction.parse(app.flowOrigin)
    if(p.batch||p.operation!==origin.operation||run!==null&&p.operation!==run||p.before===p.wanted||(p.clock==="remote")!==!!p.streamId)throw Error()
    const seal=fingerprint(["flow-verification/1",workspace,id,issuer,app.binding,p,origin.owner,origin.control,origin.link])
    const clock=auditClock(now,p.streamId,confirming?stored.cursor:null)
    if(resolving){
      if(request.seal!==seal||origin.state!=="recorded")return {issue:"binding"}
      const {result}=await readCycle({app,p,scope,stop,now,clock,mark:()=>{}})
      await scope();clock.finish();stop.throwIfAborted()
      const reason=issuer==="local-inbox"?app.inboxResult():null
      return {operation:p.operation,seal,...(reason?{reason}:{}),verdict:["applied","refused","pending"].includes(result.status)?result.status:"unknown"}
    }
    if(origin.state!=="prepared"||origin.control!==request.control||
      !["pid","birth","window"].every(k=>origin.owner[k]===request.owner[k])||confirming&&stored.seal!==seal)throw Error()
    for(let i=0;i<2;i++){
      await scope();const start=now(),challenge=p.streamId?randomUUID():undefined
      const data=parseReply(apiSnapshot,await bounded(stop,()=>app.read({text:false,signal:stop,...(challenge?{challenge}:{})})))
      clock.observe(data.clock,start,p.clock==="remote",data.evidence,challenge)
      if(!bound(app.binding,data.binding)||data.owner!==p.epoch||data.revision!==p.initialRevision||lookup(data,p.target).state!==p.before)throw Error()
    }
    await scope();clock.finish();stop.throwIfAborted()
    if(confirming){
      if(stored.until<=now())throw Error()
      return {ticket:stored.ticket,operation:p.operation,seal,...(issuer==="local-inbox"?{link:origin.link}:{}),remaining:Math.floor(stored.until-now())}
    }
    const ticket=randomUUID()
    this.#pending.set(agent,{workspace,issuer,life:lifetime,ticket,seal,operation:p.operation,cursor:clock.cursor(),until:now()+30000})
    return {operation:p.operation,ticket,seal,...(issuer==="local-inbox"?{link:origin.link}:{}),target:p.target.key,before:p.before,wanted:p.wanted,kind:p.kind}
  }
}
const seal=z.strictObject({binding:snapshot.shape.binding,owner:revision,revision,unchanged:z.literal(true)})

// The same read/journal/read checks, including cleanup, apply to every member of a batch.
async function readCycle({app,web,p,scope,stop,now,clock,mark}){
  let window
  try{
    if(app?.openReadWindow&&p.clock==="local"){
      await scope();const start=now()
      mark("open-window")
      window=await beginWindow(app,stop)
      clock.observe(undefined,start,false)
    }
    const read=async(reader,phase)=>{
      mark(phase)
      await scope();const started=now()
      const source=reader===app&&window?window:reader
      const challenge=reader===app&&p.streamId?randomUUID():undefined
      const args={signal:stop,text:false,...(challenge?{challenge}:{})}
      const sample=parseReply(reader===app?apiSnapshot:snapshot,await bounded(stop,()=>source.read(args)))
      if(reader===app)requireCheck("receipt-mismatch",sample.owner===p.epoch,"持有代次已变，旧任务不能继续。")
      clock.observe(sample.clock,started,reader===app&&p.clock==="remote",sample.evidence,challenge)
      requireCheck("binding-mismatch",bound(reader.binding,sample.binding))
      return lookup(sample,p.target)
    }
    const first=await read(app??web,"first-read")
    const equal=(other,second=false)=>requireCheck(second&&app?"receipt-mismatch":"binding-mismatch",other.revision===first.revision&&other.state===first.state,"两次读回或不同来源的状态、版本不一致。请重新核对当前记录。")
    if(app&&web)equal(await read(web,"web-before"))
    let proof
    if(app){
      mark("receipt")
      await scope();const challenge=randomUUID(),started=now()
      proof=parseReply(witness,await bounded(stop,()=>app.resolveOperation({challenge,signal:stop})))
      clock.observe(proof.clock,started,p.clock==="remote",proof.evidence,p.streamId?challenge:undefined)
      requireCheck("ordered-evidence",proof.challenge===challenge,"不是当前查询的回执，请重新核对。")
      requireCheck("binding-mismatch",bound(app.binding,proof.binding),"回执对应的应用已切换，请重新选择来源。")
      if(web)equal(await read(web,"web-after"))
    }
    equal(await read(app??web,"second-read"),true);await scope()
    if(window){
      mark("seal")
      const verdict=seal.safeParse(await bounded(stop,window.close))
      requireCheck("binding-mismatch",verdict.success&&bound(app.binding,verdict.data.binding)&&verdict.data.owner===p.epoch&&
        verdict.data.revision===first.revision,"只读期间来源、版本或内容已变，或无法完成复核。请重新核对。")
      await scope()
    }
    mark("decision")
    stop.throwIfAborted()
    clock.finish()
    if(!app)return {first}
    mark("receipt")
    return {first,proof,result:compare(p,proof,first)}
  }finally{
    if(window)void window.close().catch(()=>{})
  }
}

function parseBatch(raw){
  if(!/^verify batch(?: |$)/.test(raw))return null
  const names=raw.slice(13).split(",")
  if(names.length<2||names.length>4||new Set(names).size!==names.length||
     !names.every(n=>/^[a-z][a-z0-9-]{0,31}$/.test(n)))
    throw Error("用法：/pulse verify batch 来源一,来源二。按步骤顺序列出 2 到 4 个不同的来源。")
  return names
}

async function checkBatch(names,bind,options){
  const {scope,stop,mark,now}=options
  const members=[],operations=new Set(),targets=new Set(),streams=new Map()
  for(const [i,name] of names.entries()){
    mark("bind")
    await scope()
    const app=await bind(name),p=plan.parse(app.verification)
    const id=fingerprint([app.binding,p.target])
    requireCheck("binding-mismatch",p.batch?.size===names.length&&p.batch.index===i+1&&
      (!i||p.batch.id===members[0].p.batch.id)&&!operations.has(p.operation)&&!targets.has(id),
      "批次、步骤或目标不匹配。请按应用给出的完整顺序重新核对。")
    requireCheck("ordered-evidence",(p.clock==="remote")===!!p.streamId,
      "批量核验要求远端来源声明有序响应流。请检查适配器。")
    operations.add(p.operation);targets.add(id)
    // A service providing several steps must advance a single sequence and calibration.
    const clock=streams.get(p.streamId)??auditClock(now,p.streamId)
    if(p.streamId)streams.set(p.streamId,clock)
    members.push({app,p,clock})
  }
  for(const [i,member] of members.entries()){
    const {result}=await readCycle({...options,...member})
    stop.throwIfAborted()
    if(result.status!=="applied"){
      const reason=result.status==="offer"?"现值相符，但无法证明归属。":result.message
      return `第 ${i+1} 项：${reason}整批未确认，已停止后续核验。请查原业务流水，不要重复提交。${unwritten}`
    }
  }
  mark("decision")
  await scope();stop.throwIfAborted()
  const age=Math.max(...members.map(m=>m.clock.finish()))
  return `${names.length} 项分别取得独立生效回执，且各自两次读回相符。最早证据年龄上界 ${age} ms。不代表跨应用原子提交。${unwritten}`
}

export class Verification {
  #pending=new WeakMap();#baseline=new WeakMap();#active=new WeakMap();#now
  constructor(ctx,registry,now=()=>performance.now()){this.ctx=ctx;this.registry=registry;this.#now=now}
  #failures=new WeakMap()
  lastFailure(agent,workspace){
    const entry=this.#failures.get(agent)
    if(!entry)return null
    if(entry.scope!==fingerprint([workspace,agent.id])||this.#now()>=entry.expires){
      this.#failures.delete(agent);return null
    }
    return {code:entry.code,stage:entry.stage}
  }
  describe(agent){
    if(this.#active.has(agent))return "正在核对结果"
    const q=this.#pending.get(agent)
    return q&&!q.lifetime.aborted&&q.expires>this.#now()?"有一项待选择的核验结果":""
  }
  revoke(agent){
    this.#active.get(agent)?.abort();this.#active.delete(agent)
    this.#pending.delete(agent);this.#baseline.delete(agent)
    this.#failures.delete(agent)
  }
  // Preflight and reads share one deadline. Never forward a workspace or abort message.
  async preflight(agent,signal,deadline){
    const stop=AbortSignal.any([signal,deadline])
    try{
      const id=agent.id
      const address=await bounded(stop,()=>this.ctx.workspaceFiles.scopeOf(id,stop))
      stop.throwIfAborted()
      requireCheck("binding-mismatch",address?.sessionId===id&&id===agent.id&&address.workspaceRoot,"请重新选择当前会话的工作区。")
      return address.workspaceRoot
    }catch(e){throw verificationError(describeFailure(e,deadline,null,stop))}
  }
  help(agent){
    const web=!!this.ctx?.tools?.get("browser_evaluate",agent)
    const names=this.registry.verificationNames()
    return ["只读核验，不执行或重发。",
      web?"受控网页：/pulse verify dom 记录键 实例 角色 目标状态。只核对当前可见值。":"当前宿主无受控浏览器接口，网页核验不可用。",
      names.length?`可查业务回执：${names.join("、")}。输入 /pulse verify api ${names[0]}。需要远端顺序证明时追加 ordered；不支持时将停止。`+(web?"来源已配置网页地址时可追加 dom 核对受控网页。":""):"目前没有支持独立业务回执的适配器。",
      ...(names.length>=2?["跨应用核对：/pulse verify batch 来源一,来源二。需 2–4 个来源分别提供同一批次的有序步骤。"]:[]),
      "核验中断会显示 [verify:原因码]；可用 pulse_sense list 查看最近的原因和阶段。超时不代表操作失败，请勿重复提交。",
      "只在明确无在途修改且普通赋值达标时可选择采用现状。/pulse stop 可撤销核验与未使用的选择。"].join("\n")
  }
  async command(raw,agent,workspace,signal){
    const deadline=AbortSignal.timeout(2500)
    if(raw==="verify"){
      if(!workspace)await this.preflight(agent,signal,deadline)
      return this.help(agent)
    }
    const choice=/^verify (adopt|decline) ([0-9a-f]{12})$/.exec(raw)
    const previous=choice?this.#pending.get(agent):null
    if(!choice&&/^verify (adopt|decline)( |$)/.test(raw))throw Error("请复制完整的选择命令。当前有效选择仍可使用。")
    if(choice&&(!previous||previous.id!==choice[2]))throw Error("选择码不匹配或已用过。其他有效选择仍可使用。")
    const api=/^verify api ([a-z][a-z0-9-]{0,31})( dom)?( ordered)?$/.exec(previous?.raw??raw)
    const names=parseBatch(raw)
    const dom=/^verify dom (\S+) (\S+) (\S+) (\S+)$/.exec(raw)
    if(!names&&!api&&(!dom||!stable.safeParse(dom[1]).success||!dom.slice(2).every(v=>token.safeParse(v).success)))
      throw Error("核验参数不正确。输入 /pulse verify 查看用法。当前有效选择仍可使用。")
    const baseline=this.#baseline.get(agent)
    this.revoke(agent)
    const controller=new AbortController();this.#active.set(agent,controller)
    const session=agent.id
    let sourceLife,stage="bind"
    let stop=AbortSignal.any([signal,controller.signal,deadline])
    const scope=async()=>{
      const place=await bounded(stop,()=>this.ctx.workspaceFiles.scopeOf(session,stop));stop.throwIfAborted()
      if(workspace===undefined)workspace=place?.workspaceRoot
      requireCheck("binding-mismatch",workspace&&place?.sessionId===session&&agent.id===session&&place.workspaceRoot===workspace,"会话或工作区已切换，请重新选择工作区。")
    }
    try{
      await scope()
      const mark=phase=>{stage=phase}
      if(names){
        const available=this.registry.verificationNames()
        requireCheck("verification-unavailable",names.every(name=>available.includes(name)),"批次中有来源不可用。输入 /pulse verify 查看可用来源。")
        const lives=names.map(name=>this.registry.verificationSignal(name))
        sourceLife=AbortSignal.any(lives)
        stop=AbortSignal.any([stop,sourceLife])
        const bind=async name=>{
          const reader=await this.registry.bind(name,agent,workspace,stop,undefined,true)
          requireCheck("binding-mismatch",reader.lifetime===lives[names.indexOf(name)],"应用来源已切换，请从头核对。")
          return reader
        }
        return await checkBatch(names,bind,{scope,stop,now:this.#now,mark})
      }
      if(choice){
        requireCheck("binding-mismatch",previous.workspace===workspace&&previous.session===session&&!previous.lifetime.aborted&&this.#now()<previous.expires,expired)
        if(choice[1]==="decline")return "已拒绝采用现状。先前的应用操作不会因此撤销。"
        raw=previous.raw
      }
      if(api)requireCheck("verification-unavailable",this.registry.verificationNames().includes(api[1]),"该来源不可用或不支持独立回执。输入 /pulse verify 查看可用来源。")
      if(dom||api?.[2])requireCheck("verification-unavailable",this.ctx?.tools?.get("browser_evaluate",agent),"当前宿主没有受控浏览器接口。请开启浏览器插件后重新运行核验命令。")
      if(api){
        sourceLife=this.registry.verificationSignal(api[1])
        stop=AbortSignal.any([stop,sourceLife])
      }
      const app=api?await this.registry.bind(api[1],agent,workspace,stop,undefined,true):null
      if(app)requireCheck("binding-mismatch",app.lifetime===sourceLife,"应用来源已切换，请从头核对。")
      const p=app?plan.parse(app.verification):{target:target.parse({key:dom[1],instance:dom[2],role:dom[3]}),wanted:token.parse(dom[4])}
      requireCheck("ordered-evidence",!p.streamId||p.clock==="remote","来源代次只适用于远端核验，请检查适配器。")
      if(api?.[3])requireCheck("ordered-evidence",p.streamId,"此来源不支持远端顺序核验，未查询记录或回执。请向应用提供方确认支持情况。")
      if(api?.[2])requireCheck("binding-mismatch",p.origin,"此适配器没有配置网页来源。若只需核对应用回执，请去掉 dom 后重新核验。")
      const web=(dom||api?.[2])?await domSource(this.ctx,agent,stop,true):null
      if(web&&app){
        requireCheck("binding-mismatch",p.origin&&/^https?:[/][/]/.test(p.origin)&&web.origin===p.origin&&web.source===app.binding.instance&&
          web.binding.version===app.binding.version&&web.binding.context===app.binding.context,"网页来源、应用实例或版本不符。请核对网页和应用来源。")
      }
      const context=fingerprint([workspace,session,raw,app?.binding,web?.binding,p])
      if(previous)requireCheck("binding-mismatch",context===previous.context&&app.lifetime===previous.lifetime,expired)
      const match=baseline&&baseline.context===context&&baseline.lifetime===app?.lifetime&&this.#now()<baseline.expires
      const clock=auditClock(this.#now,p.streamId,previous?.cursor??(match?baseline.cursor:null))
      const {first,proof,result}=await readCycle({app,web,p,scope,stop,now:this.#now,clock,mark})
      stop.throwIfAborted()
      const oldest=clock.finish(),order=p.streamId?"三次响应顺序已核对。":p.clock==="remote"?"兼容核验：未检查服务代次与响应序号。":""
      const suffix=`${order}最早证据年龄上界 ${oldest} ms。${unwritten}`
      if(!app)return (first.state===p.wanted?"两次网页读数均符合目标。":"网页当前未达到目标。")+"网页不能证明原操作的归属。"+suffix
      stage="decision"
      const stamp=fingerprint([context,first,proof.state,proof.owner])
      if(previous){
        requireCheck("binding-mismatch",this.#now()<previous.expires&&previous.stamp===stamp&&result.status==="offer",expired)
        this.#baseline.set(agent,{context,stamp,cursor:clock.cursor(),lifetime:app.lifetime,expires:this.#now()+60000})
        return `已采用当前值 ${first.state}（版本 ${first.revision}）作为下一次核对基准，60 秒内有效。仅供下一次只读比对。旧动作仍未获证明，不会继续执行或补发。`+suffix
      }
      if(match&&this.#now()<baseline.expires&&stamp===baseline.stamp&&result.status==="offer")
        return "与刚才采用的基准一致，旧操作归属仍未证明。"+suffix
      if(result.status!=="offer")return result.message+suffix
      const id=randomUUID().replaceAll("-","").slice(0,12)
      this.#pending.set(agent,{id,workspace,session,context,raw,stamp,cursor:clock.cursor(),lifetime:app.lifetime,expires:this.#now()+30000})
      return `${result.message}记录 ${p.target.key} · ${p.before} → ${first.state}，版本 ${first.revision}。${suffix}\n`+
        `30 秒内仅选一次：/pulse verify adopt ${id} 重新核对并采用现状；/pulse verify decline ${id} 拒绝。`
    }catch(e){
      const {code,message}=describeFailure(e,deadline,sourceLife,stop)
      if(workspace&&this.#active.get(agent)===controller&&agent.id===session&&!signal.aborted){
        this.#failures.set(agent,{code,stage,scope:fingerprint([workspace,session]),expires:this.#now()+60000})
      }
      throw verificationError({code,message})
    }finally{
      controller.abort();if(this.#active.get(agent)===controller)this.#active.delete(agent)
    }
  }
}
