import {hostAt} from "./host.mjs"
import {fork} from "node:child_process"
import {DatabaseSync} from "node:sqlite"
import {once} from "node:events"
import {readFile} from "node:fs/promises"
import {resolve,basename} from "node:path"
import assert from "node:assert/strict"
const load=async name=>JSON.parse(await readFile(name,"utf8"))
const config=await load(new URL("./cases.json",import.meta.url))
const edition=(await load("package.json")).version
const current=config.versions.indexOf(edition);assert.ok(current>=0)
const scratch=resolve("..");assert.match(basename(scratch),/^pulse55-[a-zA-Z0-9_-]+$/)
const db=new DatabaseSync("../fixture.sqlite")
db.exec("PRAGMA journal_mode=WAL;CREATE TABLE current(state,revision,owner);CREATE TABLE journal(operation PRIMARY KEY,observed,revision,owner,state,changes)")
const row=()=>({...db.prepare("SELECT * FROM current").get()}),proof=()=>({...db.prepare("SELECT * FROM journal").get()})
let app,exit,epoch=0,host
const waitEvent=(child,event)=>once(child,event,{signal:AbortSignal.timeout(4500)})
async function close(){
  if(!app)return
  if(app.connected)app.send(null)
  try{await Promise.race([exit,waitEvent(app,"exit")])}finally{if(app.exitCode===null)app.kill();await exit;app=null}
}
async function boot(){
  await close();epoch++
  app=fork(new URL("./reader.mjs",import.meta.url),["privateBoot"+epoch],{windowsHide:true,execArgv:["--no-warnings"],stdio:["ignore","ignore","inherit","ipc"]})
  exit=once(app,"exit");assert.equal((await waitEvent(app,"message"))[0],"ready")
}
const labels=[["baseline",/基准一致/],["adopted",/已采用/],["offer",/verify adopt/],["refused",/明确拒绝/],["pending",/仍在处理/],["unknown",/未决/],["applied",/已生效/]]
const trim=n=>Math.round(n*1000)/1000
async function run(id,seed,shift){
  const startup=epoch,at=performance.now(),events=[],seen=new Set(),orders=[]
  const target={key:"privateKey",instance:"privateItem",role:"row"},binding={instance:"privateSource",version:"v1",context:"privateSite"}
  const intent={operation:"privateOp"+seed,target,kind:"set",before:"Draft",wanted:"Ready",epoch:7,initialRevision:seed}
  const state=id==="refused"?"refused":id==="pending"?"pending":id==="unknown"?"unknown":["adopt","small","jumpAdopt","jumpBase"].includes(id)?"settled":"applied"
  const [value,revision,changes]=state==="refused"?["Draft",seed,0]:["Ready",seed+1,state==="applied"?1:null]
  db.exec("BEGIN; DELETE FROM current; DELETE FROM journal")
  db.prepare("INSERT INTO current VALUES (?,?,?)").run(value,revision,7)
  db.prepare("INSERT INTO journal VALUES (?,?,?,?,?,?)").run(intent.operation,value,revision,7,state,changes);db.exec("COMMIT")
  const initial=row(),original=proof()
  let turn=0,step=0,first,detach,stop
  const startBoot=epoch
  async function request(type,{challenge,signal}){
    step++;signal.throwIfAborted();assert.ok(challenge&&!seen.has(challenge));seen.add(challenge)
    if(step===1)first=challenge
    if(id==="reboot"&&step===2)await boot()
    const delta=(id==="jumpAdopt"&&turn>=2||id==="jumpBase"&&turn>=3||id==="clock"&&step>=2)?shift:id==="small"&&turn>=2?1:0
    const stride=id==="skips"?7:1,offset=seed*9+delta
    const reply=waitEvent(app,"message"),sentMs=performance.now()
    app.send({type,challenge,operation:intent.operation,stride,offset});const [r]=await reply,receivedMs=performance.now()
    const {row:record,remoteMs}=r,sampleMs=r.sampleMs-(id==="early"&&step===1?150:0)
    const evidence={streamId:r.streamId,sequence:r.sequence-(id==="replay"&&step===2?1:0),challenge:id==="oldRead"&&step===3?first:r.challenge}
    const clock={sentMs,receivedMs,remoteMs,sampleMs}
    const spec={owner:record.owner,revision:record.revision,binding,clock,evidence}
    if(id==="dropped"&&step===2)delete spec.evidence
    const event={turn,step,type,delta,boot:epoch-startBoot,seq:evidence.sequence,linked:evidence.challenge===challenge,attached:!!spec.evidence,
      low:trim(remoteMs-receivedMs),high:trim(sampleMs-sentMs),rtt:trim(receivedMs-sentMs),owner:record.owner,revision:record.revision}
    events.push(event)
    if(type==="receipt"){
      if(id==="noise")throw Error("privateMarker 时钟 来源 challenge 回执版本")
      if(id==="owner")db.exec("UPDATE current SET owner=8")
      if(id==="bounce")db.exec("UPDATE current SET state='Other',revision=revision+1; UPDATE current SET state='Ready',revision=revision+1")
      if(id==="detach")detach()
      if(id==="cancel")await host.command("stop")
      if(id==="deadline")return new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(Error("privateMarker")),{once:true}))
      const p={...intent,...spec,...record,challenge:r.challenge}
      if(id==="operation")p.operation="privateDifferent"
      if(id==="count")p.changes=0
      if(id==="context")p.binding={...binding,context:"privateOther"}
      return p
    }
    const items=[{...target,state:record.state}]
    if(id==="duplicate")items.push({...items[0]})
    return {...spec,items:id==="bad"?null:items}
  }
  detach=host.ctx.get("pulseObservations").registerReader({name:"fixture",verification:true,open:async()=>{
    turn++;step=0
    return {binding,verification:{...intent,clock:"remote",...(id==="noOrder"?{}:{streamId:"privateBoot"+epoch})},
      read:o=>request("snapshot",o),resolveOperation:o=>request("receipt",o)}
  }})
  try{
    const verify="verify api fixture ordered"
    async function check(raw){
      const answer=await host.command(raw),text=answer.text
      const result=answer.kind==="error"?"error":labels.find(([,regex])=>regex.test(text))?.[0]??"unexpected"
      orders.push(result)
      const code=text.startsWith("[verify:")?text.slice(8,text.indexOf("]")):null
      if(result==="error")assert.doesNotMatch(text,/private|[0-9a-f]{12}|verify adopt/i)
      const stats=await host.tool("pulse_sense",{action:"list"}),diag=stats.lastVerificationFailure??null
      if(diag)assert.deepEqual(Object.keys(diag).sort(),["code","stage"])
      assert.doesNotMatch(JSON.stringify(diag),/private|[0-9a-f]{12}/i)
      return {result,code,diag,choice:text.match(/verify adopt [0-9a-f]{12}/)?.[0]}
    }
    let answer=await check(verify)
    if(state==="settled"){
      assert.equal(answer.result,"offer");const choice=answer.choice
      answer=await check(choice)
      if(answer.result==="adopted"&&id!=="jumpAdopt")answer=await check(verify)
      assert.equal((await host.command(choice)).kind,"error")
    }
    const {result,code,diag}=answer
    await host.command("stop");const cleared=(await host.tool("pulse_sense",{action:"list"})).lastVerificationFailure==null
    assert.ok(cleared);assert.deepEqual(proof(),original)
    const final=row();assert.deepEqual(final,{...initial,owner:id==="owner"?8:7,revision:initial.revision+(id==="bounce"?2:0)})
    return {id,seed,result,code,diag,orders,events,requests:seen.size,cleared,redacted:true,ledgerStable:true,elapsed:trim(performance.now()-at),bootChanges:epoch-startup}
  }finally{detach()}
}
try{
  host=await hostAt(resolve(scratch,"host"));await boot();const rows=[]
  const help=await host.command("verify");assert.match(help.text,/只读核验/)
  for(const [i,seed]of config.seeds.entries()){
    for(const [id]of config.cases)rows.push(await run(id,seed,config.jumps[i]))
  }
  console.log(JSON.stringify({edition,processes:epoch,rows}))
}finally{await close();if(host)await host.close();db.close()}
