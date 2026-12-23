import {DatabaseSync} from "node:sqlite"
import {fork} from "node:child_process"
import {once} from "node:events"
import {setTimeout as wait} from "node:timers/promises"
import {randomUUID,createHash} from "node:crypto"
import {join,dirname,basename} from "node:path"
import {realpathSync} from "node:fs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {hostAt} from "./host.mjs"
const p=JSON.parse(await readFile("plan.json")),part=process.argv[2];assert.ok(["strict"].includes(part))
const files=["host.mjs","service.mjs","exercise.mjs","plan.json","PROTOCOL.zh.md",...p.files.map(n=>"../../dsh-pulse-github/"+n)]
const pin=async()=>Object.fromEntries(await Promise.all(files.map(async n=>[n,createHash("sha256").update(await readFile(n)).digest("hex")])))
const startHash=await pin(),tmp=await mkdtemp(join(realpathSync(tmpdir()),"pulse-51-")),db=new DatabaseSync(join(tmp,"fixture.sqlite"))
db.exec("PRAGMA journal_mode=WAL;CREATE TABLE setup(scenario,seed,operation);CREATE TABLE current(value,revision,owner);CREATE TABLE receipt(operation,value,revision,owner,state,changes)")
let service,epoch=0,host;const instances=new Set(),rows=[]
async function boot(){
  if(service)await shutdown()
  const child=fork(new URL("service.mjs",import.meta.url),[String(++epoch)],{cwd:tmp,windowsHide:true,execArgv:["--no-warnings"],stdio:["ignore","ignore","inherit","ipc"]})
  const exit=once(child,"exit");service={child,exit};const [m]=await once(child,"message",{signal:AbortSignal.timeout(4500)})
  assert.equal(m.streamId,"boot"+epoch);assert.ok(Number.isInteger(m.port));instances.add(child.pid);service.url="http://127.0.0.1:"+m.port;service.streamId=m.streamId
  const response=await fetch(service.url+"/ping",{signal:AbortSignal.timeout(1800)});assert.equal(response.status,404);await response.text()
}
async function shutdown(){
  const {child,exit}=service;service=null
  if(child.connected)child.send("end");const timer=setTimeout(()=>child.kill(),3000)
  try{const [code]=await exit;assert.equal(code,0)}finally{clearTimeout(timer)}
}
const labels={applied:/本次操作已生效/,clock:/时钟校准无效/,jump:/区间不一致/,back:/时钟倒退/,restart:/服务已重启/,owner:/持有代次/,order:/序号重复/,readId:/读回不属于本次/,journalId:/当前查询的回执/,early:/较早的快照/,timeDomain:/缺少声明的时钟/,revision:/版本不一致/,pending:/仍在处理/,unknown:/保留未决/,refused:/明确拒绝/,unavailable:/来源不可用/,stopped:/撤销|取消|中止|aborted|abort/i,baseline:/基准一致/,adopted:/已采用当前值/,expired:/现场已变/,stale:/最早的证据已过期/}
const round=n=>Math.round(n*1000)/1000
async function scenario(k,seed,method){
  const enhanced=method==="ordered",start=performance.now(),logs=[],requestIds=new Set(),current=()=>db.prepare("SELECT * FROM current").get()
  const log=(event,t={})=>logs.push({event,ms:round(performance.now()-start),...t})
  const operation="demo"+seed,target={key:"key"+seed,role:"row",instance:"unit"+seed},owner=7,init=seed%31+1
  const intent={operation,target,kind:"set",before:"Draft",wanted:"Ready",epoch:owner,initialRevision:init},binding={instance:"source",version:"v1",context:"study"}
  const hand=["adopt","selectRestart","reused"].includes(k),state=hand?"settled":k==="unknown"?"unknown":k==="pending"?"pending":k==="refused"?"refused":"applied"
  const value=k==="refused"?"Draft":"Ready",revision=init+Number(value==="Ready")
  db.exec("BEGIN;DELETE FROM setup;DELETE FROM current;DELETE FROM receipt")
  db.prepare("INSERT INTO setup VALUES(?,?,?)").run(k,seed,operation);db.prepare("INSERT INTO current VALUES(?,?,?)").run(value,revision,owner)
  db.prepare("INSERT INTO receipt VALUES(?,?,?,?,?,?)").run(operation,value,revision,owner,state,state==="applied"?1:state==="refused"?0:null);db.exec("COMMIT")
  let turn=0,stage=0;const pause=Promise.withResolvers(),release=Promise.withResolvers()
  const read=async (which,{challenge,signal})=>{
    const step=++stage;assert.equal(which,step===2?"journal":"snapshot");assert.ok(step<=3);assert.equal(!!challenge,enhanced||step===2)
    const id=challenge??randomUUID();assert.ok(!requestIds.has(id));requestIds.add(id)
    if(step===2&&k==="reboot"){await boot();log("restart",{turn,boot:epoch})}
    if(step===2&&k==="overdue")await wait(372,null,{signal})
    if(step===2&&(k==="halt"||k==="detach")){log("pause",{turn});pause.resolve();await release.promise;signal.throwIfAborted()}
    const sentMs=performance.now();let reading
    try{const res=await fetch(service.url+"/"+which,{signal,headers:{"x-probe":id,"x-stage":String(step),"x-turn":String(turn)}});assert.equal(res.status,200);reading=await res.json()}
    catch(error){log("disconnect",{step,turn});throw error}
    const receivedMs=performance.now(),{remoteMs,sampleMs,streamId,sequence,echo,row}=reading
    const clock={sentMs,receivedMs,remoteMs,sampleMs};const evidence={streamId,sequence,challenge:reading.challenge}
    const spec={binding,revision:row.revision,owner:row.owner,...(k==="clockMissing"&&step===2?{}:{clock}),...(enhanced&&!(k==="missing"&&step===2)?{evidence}:{})}
    log(which,{step,turn,boot:epoch,sequence,echo:echo===id,linked:reading.challenge===id,attached:!!spec.evidence,owner:row.owner,revision:row.revision,value:row.value,state:row.state??null,validClock:!!spec.clock,ms0:round(sentMs-start),ms1:round(receivedMs-start),remote:remoteMs,sample:sampleMs,rtt:round(receivedMs-sentMs)})
    if(step===2&&["contended","cached","mask"].includes(k)){db.exec("UPDATE current SET owner=owner+1");log("takeover",{turn,owner:current().owner})}
    if(step===2&&k==="revision"){db.exec("UPDATE current SET value='Other',revision=revision+1;UPDATE current SET value='Ready',revision=revision+1");log("restored",{turn,revision:current().revision})}
    return step===2?{...intent,...spec,challenge:echo,observed:row.value,state:row.state,changes:row.changes}:{...spec,items:[{...target,state:row.value}]}
  }
  const detach=host.ctx.get("pulseObservations").registerReader({name:"jobs",verification:true,open:async({purpose})=>{
    assert.equal(purpose,"verify");stage=0;turn++;log("open",{turn,boot:epoch});return {binding,verification:{...intent,clock:"remote",...(enhanced?{streamId:service.streamId}:{})},
      read:opts=>read("snapshot",opts),resolveOperation:opts=>read("journal",opts)}
  }})
  const command=async cmd=>{const r=await host.command(cmd);log("result",{turn,kind:r.kind,text:r.text.split("\n")[0].slice(0,230)});return r}
  const normal=enhanced?"verify api jobs ordered":"verify api jobs";let r
  try{
    if(["halt","detach"].includes(k)){
      const q=command(normal);await Promise.race([pause.promise,q.then(()=>{throw Error("stopped before barrier")})])
      if(k==="halt"){log("halt",{turn});await host.command("stop")}else{log("detach",{turn});detach()}
      release.resolve();r=await q
    }else{
      r=await command(normal)
      if(hand){const code=r.text.match(/verify adopt [a-f0-9]{12}/)?.[0];assert.ok(code,k+" offer missing: "+r.text.slice(0,65))
        if(k==="selectRestart"){await boot();log("restart",{turn,boot:epoch})}
        r=await command(code);if(k==="adopt")r=await command(normal)
        const reused=await host.command(code);assert.equal(reused.kind,"error");assert.match(reused.text,/已用过/);log("rejected",{turn})
      }
    }
    const observed=Object.keys(labels).find(key=>labels[key].test(r.text))??"other",expected=p.scenes[k][enhanced?2:1]
    const final=current();return {k,seed,method,observed,expected,kind:r.kind,logs,final,requests:requestIds.size,elapsed:round(performance.now()-start)}
  }finally{release.resolve();detach()}
}
const run=async()=>{
  try{
    await boot();host=await hostAt(join(tmp,"host"));const shell=await host.command("verify");assert.match(shell.text,/只读核验/)
    for(const seed of p.formal.map(s=>s+50)){for(const [j,k]of Object.keys(p.scenes).entries()){
      const methods=[...p.order];if((seed+j)%2)methods.reverse();for(const method of methods)rows.push(await scenario(k,seed,method))
    }console.log(seed,rows.length)}
    assert.deepEqual(await pin(),startHash);assert.equal(instances.size,epoch)
    const mismatch=rows.filter(x=>x.observed!==x.expected);console.log("mismatches",mismatch.map(x=>[x.k,x.seed,x.method,x.expected,x.observed,x.logs.at(-1).text?.slice(0,50)]))
    await writeFile(part+".json",JSON.stringify({hashes:startHash,processes:instances.size,rows},null,1)+"\n",{flag:"wx"});assert.equal(mismatch.length,0)
  }finally{if(service)await shutdown();await host?.close();db.close();assert.equal(dirname(tmp),realpathSync(tmpdir()));assert.match(basename(tmp),/^pulse-51-[a-zA-Z0-9]{6}$/);await rm(tmp,{recursive:true,force:true,maxRetries:3})}
}
await run()
