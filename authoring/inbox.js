import {createHash,randomUUID} from "node:crypto"
import {setTimeout as delay} from "node:timers/promises"
import {lstatSync} from "node:fs"
import {isAbsolute,join} from "node:path"
import {bounded} from "./sense/structured.js"
import {processClock} from "./sense/process-clock.js"

export const inboxName="local-inbox"
const key32=/^[0-9a-f]{32}$/, key64=/^[0-9a-f]{64}$/
const hash=text=>createHash("sha256").update(text,"utf8").digest("hex")
const bucketOf=(agent,workspace)=>hash(JSON.stringify(["pulse/inbox/1",agent.id,workspace]))
const newKey=()=>randomUUID().replaceAll("-","")
const sameOwner=(a,b)=>a&&b&&a.pid===b.pid&&a.birth===b.birth&&a.window===b.window
const controlId=/^[a-zA-Z0-9_.:-]{1,120}$/
function ensure(value){if(!value)throw Error("本机收件箱的原操作或数据未能核对。")}
const supported=()=>{
  const [major,minor]=process.versions.node.split(".").map(Number)
  return process.platform==="win32"&&(major>22||major===22&&minor>=13)&&!!process.env.LOCALAPPDATA
}
let SQLite
async function loadReader(){
  if(!supported())throw Error("本机收件箱需要 Windows 和 Node.js 22.13 或更新的内置 SQLite 支持。")
  if(!SQLite)SQLite=(await import("node:sqlite")).DatabaseSync
  ensure(typeof SQLite==="function")
}

// A connection is never shared with the writer or another observation. No
// statement in this reader creates a database, modifies a task or posts an event.
function inspectStore(bucket,instance,select){
  const account=process.env.LOCALAPPDATA
  ensure(isAbsolute(account)&&/^[A-Za-z]:/.test(account)&&key64.test(bucket))
  const local=join(account,"DSH-Pulse"),dir=join(local,"Inbox-v1"),path=join(dir,bucket+".sqlite")
  for(const folder of [local,dir]){const entry=lstatSync(folder);ensure(entry.isDirectory()&&!entry.isSymbolicLink())}
  const file=lstatSync(path,{bigint:true});ensure(file.isFile()&&!file.isSymbolicLink()&&file.nlink===1n)
  const db=new SQLite(path,{readOnly:true,allowExtension:false})
  try{
    db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=45; BEGIN")
    const meta=db.prepare("SELECT bucket,instance,v FROM inbox_meta WHERE id=1").get()
    ensure(meta&&meta.v===1&&meta.bucket===bucket&&key32.test(meta.instance)&&(!instance||instance===meta.instance))
    const result=select(db,meta.instance)
    const current=lstatSync(path,{bigint:true})
    ensure(file.dev===current.dev&&file.ino===current.ino&&current.isFile()&&!current.isSymbolicLink())
    return result
  }finally{db.close()}
}
function operationRecord(db,op){
  const rec=db.prepare("SELECT op,pid,birth,hwnd,control,link,epoch,refkey FROM intents WHERE op=?").get(op)
  ensure(rec&&rec.op===op&&key64.test(rec.link)&&Number.isSafeInteger(rec.epoch))
  return {operation:op,owner:{pid:rec.pid,birth:rec.birth,window:rec.hwnd},control:rec.control,link:rec.link,epoch:rec.epoch,refkey:rec.refkey}
}
function verifyOrigin(db,intent){
  const now=operationRecord(db,intent.operation)
  ensure(sameOwner(now.owner,intent.owner)&&now.control===intent.control&&now.epoch===intent.epoch&&now.link===intent.link&&now.refkey===intent.refkey)
}
function readPosting(db,intent,challenge){
  verifyOrigin(db,intent)
  const event=db.prepare("SELECT op,link,epoch,result,observed,revision,changes,proof,reason,? AS challenge FROM postings WHERE op=?").get(challenge,intent.operation)
  if(!event)return null
  ensure(event.op===intent.operation&&event.link===intent.link&&event.epoch===intent.epoch&&event.challenge===challenge)
  const applied=event.result==="applied"&&event.reason==="created"&&event.revision===1&&event.changes===1&&event.observed==="registered"&&key64.test(event.proof)
  const refused=event.result==="refused"&&["duplicate","expired","edited","closed","cancelled","interrupted","failed"].includes(event.reason)&&event.revision===0&&event.changes===0&&event.observed==="draft"&&event.proof===""
  ensure(applied||refused);return event
}
function readTask(db,intent){
  verifyOrigin(db,intent)
  const row=db.prepare("SELECT refkey,body,body_hash FROM tasks WHERE op=?").get(intent.operation)
  if(!row)return {state:"draft",revision:0,proof:""}
  ensure(row.refkey===intent.refkey&&typeof row.body==="string"&&row.body.length>0&&row.body.length<=16384&&hash(row.body)===row.body_hash)
  // Registration is immutable. Marking a task complete is a separate transition.
  return {state:"registered",revision:1,proof:row.body_hash}
}

