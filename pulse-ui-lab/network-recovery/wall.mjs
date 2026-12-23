import {fork} from "node:child_process"
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {join,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import {once} from "node:events"
import {createHash} from "node:crypto"
import {gzipSync} from "node:zlib"
import {DatabaseSync} from "node:sqlite"
import assert from "node:assert/strict"
import {exchange} from "./wire.mjs"
import {setTimeout as wait} from "node:timers/promises"
import {randomUUID} from "node:crypto"
const bounded=async(p,timeout,message)=>{let timer;try{return await Promise.race([p,new Promise((_,no)=>{timer=setTimeout(()=>no(Error(message)),timeout)})])}finally{clearTimeout(timer)}}

function role(dir,name){
  const p=fork(join(dir,"service.mjs"),[],{cwd:dir,windowsHide:true,execArgv:["--no-warnings"],stdio:["ignore","ignore","inherit","ipc"],timeout:65000})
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
const version=JSON.parse(await readFile("formal-lock.json"))
const verify=async file=>{const content=await readFile(file);assert.equal(createHash("sha256").update(content).digest("hex"),version[file]);return content.toString("utf8")}
async function live(seed){
  const dir=await mkdtemp(join(tmpdir(),"pulse46-run-")),s=fixture(seed,false);let worker,port
  const launch=async()=>{worker=role(dir,"service");await worker.ready;port=await worker.call("port")}
  const get=async(op,extra={})=>{const request=randomUUID().replaceAll("-","");const r=await exchange(port,{op,request,job:s.job,workspace:s.workspace,...extra});assert.equal(r.value?.request,request);return r.value}
  try{
    const code=await verify("service.mjs"),at="function execute(q){",hook=[
      at,
      "  const now=Date.now();const prev=state()",
      "  if(q.op==='deliver'&&prev.water===0)db.prepare('UPDATE control SET ttl=?,dedup=?').run(now+1200,now+2800)",
      "  db.prepare('UPDATE control SET clock=?').run(now)",
      "  if(prev.water&&now>=prev.ttl)db.exec('UPDATE ledger SET body=NULL WHERE settled IS NOT NULL')",
      "  if(prev.water&&now>=prev.dedup)db.exec('DELETE FROM ledger WHERE settled IS NOT NULL')"
    ].join("\n")
    assert.ok(code.includes(at));await writeFile(join(dir,"service.mjs"),code.replace(at,hook),{flag:"wx"})
    for(const name of ["wire.mjs","db.mjs"])await writeFile(join(dir,name),await verify(name),{flag:"wx"})
    await launch();await worker.call("seed",{spec:s,ttl:{receipt:1200,dedup:2800}})
    const owner="control",fence=1;assert.equal((await get("claim",{owner,fence,prior:0})).status,"won")
    const packet={...s.plan[0],job:s.job,instance:s.instance,revision:1,attempt:1,step:1,before:s.initial}
    const apply=()=>get("deliver",{owner,fence,packet});assert.equal((await apply()).status,"applied")
    const first=await get("read"),origin=first.detailsUntil-1200;assert.equal(first.dedupUntil-origin,2800)
    const phases=[]
    async function check(label,expected){
      const response=await get("read"),again=await apply();assert.equal(again.status,expected);assert.deepEqual(response.remote.values,packet.after)
      const ms=response.serverTime-origin;assert.equal(response.remote.entries.length,+(ms<1200));assert.equal(ms<1200?"duplicate":ms<2800?"marker":"past_step",expected)
      phases.push({label,ms,status:again.status,entries:response.remote.entries.length})
    }
    await check("full","duplicate");await wait(Math.max(0,origin+1310-Date.now()));await check("marker","marker")
    const exited=await worker.stop(true);assert.equal(exited.signal,"SIGKILL");worker=null;await launch()
    await wait(Math.max(0,origin+2890-Date.now()));await check("gone","past_step")
    await worker.stop(false);worker=null
    const db=new DatabaseSync(join(dir,"service.sqlite"),{readOnly:true})
    try{assert.equal(db.prepare("SELECT count(*) n FROM business").get().n,1);assert.equal(db.prepare("SELECT count(*) n FROM ledger").get().n,0);assert.equal(db.prepare("SELECT water FROM control").get().water,1)}finally{db.close()}
    return {seed,phases,hard:1,writes:1}
  }finally{if(worker)await worker.stop(true);assert.equal(dirname(dir),tmpdir());assert.match(basename(dir),/^pulse46-run-[a-zA-Z0-9]{6}$/);await rm(dir,{recursive:true,force:true,maxRetries:4})}
}
const rows=[];for(let i=0;i<2;i++){const r=await Promise.allSettled([0,1,2].map(n=>live(46710+3*i+n)));for(const t of r){if(t.status==="rejected")throw t.reason;rows.push(t.value)}}
if(process.argv[2]==="record")await writeFile("wall.json",JSON.stringify(rows,null,1)+"\n",{flag:"wx"})
console.log(rows.length,rows.map(q=>q.phases.map(p=>p.ms)))
