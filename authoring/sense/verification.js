import {createHash,randomUUID} from "node:crypto"
import {z} from "zod"
import {boundedAge} from "./alignment.js"
import {bound,bounded,domSource,snapshot} from "./structured.js"

const token=z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/)
const stable=token.refine(k=>!k.startsWith("local:"))
const revision=z.number().int().nonnegative().safe()
const target=z.strictObject({key:stable,instance:token,role:token})
const base={operation:token,target,kind:z.enum(["set","increment"]),before:token,wanted:token,initialRevision:revision,epoch:revision}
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
const unavailable="来源不可用、读回超时或格式不符，无法确认。"
const unwritten="本次核验没有写入或重发操作。"
class Halt extends Error {}
function requireCheck(ok,reason=changed){if(!ok)throw new Halt(reason)}

// A registered producer owns the intent and the journal query. No tool argument can supply either.
function compare(p,a,row){
  requireCheck(a.operation===p.operation&&sameTarget(a.target,p.target)&&
    ["initialRevision","epoch","kind","before","wanted"].every(k=>a[k]===p[k]),"回执不属于这次操作。")
  requireCheck(a.owner===p.epoch,"持有代次已变，旧任务不能继续。")
  requireCheck(a.revision===row.revision&&a.observed===row.state&&a.revision>=p.initialRevision,"回执版本或内容与应用不一致。")
  const original=a.revision===p.initialRevision&&a.observed===p.before
  const matches=a.revision===p.initialRevision+1&&a.observed===p.wanted&&p.before!==p.wanted
  if(a.state==="applied"){
    requireCheck(matches&&a.changes===1,"生效回执与实际变化不一致。")
    return {status:"applied",message:"独立业务回执和两次应用读回相符，本次操作已生效。"}
  }
  if(a.state==="refused"){
    requireCheck(original&&a.changes===0,"拒绝回执与实际变化不一致。")
    return {status:"refused",message:"应用明确拒绝本次操作，读回仍为原值。"}
  }
  requireCheck(a.changes===null,"未决事件不能声明已确认的变更次数。")
  if(a.state==="pending")return {status:"pending",message:"旧请求仍在处理。稍后查原操作，不能重发。"}
  if(p.kind==="increment")return {status:"unknown",message:"当前计数不能证明累加事件，请查业务流水。"}
  if(a.state==="settled"&&matches)return {status:"offer",message:"没有在途请求，现值达到目标，但不能证明由谁写入。"}
  return {status:"unknown",message:"缺少可归属的结果或结算证据。保留未决，不能按现值重做。"}
}

function lookup(sample,expected){
  const rows=sample.items.filter(r=>r.key===expected.key)
  requireCheck(!sample.truncated&&rows.length===1&&sameTarget(rows[0],expected))
  return {state:rows[0].state,revision:sample.revision}
}