async function observer(service,{agent,workspace,signal,purpose,flow}){
  ensure(purpose==="verify"&&flow&&["prepare","confirm","resolve"].includes(flow.phase))
  await loadReader();signal.throwIfAborted()
  const bucket=bucketOf(agent,workspace),recorded=flow.phase==="resolve"
  let intent,instance,session
  if(recorded){
    ensure(typeof flow.operation==="string"&&key32.test(flow.operation))
    const waiting=service.live(agent,workspace)?.posting
    if(waiting?.operation===flow.operation)await Promise.race([waiting.done.promise,delay(420,null,{signal})])
    signal.throwIfAborted()
    intent=inspectStore(bucket,null,(db,id)=>{instance=id;return operationRecord(db,flow.operation)})
  }else{
    session=service.live(agent,workspace);ensure(session)
    const draft=await service.peek(session,signal);instance=session.instance
    ensure(flow.operation===null||flow.operation===draft.operation)
    intent={...draft,owner:session.owner,control:session.control,epoch:session.epoch}
  }
  const {operation,owner,control,epoch,link}=intent
  const binding={instance,version:"inbox-1",context:bucket}
  const target={key:"task-"+operation,instance:operation,role:"inbox-task"}
  const original={operation,target,kind:"set",before:"draft",wanted:"registered",initialRevision:0,epoch}
  let first,receipt
  return {binding,verification:{...original,clock:"local"},flowOrigin:{owner,control,operation,link,state:recorded?"recorded":"prepared"},
    inboxResult:()=>receipt?.reason??(service.live(agent,workspace)?"waiting":"reopen"),
    async read({signal:stop}){
      stop.throwIfAborted()
      let sample
      if(recorded){
        sample=inspectStore(bucket,instance,db=>readTask(db,intent))
        if(receipt)ensure(receipt.proof===sample.proof)
        if(first)ensure(first.proof===sample.proof)
        first=sample
      }else{
        ensure(service.live(agent,workspace)===session)
        const draft=await service.peek(session,stop)
        ensure(draft.operation===operation&&draft.link===link&&draft.state==="draft")
        inspectStore(bucket,instance,db=>{
          ensure(!db.prepare("SELECT op FROM intents WHERE op=? UNION ALL SELECT op FROM tasks WHERE op=? UNION ALL SELECT op FROM postings WHERE op=?").get(operation,operation,operation))
        })
        sample={state:draft.state,revision:0}
      }
      stop.throwIfAborted()
      return {binding,owner:epoch,revision:sample.revision,items:[{...target,state:sample.state}],truncated:false}
    },
    async resolveOperation({challenge,signal:stop}){
      stop.throwIfAborted();ensure(recorded&&first&&!receipt)
      receipt=inspectStore(bucket,instance,db=>readPosting(db,intent,challenge))
      stop.throwIfAborted()
      if(!receipt){
        // A reservation alone is never a posting. A previously interrupted
        // writer must first retire it in its own transaction on reopening.
        ensure(first.state==="draft"&&first.revision===0)
        return {...original,binding,challenge,owner:epoch,revision:first.revision,observed:first.state,changes:null,state:"pending"}
      }
      ensure(receipt.proof===first.proof)
      return {...original,binding,challenge:receipt.challenge,owner:receipt.epoch,revision:receipt.revision,observed:receipt.observed,changes:receipt.changes,state:receipt.result}
    }
  }
}

