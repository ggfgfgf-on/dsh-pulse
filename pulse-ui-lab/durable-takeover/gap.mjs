import assert from "node:assert/strict"
import {fork} from "node:child_process"
import {tmpdir} from "node:os"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {join,dirname,basename} from "node:path"
import {once} from "node:events"
import {fileURLToPath} from "node:url"
import {DatabaseSync} from "node:sqlite"
const bounded=async(p,timeout,message)=>{let timer;try{return await Promise.race([p,new Promise((_,no)=>{timer=setTimeout(()=>no(Error(message)),timeout)})])}finally{clearTimeout(timer)}}

function role(dir,name){
  const p=fork(fileURLToPath(new URL(name+".mjs",import.meta.url)),[],{cwd:dir,windowsHide:true,execArgv:["--no-warnings"],stdio:["ignore","ignore","inherit","ipc"],timeout:45000})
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
  const a=17+seed%11,m=1+seed%4,k=skip?0:m,initial=[a,0,0,0,0],job="order"+seed
  const values=[[a-m,m,0,0,0],[a-m,m,k,0,0],[a-m,0,k,m,0],[a-m,0,0,m,1]]
  return {workspace:"warehouse",job,instance:"batch"+seed,amount:m,revision:1,initial,skip,plan:values.map((after,i)=>({key:job+"_"+(i+1),after}))}
}
function persisted(dir){
  const tables={}
  for(const [file,items]of [["local",["task","leases","intents"]],["service",["catalog","operations","receipts","source","journal"]]]){
    const db=new DatabaseSync(join(dir,file+".sqlite"),{readOnly:true})
    try{assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");for(const table of items)tables[table]=db.prepare("SELECT * FROM "+table+" ORDER BY rowid").all()}
    finally{db.close()}
  }
  return tables
}
// Local acquisition and external fence installation are intentionally distinct operations.
async function interrupted(seed,mode){
  const root=await mkdtemp(join(tmpdir(),"pulse45-run-")),live=new Set()
  const spawn=n=>{const c=role(root,n);live.add(c);return c}
  const old=spawn("host"),first=spawn("controller"),svc=spawn("service"),mid=spawn("host")
  const read=h=>svc.call("read").then(remote=>h.call("inspect",{remote}))
  try{
    await Promise.all([...live].map(t=>t.ready));const spec=fixture(seed,false);await old.call("init",{spec});await svc.call("init",{spec})
    const a=await old.call("claim",{prior:0});assert.equal(await svc.call("fence",a),"won")
    const {address}=await read(old);const code=await first.call("grant",{address})
    const original=await old.call("reserve",{address,fresh:await first.call("consume",{address,code})})
    const b=await mid.call("claim",{prior:1});assert.ok(b.won)
    const localOnly=await read(mid);assert.equal(localOnly.result,"fenced");assert.equal(localOnly.next,null)
    if(mode==="stop")await mid.call("signal",{value:"stop"})
    const exit=await mid.stop(true);live.delete(mid);assert.equal(exit.signal,"SIGKILL")
    const before=mode!=="delayed"?await svc.call("accept",original):null
    const replacement=spawn("host");await replacement.ready;const restored=await replacement.call("boot");assert.ok(restored.existing&&restored.fence===2)
    const c=await replacement.call("claim",{prior:2});assert.ok(c.won);assert.equal(await svc.call("fence",c),"won")
    assert.equal(await svc.call("fence",b),"lost");const after=await svc.call("accept",original);assert.equal(after,"fenced")
    const diagnostic=await read(replacement)
    if(before){assert.equal(before,"accepted");assert.equal(diagnostic.result,"waiting");assert.equal(await svc.call("post",{key:original.packet.key}),"applied")}
    const next=await read(replacement);assert.equal(next.result,mode==="stop"?"stopped":mode==="delayed"?"unknown":"confirm")
    const db=persisted(root);assert.equal(db.leases.length,3);assert.equal(db.intents.length,1);assert.equal(db.journal.length,+!!before)
    assert.equal(db.catalog[2].qty,spec.initial[0]-(before?spec.amount:0))
    return {seed,mode,localOnly:localOnly.result,before,after,diagnostic:diagnostic.result,result:next.result,next:next.next,posted:db.journal.length,interrupted:exit.signal}
  }finally{
    const results=await Promise.allSettled([...live].map(c=>c.stop(false)))
    assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse45-run-[a-zA-Z0-9]{6}$/);await rm(root,{recursive:true,force:true,maxRetries:4})
    assert.ok(results.every(t=>t.status==="fulfilled"))
  }
}
const rows=[];for(const mode of ["inside","stop","delayed"])for(let n=0;n<4;n++)rows.push(await interrupted(45410+n,mode))
if(process.argv[2]==="record")await writeFile("gap.json",JSON.stringify(rows,null,1)+"\n",{flag:"wx"});else assert.deepEqual(rows,JSON.parse(await readFile("gap.json")))
console.log(rows.length,"partial handoffs",rows.filter(r=>r.before).length,"accepted in gap",rows.filter(r=>r.after==="fenced").length,"rejected afterwards")