// Include time spent waiting on the other sources. A once-fresh first observation can expire.
function auditClock(now,streamId,prior){
  let sequence=prior?.sequence??-1
  let oldest=Infinity,remoteAt=prior?.remoteAt??-Infinity,sampleAt=-Infinity
  let offsetLow=-Infinity,offsetHigh=Infinity
  function observe(clock,start,remote,reply,challenge){
    if(reply!==undefined&&!challenge)throw new Halt("来源未声明远端顺序核验，请检查适配器。")
    requireCheck(remote===!!clock,"缺少声明的时钟依据，或时间域不一致。")
    const end=now();let age
    try{age=boundedAge(clock,start,end)}catch{throw new Halt("时钟校准无效或误差过大，请重新同步。")}
    if(clock){
      requireCheck(clock.remoteMs>=remoteAt,"来源时钟倒退，请重新同步。")
      if(challenge){
        requireCheck(reply?.challenge===challenge,"读回不属于本次查询，请重新核对。")
        requireCheck(reply.streamId===streamId,"服务已重启或来源代次已变，请从头核对。")
        requireCheck(reply.sequence>sequence,"读回序号重复或倒退，请重新核对。")
        requireCheck(clock.sampleMs>=remoteAt&&clock.remoteMs-clock.sampleMs<=clock.receivedMs-clock.sentMs,
          "读到较早的快照，请重新核对。")
        // A fresh observation must fit after the request left this host.
        offsetHigh=Math.min(offsetHigh,clock.sampleMs-clock.sentMs)
        sequence=reply.sequence
      }
      requireCheck(clock.sampleMs>=sampleAt,"来源时钟倒退，请重新同步。")
      // All three samples must admit one common offset, even after a forward clock jump.
      offsetLow=Math.max(offsetLow,clock.remoteMs-clock.receivedMs)
      offsetHigh=Math.min(offsetHigh,clock.remoteMs-clock.sentMs)
      requireCheck(offsetLow<=offsetHigh,"来源时钟校准区间不一致，请重新同步。")
      remoteAt=clock.remoteMs;sampleAt=clock.sampleMs
    }
    oldest=Math.min(oldest,end-age.oldestMs)
    requireCheck(end-oldest<350,"最早的证据已过期，请重新核对。")
  }
  return {observe,cursor:()=>streamId?{sequence,remoteAt}:null,finish(){
    const age=Math.ceil(now()-oldest);requireCheck(age>=0&&age<350,"最早的证据已过期，请重新核对。")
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
const seal=z.strictObject({binding:snapshot.shape.binding,owner:revision,revision,unchanged:z.literal(true)})

export class Verification {
  #pending=new WeakMap();#baseline=new WeakMap();#active=new WeakMap();#now
  constructor(ctx,registry,now=()=>performance.now()){this.ctx=ctx;this.registry=registry;this.#now=now}
  describe(agent){
    if(this.#active.has(agent))return "正在核对结果"
    const q=this.#pending.get(agent)
    return q&&!q.lifetime.aborted&&q.expires>this.#now()?"有一项待选择的核验结果":""
  }
  revoke(agent){
    this.#active.get(agent)?.abort();this.#active.delete(agent)
    this.#pending.delete(agent);this.#baseline.delete(agent)
  }
  help(agent){
    const web=!!this.ctx?.tools?.get("browser_evaluate",agent)
    const names=this.registry.verificationNames()
    return ["只读核验，不执行或重发。",
      web?"受控网页：/pulse verify dom 记录键 实例 角色 目标状态。只核对当前可见值。":"当前宿主无受控浏览器接口，网页核验不可用。",
      names.length?`可查业务回执：${names.join("、")}。输入 /pulse verify api ${names[0]}。需要远端顺序证明时追加 ordered；不支持时将停止。`+(web?"来源已配置网页地址时可追加 dom 核对受控网页。":""):"目前没有支持独立业务回执的适配器。",
      "只在明确无在途修改且普通赋值达标时可选择采用现状。/pulse stop 可撤销核验与未使用的选择。"].join("\n")
  }
  async command(raw,agent,workspace,signal){
    if(raw==="verify")return this.help(agent)
    const choice=/^verify (adopt|decline) ([0-9a-f]{12})$/.exec(raw)
    const previous=choice?this.#pending.get(agent):null
    if(!choice&&/^verify (adopt|decline)( |$)/.test(raw))throw Error("请复制完整的选择命令。当前有效选择仍可使用。")
    if(choice&&(!previous||previous.id!==choice[2]))throw Error("选择码不匹配或已用过。其他有效选择仍可使用。")
    const api=/^verify api ([a-z][a-z0-9-]{0,31})( dom)?( ordered)?$/.exec(previous?.raw??raw)
    const dom=/^verify dom (\S+) (\S+) (\S+) (\S+)$/.exec(raw)
    if(!api&&(!dom||!stable.safeParse(dom[1]).success||!dom.slice(2).every(v=>token.safeParse(v).success)))
      throw Error("核验参数不正确。输入 /pulse verify 查看用法。当前有效选择仍可使用。")
    const baseline=this.#baseline.get(agent)
    this.revoke(agent)
    signal.throwIfAborted()
    if(choice){
      if(previous.workspace!==workspace||previous.session!==agent.id||previous.lifetime.aborted||this.#now()>=previous.expires)throw Error(expired)
      if(choice[1]==="decline")return "已拒绝采用现状。先前的应用操作不会因此撤销。"
      raw=previous.raw
    }
    const controller=new AbortController();this.#active.set(agent,controller)
    const session=agent.id,deadline=AbortSignal.timeout(2500)
    let window,sourceLife
    let stop=AbortSignal.any([signal,controller.signal,deadline])
    const scope=async()=>{
      const place=await bounded(stop,()=>this.ctx.workspaceFiles.scopeOf(session,stop));stop.throwIfAborted()
      requireCheck(place?.sessionId===session&&agent.id===session&&place.workspaceRoot===workspace,"会话或工作区已切换。")
    }
    try{
      await scope()
      if(api)requireCheck(this.registry.verificationNames().includes(api[1]),"该来源不可用或不支持独立回执。输入 /pulse verify 查看可用来源。")
      if(dom||api?.[2])requireCheck(this.ctx?.tools?.get("browser_evaluate",agent),"当前宿主没有受控浏览器接口。请开启浏览器插件后重新运行核验命令。")
      const app=api?await this.registry.bind(api[1],agent,workspace,stop,undefined,true):null
      if(app){sourceLife=app.lifetime;stop=AbortSignal.any([stop,sourceLife])}
      const p=app?plan.parse(app.verification):{target:target.parse({key:dom[1],instance:dom[2],role:dom[3]}),wanted:token.parse(dom[4])}
      requireCheck(!p.streamId||p.clock==="remote","来源代次只适用于远端核验，请检查适配器。")
      if(api?.[3])requireCheck(p.streamId,"此来源不支持远端顺序核验，未查询记录或回执。请向应用提供方确认支持情况。")
      if(api?.[2])requireCheck(p.origin,"此适配器没有配置网页来源。若只需核对应用回执，请去掉 dom 后重新核验。")
      const web=(dom||api?.[2])?await domSource(this.ctx,agent,stop,true):null
      if(web&&app){
        requireCheck(p.origin&&/^https?:[/][/]/.test(p.origin)&&web.origin===p.origin&&web.source===app.binding.instance&&
          web.binding.version===app.binding.version&&web.binding.context===app.binding.context,"网页来源、应用实例或版本不符。")
      }
      const context=fingerprint([workspace,session,raw,app?.binding,web?.binding,p])
      if(previous)requireCheck(context===previous.context&&app.lifetime===previous.lifetime,expired)
      const match=baseline&&baseline.context===context&&baseline.lifetime===app?.lifetime&&this.#now()<baseline.expires
      const clock=auditClock(this.#now,p.streamId,previous?.cursor??(match?baseline.cursor:null))
      if(app?.openReadWindow&&p.clock==="local"){
        await scope();const start=this.#now()
        window=await beginWindow(app,stop)
        clock.observe(undefined,start,false)
      }
      const read=async reader=>{
        await scope();const started=this.#now()
        const source=reader===app&&window?window:reader
        const challenge=reader===app&&p.streamId?randomUUID():undefined
        const args={signal:stop,text:false,...(challenge?{challenge}:{})}
        const sample=(reader===app?apiSnapshot:snapshot).parse(await bounded(stop,()=>source.read(args)))
        if(reader===app)requireCheck(sample.owner===p.epoch,"持有代次已变，旧任务不能继续。")
        clock.observe(sample.clock,started,reader===app&&p.clock==="remote",sample.evidence,challenge)
        requireCheck(bound(reader.binding,sample.binding))
        return lookup(sample,p.target)
      }
      const first=await read(app??web)
      const equal=other=>requireCheck(other.revision===first.revision&&other.state===first.state,"两次读回或不同来源的状态、版本不一致。")
      if(app&&web)equal(await read(web))
      let proof
      if(app){
        await scope();const challenge=randomUUID(),started=this.#now()
        proof=witness.parse(await bounded(stop,()=>app.resolveOperation({challenge,signal:stop})))
        clock.observe(proof.clock,started,p.clock==="remote",proof.evidence,p.streamId?challenge:undefined)
        requireCheck(proof.challenge===challenge&&bound(app.binding,proof.binding),"不是当前查询的回执或应用已切换。")
        if(web)equal(await read(web))
      }
      equal(await read(app??web));await scope()
      if(window){
        const verdict=seal.safeParse(await bounded(stop,window.close))
        requireCheck(verdict.success&&bound(app.binding,verdict.data.binding)&&verdict.data.owner===p.epoch&&
          verdict.data.revision===first.revision,"只读期间来源、版本或内容已变，或无法完成复核。请重新核对。")
        await scope()
      }
      stop.throwIfAborted()
      const oldest=clock.finish(),order=p.streamId?"三次响应顺序已核对。":p.clock==="remote"?"兼容核验：未检查服务代次与响应序号。":""
      const suffix=`${order}最早证据年龄上界 ${oldest} ms。${unwritten}`
      if(!app)return (first.state===p.wanted?"两次网页读数均符合目标。":"网页当前未达到目标。")+"网页不能证明原操作的归属。"+suffix
      const result=compare(p,proof,first)
      const stamp=fingerprint([context,first,proof.state,proof.owner])
      if(previous){
        requireCheck(this.#now()<previous.expires&&previous.stamp===stamp&&result.status==="offer",expired)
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
      const reason=deadline.aborted?"核验超过 2.5 秒，请检查来源后重新核对。":
        sourceLife?.aborted?"应用来源已撤销，核验已取消。请先恢复来源再核对。":
        stop.aborted?"核验已取消。原操作的结果尚未确认，请勿据此重发。":e instanceof Halt?e.message:unavailable
      throw Error(reason+unwritten)
    }finally{
      // Starting cleanup is unconditional, even when the deadline or the reader lifetime ended.
      if(window)void window.close().catch(()=>{})
      controller.abort();if(this.#active.get(agent)===controller)this.#active.delete(agent)
    }
  }
}