const hint="本机待办收件箱已打开。用 /pulse flow 刷新窗口，选择「Pulse · 本机待办收件箱」并读取控件。填写标题后，将「登记待办」设为末步「业务核验」。/pulse inbox close 关闭收件箱。"
const unavailable="无法连接收件箱。请检查本机待办窗口、Windows SQLite 和控件可用性。"
export function inboxSession(launch){
  let active
  function live(agent,workspace){
    return active?.ready&&!active.closing&&active.agent===agent&&active.workspace===workspace&&!active.life.signal.aborted?active:null
  }
  function fits(agent,workspace,owner,control){
    const writer=live(agent,workspace)
    return !!writer&&(!owner||sameOwner(owner,writer.owner)&&control===writer.control)
  }
  function cancel(rec,op){
    if(rec?.app&&!rec.closing)rec.app.send(op?{action:"withdraw",operation:op}:{action:"stop"})
  }
  function clear(rec){
    if(active===rec)active=null
    rec.timing?.close()
    rec.ready=false;rec.life.abort();rec.done.resolve()
  }
  function shutdown(rec){
    if(!rec||rec.closing)return
    rec.closing=true;rec.ready=false
    rec.timing?.close()
    if(rec.app){
      rec.app.send({action:"close"})
      const timer=setTimeout(()=>rec.life.abort(),2500);timer.unref?.()
      rec.done.promise.then(()=>clearTimeout(timer))
    }else rec.life.abort()
  }
  async function request(rec,action,params,signal){
    ensure(rec&&active===rec&&rec.app&&!rec.closing)
    const nonce=newKey(),wait=Promise.withResolvers()
    const stop=AbortSignal.any([rec.life.signal,signal,AbortSignal.timeout(action==="connect"?4500:1000)])
    rec.calls.set(nonce,wait)
    try{
      const result=await bounded(stop,()=>{rec.app.send({action,nonce,...params});return wait.promise})
      if(rec===active&&!rec.closing&&result.nonce===nonce&&result.ok===false&&["title","ref","person","date","note","format","save"].includes(result.issue))
        throw Object.assign(Error("未能核对本机待办字段。"),{inboxField:result.issue})
      ensure(rec===active&&!rec.closing&&result.ok===true&&result.nonce===nonce);return result
    }finally{rec.calls.delete(nonce)}
  }
  async function peek(rec,signal){
    const reply=await request(rec,"peek",{},signal)
    ensure(key32.test(reply.operation)&&key64.test(reply.link)&&reply.state==="draft")
    return {operation:reply.operation,link:reply.link,state:reply.state}
  }
  async function command(action,agent,workspace,signal){
    if(action==="inbox status"){
      if(live(agent,workspace))return "本会话的本机待办收件箱已打开，登记须单独核验。"
      return "此会话和工作区未打开待办收件箱。/pulse inbox 打开；同一原号可在连续任务中复核。"
    }
    if(action==="inbox close"){
      if(!active||active.agent!==agent)return "本会话没有打开待办收件箱。"
      if(!active.ready){shutdown(active);return "已取消打开收件箱。"}
      active.app.send({action:"ask-close"})
      return "已请求关闭收件箱。如有未保存的内容，请在本机窗口选择返回或放弃。保存过的草稿和已登记待办保留。"
    }
    if(action!=="inbox")throw Error("用法：/pulse inbox [status|close]。请在本机窗口填写，命令不接收内容。")
    if(live(agent,workspace))return hint
    if(active)throw Error("已有收件箱在启动、关闭或由其他会话使用。请先在原会话关闭。")
    const life=new AbortController(),done=Promise.withResolvers(),bucket=bucketOf(agent,workspace)
    const rec=active={life,done,agent,workspace,bucket,calls:new Map()}
    const abort=()=>shutdown(rec)
    signal.addEventListener("abort",abort,{once:true})
    try{
      signal.throwIfAborted();await loadReader();life.signal.throwIfAborted()
      rec.app=await launch("--dsh-inbox",msg=>{
        if(msg?.kind==="clock-reply"){rec.timing?.receive(msg);return}
        if(msg?.kind==="inbox-settled"&&active===rec&&msg.operation===rec.posting?.operation){rec.posting.done.resolve();return;}
        if(msg?.kind!=="inbox-reply"||active!==rec||typeof msg.nonce!=="string")return
        rec.calls.get(msg.nonce)?.resolve(msg)
      },life.signal)
      rec.app.finished.then(()=>clear(rec),()=>clear(rec))
      const result=await request(rec,"connect",{bucket},signal)
      const {owner,instance,control,epoch}=result
      ensure(Number.isSafeInteger(rec.app.pid)&&owner?.pid===rec.app.pid&&/^[0-9]{1,20}$/.test(owner.birth)&&/^-?[0-9]{1,20}$/.test(owner.window)&&
        controlId.test(control)&&key32.test(instance)&&Number.isSafeInteger(epoch)&&epoch>0)
      inspectStore(bucket,instance,()=>true)
      signal.throwIfAborted();life.signal.throwIfAborted();ensure(active===rec&&!rec.closing)
      Object.assign(rec,{owner,control,instance,epoch,ready:true})
      rec.timing=processClock(agent,workspace,life.signal,rec.app.send)
      return hint
    }catch{
      shutdown(rec);if(!rec.app)clear(rec)
      throw Error(supported()?unavailable:"本机收件箱需要 Windows 和 Node.js 22.13 或以上版本。")
    }finally{signal.removeEventListener("abort",abort)}
  }
  // A second verified read of the immutable intent precedes this reservation.
  // The application still needs the actual native button invocation and the
  // matching local dispatch record. No observer method can create a task.
  async function reserve(agent,workspace,requestData,result,stop){
    const rec=live(agent,workspace);ensure(rec&&fits(agent,workspace,requestData.owner,requestData.control))
    const {operation,link,seal}=result
    ensure(key32.test(operation)&&key64.test(link)&&key64.test(seal))
    const withdraw=()=>cancel(rec,operation)
    stop.throwIfAborted();stop.addEventListener("abort",withdraw,{once:true})
    try{
      rec.posting={operation,done:Promise.withResolvers()}
      const response=await request(rec,"reserve",{operation,link,seal},stop)
      ensure(response.operation===operation&&response.link===link)
      inspectStore(rec.bucket,rec.instance,db=>{
        const saved=operationRecord(db,operation)
        ensure(sameOwner(saved.owner,rec.owner)&&saved.control===rec.control&&saved.link===link&&saved.epoch===rec.epoch)
      })
      stop.throwIfAborted()
    }catch(e){stop.removeEventListener("abort",withdraw);withdraw();throw e}
  }
  const service={live,peek}
  return {command,reserve,
    reader:{name:inboxName,verification:true,flowReceipt:true,flowOnly:true,flowReady:fits,open:args=>observer(service,args)},
    clock(agent,workspace){return live(agent,workspace)?.timing?.at(agent,workspace)??null},
    describe(agent,workspace){return {source:inboxName,registered:true,available:supported(),active:!!live(agent,workspace),command:"/pulse inbox"}},
    stop(agent){if(active?.agent===agent)cancel(active)},
    close(agent){if(active?.agent===agent)shutdown(active)},
    async dispose(){const rec=active;if(rec){shutdown(rec);await rec.done.promise}}
  }
}
