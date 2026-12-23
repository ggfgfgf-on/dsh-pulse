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
const plan=JSON.parse(await readFile("plan.json")),group=process.argv[2],hash=b=>createHash("sha256").update(b).digest("hex")
assert.ok(["pilot","formal"].includes(group))
const freeze=["PROTOCOL.zh.md","plan.json","db.mjs","host.mjs","controller.mjs","service.mjs","run.mjs","audit.py","../authoring/host.mjs","../../dsh-pulse/index.js","../../dsh-pulse/authoring/rules.js","../../dsh-pulse/authoring/takeover-preview.js"]
const lock=async()=>Object.fromEntries(await Promise.all(freeze.map(async k=>[k,hash(await readFile(k))])))
const save=(name,x)=>writeFile(name+".json",JSON.stringify(x,null,1)+"\n",{flag:"wx"})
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
async function trial(seed,kind){
  const [,cut,phase]=plan.cases[kind],dir=await mkdtemp(join(tmpdir(),"pulse45-run-")),members=new Set(),trace=[],processes=[]
  const start=performance.now();let host,ctrl,app,lease,round=0,oldPacket,oldCode,oldAddress,rewind,activeStep=0
  function log(event,more={}){trace.push({event,round,step:activeStep,ms:+(performance.now()-start).toFixed(3),...more})}
  function spawn(name){const child=role(dir,name);members.add(child);return child}
  async function close(list,hard){const results=await Promise.all(list.map(t=>t.stop(hard)));for(const t of list)members.delete(t);return results}
  async function boot(){
    const clock=performance.now();host=spawn("host");app=spawn("service");ctrl=spawn("controller")
    const race=kind==="collision"&&round===1,other=race?spawn("host"):null
    await Promise.all([...members].map(t=>t.ready));const b=await host.call("boot")
    if(!round){const spec=fixture(seed,kind==="branch");await host.call("init",{spec});await app.call("init",{spec})}
    assert.equal(b.existing,round!==0);assert.equal(b.fence,round)
    if(other){
      const next=await other.call("boot");assert.equal(next.fence,b.fence)
      const [a,v]=await Promise.all([host.call("claim",{prior:b.fence}),other.call("claim",{prior:next.fence})]);assert.notEqual(a.won,v.won)
      const loser=a.won?other:host;host=a.won?host:other;lease=a.won?a:v
      assert.equal(await loser.call("reserve",{fresh:true}),"fenced");log("race",{contenders:2,winners:1,blocked:1});await close([loser],false)
    }else lease=await host.call("claim",{prior:b.fence})
    assert.ok(lease.won);assert.equal(await app.call("fence",lease),"won")
    const info=await host.call("boot");assert.equal(info.owner,lease.owner);assert.equal(info.fence,round+1)
    const epoch={round,session:info.session,owner:lease.owner,pids:[host.pid,ctrl.pid,app.pid],boot:+(performance.now()-clock).toFixed(3)};processes.push(epoch)
    log(round?"restart":"start",{fence:lease.fence,boot:epoch.boot})
    if(round){
      assert.equal(await ctrl.call("consume",{code:oldCode,address:oldAddress}),false)
      assert.equal(await host.call("reserve",{fresh:true,address:oldAddress}),"needs_grant");log("expired_permission")
      if(oldPacket){
        assert.equal(await app.call("accept",oldPacket),"fenced");log("stale_blocked",{oldFence:oldPacket.fence})
      }
    }
  }
  async function interrupt(){
    oldAddress={owner:lease.owner,fence:lease.fence,step:activeStep,kind:"unused"};oldCode=await ctrl.call("grant",{address:oldAddress})
    const exits=await close([host,ctrl,app],true);processes.at(-1).exits=exits
    host=ctrl=app=lease=undefined;log("all_down",{exits:exits.length});assert.equal(members.size,0);round++
    await boot()
  }
  async function get(){
    const start=performance.now();const remote=round&&kind==="offline"?null:await app.call("read")
    const {address,...result}=await host.call("inspect",{remote})
    log("query",{...result,elapsed:+(performance.now()-start).toFixed(3),values:remote?.values??null,server:remote?.entries.map(r=>r.state)??null})
    return {...result,address,remote}
  }
  async function submit(q){
    const address=q.address;assert.ok(address);assert.equal(q.next,address.step);activeStep=q.next
    const code=await ctrl.call("grant",{address});const fresh=await ctrl.call("consume",{code,address});assert.equal(fresh,true)
    assert.equal(await ctrl.call("consume",{code,address}),false);log("grant",{attempt:address.attempt})
    const item=await host.call("reserve",{address,fresh});assert.ok(item.packet);oldPacket=item;log("intent",{attempt:item.packet.attempt});return item
  }
  async function accept(item,refuse=false){
    const answer=await app.call("accept",{...item,refuse});assert.equal(answer,refuse?"denied":"accepted");log(answer,{attempt:item.packet.attempt});return answer
  }
  async function finish(key,hold=false){
    const res=await app.call("post",{key,hold})
    if(hold){assert.ok(res.uncommitted);log("inside",{values:res.inside});rewind=res.inside}
    else{assert.ok(["skipped","applied"].includes(res));log(res)}
  }
  async function signal(value){await host.call("signal",{value});log(value)}
  try{
    await boot()
    for(let i=1;i<=cut;i++){
      const a=await get();assert.equal(a.result,"confirm");assert.equal(a.next,i);activeStep=i
      if(i===cut&&phase==="empty")break
      const packet=await submit(a)
      if(i===cut&&phase==="intent")break
      const state=await accept(packet,i===cut&&phase==="negative")
      if(i===cut&&(phase==="pending"||state==="denied"))break
      await finish(packet.packet.key,i===cut&&phase==="transaction")
      if(i===cut&&phase==="ack"){const v=await get();assert.equal(v.prefix,i)}
    }
    if(["stop","stopBefore","stopLast"].includes(kind))await signal("stop")
    if(kind==="reroute")await signal("change")
    if(["missing","wrong","changed","rollback","fork","drift"].includes(kind)){await app.call("fault",{type:kind,key:oldPacket.packet.key});log("fault",{type:kind})}
    await interrupt()
    if(kind==="cross"){await app.call("fault",{type:kind});log("fault",{type:kind})}
    if(kind==="again"){const t=await get();assert.equal(t.result,"waiting");await interrupt()}
    if(kind==="duplicate"){
      const replay={...oldPacket,owner:lease.owner,fence:lease.fence};assert.equal(await app.call("accept",replay),"duplicate")
      assert.equal(await app.call("post",{key:replay.packet.key}),"already_handled");log("duplicate_blocked")
      assert.equal(await app.call("accept",{...replay,packet:{...replay.packet,after:[5]}}),"conflict");log("payload_blocked")
    }
    let result=null
    for(let n=0;n<12;n++){
      const q=await get()
      if(rewind){assert.notDeepEqual(rewind,q.remote.values);assert.equal(q.result,"waiting");log("rollback_seen");rewind=null}
      if(q.result==="waiting"){
        const entry=q.remote.entries.at(-1);assert.equal(entry.state,"accepted");activeStep=entry.step
        log("resume_service");await finish(entry.key);continue
      }
      if(q.result!=="confirm"){result=q.result;break}
      const req=await submit(q),state=await accept(req,kind==="limit"&&req.packet.attempt===2)
      if(state==="accepted")await finish(req.packet.key)
    }
    assert.ok(result);log("final",{result});await close([host,ctrl,app],false)
    const files=persisted(dir);return {seed,kind,result,processes,trace,files}
  }finally{
    await Promise.allSettled([...members].map(t=>t.stop(true)));assert.equal(dirname(dir),tmpdir());assert.match(basename(dir),/^pulse45-run-[a-zA-Z0-9]{6}$/)
    await rm(dir,{recursive:true,force:true,maxRetries:6})
  }
}
const seeds=group==="pilot"?plan.pilot:plan.seeds,agenda=seeds.flatMap(seed=>Object.keys(plan.cases).map(k=>[seed,k]))
let next=0,salt=45100;const random=()=>((salt=(Math.imul(salt,1664525)+1013904223)>>>0)/4294967296)
for(let n=agenda.length;n>1;n--){const k=Math.floor(random()*n),a=agenda[n-1];agenda[n-1]=agenda[k];agenda[k]=a}
const before=await lock(),rows=[],began=performance.now();let error
if(group==="formal")await save(group+"-lock",before)
async function lane(){while(next<agenda.length&&!error){
  const i=next++,[seed,kind]=agenda[i];try{const row=await trial(seed,kind);rows[i]=row;console.log(i+1,seed,kind,row.result,row.files.journal.length)}
  catch(e){console.error(seed,kind);error=e}
}}
await Promise.all([lane(),lane()]);if(error)throw error
assert.deepEqual(before,await lock());if(group==="pilot")await save(group+"-lock",before)
const bytes=gzipSync(JSON.stringify(rows));await writeFile(group+"-records.json.gz",bytes,{flag:"wx"})
await save(group+"-capture",{hash:hash(bytes),ms:Math.round(performance.now()-began),rows:rows.length,lanes:2,node:process.version})
