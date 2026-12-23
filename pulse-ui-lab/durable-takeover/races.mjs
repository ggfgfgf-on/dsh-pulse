import assert from "node:assert/strict"
import {fork} from "node:child_process"
import {tmpdir} from "node:os"
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises"
import {join,dirname,basename} from "node:path"
import {once} from "node:events"
import {fileURLToPath} from "node:url"
import {DatabaseSync} from "node:sqlite"
import {mountRules} from "../../dsh-pulse/authoring/rules.js"

const examples=JSON.parse(await readFile("sample.json"))
async function dryRun(){
  let opened=0,called=0,registration;const effects=[]
  const scope={tools:{register(def){registration=def;return ()=>{}}},storageDomain:{open(){opened++;throw Error("unavailable")}},workspaceFiles:{scopeOf(){called++;throw Error("unavailable")}},effect(fn){effects.push(fn())}}
  mountRules({inject:(_,f)=>f(scope)})
  const call=sample=>registration.execute({action:"takeoverProbe",sample},{agent:{id:"no-data"},signal:AbortSignal.timeout(3500)})
  const samples=examples.sample;let count=0;const decisions={}
  for(const state of ["absent","no_proof","applied","denied","accepted"])for(const value of [7,8,99])for(const signal of ["run","stop","change"]){
    const x=structuredClone(samples);x.signal=signal;x.remote.values=[value];if(state==="absent")x.remote.entries=[];else x.remote.entries[0].state=state
    const answer=await call(x);assert.ok(answer.simulation&&!answer.actionable&&!answer.canResend)
    if(value===99)assert.equal(answer.result,"review")
    if(state==="denied"&&value===8&&signal==="run")assert.equal(answer.reason,"denied")
    if(signal!=="run")assert.equal(answer.next,null)
    decisions[answer.result]=(decisions[answer.result]??0)+1;count++
  }
  assert.equal(opened+called,0);for(const finish of effects.reverse())if(finish)await finish()
  return {count,opened,called,decisions}
}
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
async function contest(seed,mode){
  const root=await mkdtemp(join(tmpdir(),"pulse45-run-")),app=role(root,"service"),old=role(root,"host"),ctrl=role(root,"controller"),actors=[app,old,ctrl]
  const send=async(h,a)=>{const code=await ctrl.call("grant",{address:a});const fresh=await ctrl.call("consume",{code,address:a});return h.call("reserve",{address:a,fresh})}
  const inspect=async h=>h.call("inspect",{remote:await app.call("read")})
  try{
    await Promise.all(actors.map(t=>t.ready));const spec=fixture(seed,false);await old.call("init",{spec});await app.call("init",{spec})
    const first=await old.call("claim",{prior:0});assert.equal(await app.call("fence",first),"won")
    const request=await send(old,(await inspect(old)).address);assert.equal(await app.call("accept",request),"accepted")
    if(mode!=="pending")assert.equal(await app.call("post",{key:request.packet.key}),"applied")
    const expected=await inspect(old),pending=expected.address
    const rivals=[role(root,"host"),role(root,"host")];actors.push(...rivals);await Promise.all(rivals.map(t=>t.ready))
    const info=await Promise.all(rivals.map(t=>t.call("boot")));assert.ok(info.every(i=>i.fence===1))
    const claims=await Promise.all(rivals.map(t=>t.call("claim",{prior:1})))
    assert.equal(claims.filter(c=>c.won).length,1);const i=claims.findIndex(q=>q.won),winner=rivals[i],loser=rivals[1-i]
    assert.equal(await app.call("fence",claims[i]),"won");assert.equal(await app.call("fence",first),"lost")
    const refusals=await Promise.all([old.call("reserve",{address:pending,fresh:true}),loser.call("reserve",{address:pending,fresh:true}),app.call("accept",request)])
    assert.deepEqual(refusals,["fenced","fenced","fenced"])
    let state=await inspect(winner);if(mode==="pending"){assert.equal(state.result,"waiting");await app.call("post",{key:request.packet.key});state=await inspect(winner)}
    assert.equal(state.next,2)
    if(mode==="stopped"){await winner.call("signal",{value:"stop"});assert.equal((await inspect(winner)).result,"stopped")}
    else{const v=await send(winner,state.address);assert.equal(await app.call("accept",v),"accepted");assert.equal(await app.call("post",{key:v.packet.key}),"applied");assert.equal((await inspect(winner)).prefix,2)}
    const image=await app.call("read"),identity=(await old.call("boot")).owner
    assert.equal(identity,first.owner);assert.equal(image.entries.length,mode==="stopped"?1:2)
    const db=persisted(root);assert.equal(db.journal.length,image.entries.length);assert.equal(db.leases.length,2)
    return {seed,mode,rivals:2,won:1,refusals,stillAlive:identity===first.owner,posted:db.journal.length,values:image.values}
  }finally{
    const done=await Promise.allSettled(actors.map(t=>t.stop(false)))
    assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse45-run-[a-zA-Z0-9]{6}$/);await rm(root,{recursive:true,force:true,maxRetries:5});assert.ok(done.every(t=>t.status==="fulfilled"))
  }
}
const test=await dryRun();console.log(test);const rows=[]
for(const mode of ["committed","pending","stopped"])for(let i=0;i<4;i++)rows.push(await contest(45121+i,mode))
const answer={test,rows};if(process.argv[2]==="record")await writeFile("races.json",JSON.stringify(answer,null,1)+"\n",{flag:"wx"});else assert.deepEqual(answer,JSON.parse(await readFile("races.json")))
console.log(rows.length,"live owners",rows.reduce((n,r)=>n+r.refusals.length,0),"fence refusals")
