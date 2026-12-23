import {fork} from "node:child_process"
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {join,dirname,basename} from "node:path"
import {fileURLToPath} from "node:url"
import {tmpdir} from "node:os"
import {once} from "node:events"
import {createHash} from "node:crypto"
import {gzipSync} from "node:zlib"
import {DatabaseSync} from "node:sqlite"
import assert from "node:assert/strict"
import {gateway} from "./wire.mjs"
const bounded=async(p,timeout,message)=>{let timer;try{return await Promise.race([p,new Promise((_,no)=>{timer=setTimeout(()=>no(Error(message)),timeout)})])}finally{clearTimeout(timer)}}

function role(dir,name){
  const p=fork(fileURLToPath(new URL(name+".mjs",import.meta.url)),[],{cwd:dir,windowsHide:true,execArgv:["--no-warnings"],stdio:["ignore","ignore","inherit","ipc"],timeout:65000})
  const ready=Promise.withResolvers(),wait=new Map();let serial=0;const closed=once(p,"close")
  p.on("message",m=>{
    if(m.boot){ready.resolve(m.pid);return}
    const task=wait.get(m.seq);if(!task)return;wait.delete(m.seq)
    if(m.error)task.reject(Error(m.error));else task.resolve(m.value)
  })
  p.once("exit",(code,signal)=>{
    const error=Error(`${name} exit ${code} ${signal}`);ready.reject(error);for(const req of wait.values())req.reject(error)
  })
  const call=async(action,rest={})=>{
    const seq=++serial,task=Promise.withResolvers();wait.set(seq,task);p.send({seq,args:{action,...rest}})
    return bounded(task.promise,9000,name+":"+action)
  }
  const stop=async(hard=false)=>{
    if(p.exitCode===null&&p.signalCode===null){
      if(hard)p.kill("SIGKILL")
      else try{await call("close")}catch{p.kill("SIGKILL")}
    }
    const [code,signal]=await bounded(closed,6000,"process close");if(hard)assert.ok(code!==0||signal)
    return {pid:p.pid,role:name,code,signal}
  }
  return {pid:p.pid,ready:bounded(ready.promise,17000,"boot "+name),call,stop}
}
function fixture(seed,skip){
  const a=40+seed%17,m=1+seed%5,job="job"+seed,initial=[a,0,0,0,0,0,0,0],values=initial.slice(),steps=[]
  for(let i=1;i<=8;i++){
    if(i===1){values[0]-=m;values[1]+=m}
    if(i===2||i===8)values[2]++
    if(!skip&&i===3)values[3]=m
    if(!skip&&i===4)values[4]=1
    if(i===5){values[1]=0;values[5]=m}
    if(i===6||i===7){values[i-1]=0;values[i]=m}
    steps.push({key:job+"_"+i,after:values.slice()})
  }
  return {workspace:"warehouse",job,instance:"client"+seed,amount:m,revision:1,skip,initial,plan:steps}
}
function snapshot(dir){
  const rows={}
  for(const [file,tables] of [["local",["task","draft","intents","leases"]],["service",["control","items","ledger","business"]]]){
    const db=new DatabaseSync(join(dir,file+".sqlite"),{readOnly:true})
    try{assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");for(const table of tables)rows[table]=db.prepare("SELECT * FROM "+table+" ORDER BY rowid").all()}
    finally{db.close()}
  }return rows
}
async function live(seed,mode){
  const dir=await mkdtemp(join(tmpdir(),"pulse46-run-"));let link;const prev=role(dir,"host"),fresh=role(dir,"host"),ctrl=role(dir,"controller"),svc=role(dir,"service"),actors=[prev,fresh,ctrl,svc]
  try{
    await Promise.all(actors.map(t=>t.ready));link=await gateway(await svc.call("port"))
    const spec=fixture(seed,false);await prev.call("connect",{port:link.port});await prev.call("init",{spec});await svc.call("seed",{spec,ttl:{receipt:60,dedup:180}})
    assert.equal(await prev.call("discover"),0);assert.equal(await prev.call("claim"),"won");assert.equal((await prev.call("install")).fence,1)
    const {address}=await prev.call("inspect");const code=await ctrl.call("grant",{address});assert.equal(await prev.call("draft",{address,fresh:await ctrl.call("consume",{code,address})}),"drafted")
    await fresh.call("connect",{port:link.port});assert.equal(await fresh.call("discover"),1)
    if(mode!=="success")link.arm(mode);const ack=await fresh.call("claim");assert.equal(ack,mode==="success"?"won":"unconfirmed")
    const before=snapshot(dir);assert.equal(before.task[0].fence,1);assert.equal(before.control[0].fence,mode==="drop"?1:2)
    assert.equal(await fresh.call("draft",{fresh:true}),"fenced")
    // The old session remains alive and tries its pre-approved, unsent request in the handover window.
    const answer=await prev.call("deliver");assert.equal(answer.status,mode==="drop"?"applied":"fenced")
    const recovered=await fresh.call("install");assert.equal(recovered?.fence??recovered,mode==="drop"?"unconfirmed":2)
    const next=mode==="drop"?await prev.call("inspect"):await fresh.call("inspect");assert.equal(next.result,mode==="drop"?"confirm":"unknown")
    const db=snapshot(dir);assert.equal(db.business.length,mode==="drop"?1:0);assert.equal(db.intents.length,1)
    return {mode,seed,local:before.task[0].fence,server:before.control[0].fence,ack,oldAnswer:answer.status,confirmed:recovered.fence===2,writes:db.business.length,next:next.result}
  }finally{
    const done=await Promise.allSettled(actors.map(t=>t.stop(false)));await link?.close();assert.equal(dirname(dir),tmpdir());assert.match(basename(dir),/^pulse46-run-[a-zA-Z0-9]{6}$/)
    await rm(dir,{recursive:true,force:true,maxRetries:5});assert.ok(done.every(t=>t.status==="fulfilled"))
  }
}
const rows=[];for(const mode of ["drop","cut","success"])for(let j=0;j<4;j++)rows.push(await live(46801+j,mode))
if(process.argv[2]==="record")await writeFile("handover.json",JSON.stringify(rows,null,1)+"\n",{flag:"wx"});else assert.deepEqual(rows,JSON.parse(await readFile("handover.json")))
console.log(rows.length,"live sessions",rows.filter(v=>v.oldAnswer==="fenced").length,"fenced",rows.filter(v=>!v.confirmed).length,"not transferred")
