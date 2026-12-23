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
import {gateway} from "./wire.mjs"
const freeze=["plan.json","PROTOCOL.zh.md","REVISION.zh.md","db.mjs","wire.mjs","service.mjs","controller.mjs","host.mjs","run.mjs","audit.py","../authoring/host.mjs","../../dsh-pulse/index.js","../../dsh-pulse/authoring/rules.js","../../dsh-pulse/authoring/takeover-preview.js","../../dsh-pulse/authoring/network-preview.js"]
const lock=async()=>Object.fromEntries(await Promise.all(freeze.map(async k=>[k,hash(await readFile(k))])))
const save=(name,x)=>writeFile(name+".json",JSON.stringify(x,null,1)+"\n",{flag:"wx"})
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
async function trial(seed,kind){
  const [,trigger]=plan.cases[kind],dir=await mkdtemp(join(tmpdir(),"pulse46-run-")),actors=new Set(),trace=[],sessions=[],serviceTrace=[]
  const begin=performance.now();let round=0,step=0,service,host,ctrl,link,oldGrant,oldAddress
  const event=(type,extra={})=>trace.push({type,round,step,ms:+(performance.now()-begin).toFixed(3),...extra})
  const spawn=name=>{const p=role(dir,name);actors.add(p);return p}
  async function close(ps,hard=false){const closed=await Promise.all(ps.map(p=>p.stop(hard)));for(const p of ps)actors.delete(p);if(hard)assert.ok(closed.every(v=>v.signal==="SIGKILL"));return closed}
  async function startService(){
    service=spawn("service");await service.ready;const port=await service.call("port")
    if(!link)link=await gateway(port);else link.setPort(port)
  }
  async function stopActors(withService){
    oldAddress={step,round};oldGrant=await ctrl.call("grant",{address:oldAddress})
    if(withService)serviceTrace.push(...await service.call("history"))
    const ended=await close(withService?[host,ctrl,service]:[host,ctrl],true)
    event("exit",{roles:ended.map(t=>t.role),hard:ended.length});host=null;ctrl=null;if(withService)service=null;round++
  }
  async function attach(){
    const p=spawn("host");await p.ready;const info=await p.call("connect",{port:link.port});return {p,info}
  }
  async function assume(){
    if(!service)await startService();ctrl=spawn("controller");const parallel=kind==="double"&&round===1
    const hosts=await Promise.all(parallel?[attach(),attach()]:[attach()]);await ctrl.ready;host=hosts[0].p
    if(!round){const spec=fixture(seed,kind==="branch");await host.call("init",{spec});await service.call("seed",{spec,ttl:plan.ttl})}
    assert.ok(hosts.every(h=>h.info.existing===(round>0)))
    const versions=await Promise.all(hosts.map(h=>h.p.call("discover")));assert.equal(new Set(versions).size,1);assert.ok(Number.isInteger(versions[0]))
    event("discover",{prior:versions[0],contenders:hosts.length})
    if(kind==="oldFirst"&&round===1){const reply=await link.release();assert.equal(reply,"applied");event("old_before",{reply})}
    if(kind==="claimLost"&&round===1)link.arm("cut")
    if(kind==="claimBefore"&&round===1)link.arm("drop")
    const replies=await Promise.all(hosts.map(h=>h.p.call("claim")))
    if(parallel){assert.deepEqual(replies.slice().sort(),["lost","won"]);host=hosts[replies.indexOf("won")].p;const loser=hosts[replies.indexOf("lost")].p
      assert.equal(await loser.call("install"),"unconfirmed");assert.equal(await loser.call("draft",{fresh:true}),"fenced");await close([loser]);event("race",{won:1,refused:1})}
    const info=hosts.find(h=>h.p===host).info;sessions.push({round,session:info.session,owner:info.owner,host:host.pid,controller:ctrl.pid,service:service.pid})
    event("claim",{reply:replies.includes("won")?"won":replies[0],fence:versions[0]+1})
    if(round){assert.equal(await ctrl.call("consume",{address:oldAddress,code:oldGrant}),false);assert.equal(await host.call("draft",{fresh:true}),"fenced");event("revoked")}
    if(kind==="claimGap"&&round===1){await stopActors(false);return assume()}
    if(kind==="newFirst"&&round===1){const reply=await link.release();assert.equal(reply,"fenced");event("old_after",{reply})}
    const ready=await host.call("install")
    if(ready==="unconfirmed"){assert.equal(await host.call("draft",{fresh:true}),"fenced");event("unconfirmed");return false}
    assert.equal(ready.owner,info.owner);assert.equal(ready.fence,versions[0]+1);event("activated",{fence:ready.fence});return true
  }
  async function check(fault){
    if(fault)link.arm(fault)
    const {address,...state}=await host.call("inspect");event("query",state);return {...state,address}
  }
  async function prepare(q){
    const address=q.address;assert.ok(address&&q.result==="confirm");step=address.step
    const code=await ctrl.call("grant",{address});const fresh=await ctrl.call("consume",{address,code});assert.ok(fresh)
    assert.equal(await ctrl.call("consume",{address,code}),false);const res=await host.call("draft",{address,fresh})
    assert.ok(["drafted","draft_restored"].includes(res));event(res,{attempt:address.attempt})
  }
  async function send(mode){
    if(mode)link.arm(mode);const answer=await host.call("deliver",{deadline:mode==="timeout"});event("send",answer);return answer.status
  }
  async function signal(value){assert.ok(await host.call("signal",{value}));event(value)}
  const interrupted=new Set()
  async function processTask(){
    assert.ok(await assume())
    for(let i=0;i<30;i++){
      let state
      if(round===1&&!interrupted.has("read")){
        interrupted.add("read")
        const modes={readLost:["cut"],offline:["down","down"],stopOffline:["down","down"],stale:["lagged"],onlyStale:["lagged","lagged"],delayed:["past"]}[kind]??[]
        for(const [index,fault] of modes.entries()){
          state=await check(fault);assert.equal(state.result,"unknown");event("read_paused",{reason:state.reason})
          if(kind==="stopOffline"&&index===0){
            const outcome=await service.call("settle");assert.equal(outcome,"applied");event("independent_settlement",{outcome})
          }
        }
        if(modes.length===2)return state.result
      }
      state=await check()
      if(state.result==="waiting"){
        const reply=await service.call("settle");assert.ok(["applied","skipped"].includes(reply));event("settle",{reply});continue
      }
      if(state.result!=="confirm")return state.result
      await prepare(state)
      const breakpoint=(kind==="many"?[2,5,7]:[trigger]).includes(step)&&!interrupted.has(step)
      if(!breakpoint){
        if(kind==="limit"&&step===trigger)await service.call("arm",{refuse:true})
        assert.ok(["applied","skipped","denied"].includes(await send()));continue
      }
      interrupted.add(step)
      const mode={drop:"drop",incomplete:"half",acceptLost:"cut",commitLost:"cut",partialReply:"partial",lastLost:"cut",timeout:"timeout",oldFirst:"hold",newFirst:"hold",many:"cut"}[kind]
      if(["refused","limit"].includes(kind))await service.call("arm",{refuse:true})
      if(["acceptLost","pendingStop","changed","stopOffline"].includes(kind))await service.call("arm",{defer:true})
      if(kind!=="outbox"){
        const reply=await send(mode)
        if(mode)assert.equal(reply,mode==="timeout"?"timeout":mode==="partial"?"truncated":"closed",kind)
      }else event("not_sent")
      if(["pendingStop","stopOffline"].includes(kind))await signal("stop")
      if(kind==="changed")await signal("change")
      if(["replaced","wrong","drift"].includes(kind)){await service.call("alter",{kind});event("alter",{fault:kind})}
      const tick={ttlBefore:59,ttlExact:60,ttlLater:179,ttlGone:180,purgeRetry:181}[kind]
      if(tick!==undefined){const counts=await service.call("advance",{clock:tick});event("expiry",{tick,markers:counts[0],complete:counts[1]})}
      if(["replay","purgeRetry","ttlLater"].includes(kind)){const status=await link.replay();assert.equal(status,{replay:"duplicate",purgeRetry:"past_step",ttlLater:"marker"}[kind]);event("duplicate",{status})}
      await stopActors(true);if(!await assume())return "unknown"
    }
    throw Error("step budget")
  }
  try{
    const status=await processTask();event("end",{status});serviceTrace.push(...await service.call("history"))
    await close([host,ctrl,service]);const files=snapshot(dir);return {seed,kind,status,trace,sessions,wire:link.log,serviceTrace,files}
  }finally{
    const done=await Promise.allSettled([...actors].map(t=>t.stop(true)));await link?.close();assert.ok(done.every(t=>t.status==="fulfilled"))
    assert.equal(dirname(dir),tmpdir());assert.match(basename(dir),/^pulse46-run-[a-zA-Z0-9]{6}$/);await rm(dir,{recursive:true,force:true,maxRetries:6})
  }
}
const seeds=group==="pilot"?plan.pilot:plan.seeds,agenda=seeds.flatMap(seed=>Object.keys(plan.cases).map(k=>[seed,k]))
let next=0,salt=46100;const random=()=>((salt=(Math.imul(salt,1664525)+1013904223)>>>0)/4294967296)
for(let n=agenda.length;n>1;n--){const k=Math.floor(random()*n),a=agenda[n-1];agenda[n-1]=agenda[k];agenda[k]=a}
const before=await lock(),rows=[],began=performance.now();let error
if(group==="formal")await save(group+"-lock",before)
async function lane(){while(next<agenda.length&&!error){
  const i=next++,[seed,kind]=agenda[i];try{const row=await trial(seed,kind);rows[i]=row;console.log(i+1,seed,kind,row.status,row.files.business.length)}
  catch(e){console.error(seed,kind);error=e}
}}
await Promise.all([lane(),lane()]);if(error)throw error
assert.deepEqual(before,await lock());if(group==="pilot")await save(group+"-lock",before)
const bytes=gzipSync(JSON.stringify(rows));await writeFile(group+"-records.json.gz",bytes,{flag:"wx"})
await save(group+"-capture",{hash:hash(bytes),ms:Math.round(performance.now()-began),rows:rows.length,lanes:2,node:process.version})
