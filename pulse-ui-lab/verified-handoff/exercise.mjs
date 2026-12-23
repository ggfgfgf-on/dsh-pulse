import {hostAt} from "./host.mjs"
import {DatabaseSync} from "node:sqlite"
import {mkdtemp,rm,writeFile,readFile} from "node:fs/promises"
import {basename,join,resolve,dirname} from "node:path"
import {pathToFileURL} from "node:url"
import {tmpdir} from "node:os"
import {createServer} from "node:http"
import {once} from "node:events"
import {randomUUID,createHash} from "node:crypto"
import {setTimeout as later} from "node:timers/promises"
import assert from "node:assert/strict"
const plan=JSON.parse(await readFile("plan.json")),group=process.argv[2];assert.ok(["pilot","formal"].includes(group))
const checked=["exercise.mjs","host.mjs","plan.json",...plan.files.map(n=>"../../dsh-pulse-github/"+n)]
const hashes=async()=>Object.fromEntries(await Promise.all(checked.map(async k=>[k,createHash("sha256").update(await readFile(k)).digest("hex")])))
const frozen=await hashes(),temp=await mkdtemp(join(tmpdir(),"pulse50-edge-")),path=join(temp,"data.sqlite"),store=new DatabaseSync(path)
store.exec("PRAGMA journal_mode=WAL;CREATE TABLE facts(k TEXT PRIMARY KEY,inst TEXT,role TEXT,value TEXT,revision INTEGER,owner INTEGER);CREATE TABLE journal(op TEXT PRIMARY KEY,state TEXT,changes INTEGER,value TEXT,revision INTEGER,owner INTEGER)")
const view=new DatabaseSync(path,{readOnly:true}),receipts=new DatabaseSync(path,{readOnly:true}),records=[]
const server=createServer((req,res)=>{res.writeHead(200,{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store"});res.end("<!doctype html><title>Pulse test</title><body></body>")})
const extension=pathToFileURL(resolve(process.env.DSH_INSTALL_DIR,"../../extensions/dsh-mdl-browser/lib/index.js"))
let host,active=false,shadow
const checks={applied:/本次操作已生效/,refused:/明确拒绝/,pending:/仍在处理/,unknown:/保留未决/,counter:/计数不能证明/,baseline:/基准一致/,decline:/已拒绝采用/,identity:/目标不唯一/,binding:/网页来源/,challenge:/当前查询/,operation:/不属于这次/,effect:/生效回执/,age:/过期/,clock:/区间不一致/,owner:/持有代次/,version:/现场已变|缺少可归属|过期/,dom:/网页不能证明/,replay:/已用过/,stop:/取消|撤销|中止|aborted|abort/i,invalid:/不可用|读取|来源/,adopt:/已采用当前值/,conflict:/不同来源/,denied:/Invalid|denied|rejected|invalid|参数/}
const clean=t=>t.replace(/[a-f0-9]{12}/g,"[code]").replace(/\n.*/g,"").slice(0,175)
async function scenario(seed,k,origin){
  const key="task"+seed,inst="batch"+seed,base=seed%17+1,op="case"+seed,epoch=5,bindings={instance:"s1",context:"test",version:"v1"}
  const before="Draft",value=k==="declined"?before:"Ready",revision=base+Number(value!==before),logs=[],seen=[],start=performance.now(),elapsed=()=>Math.round((performance.now()-start)*100)/100
  const target={key,instance:inst,role:"button"},intent={operation:op,target,kind:k==="counter"?"increment":"set",before,wanted:"Ready",initialRevision:base,epoch}
  const noProof=["accepted","decline","counter","aba","switch","moved"].includes(k),status=noProof?"settled":k==="unknown"?"unknown":k==="pending"?"pending":k==="declined"?"refused":"applied"
  const changes=status==="applied"?1:status==="refused"?0:null
  store.exec("BEGIN;DELETE FROM facts;DELETE FROM journal");store.prepare("INSERT INTO facts VALUES(?,?,?,?,?,?)").run(key,inst,"button",before,base,epoch)
  if(value!==before)store.prepare("UPDATE facts SET value=?,revision=? WHERE k=?").run(value,revision,key)
  store.prepare("INSERT INTO journal VALUES(?,?,?,?,?,?)").run(op,status,changes,value,revision,epoch);store.exec("COMMIT")
  const html=`<button id="record" data-pulse-id="${key}" data-pulse-instance="${inst}" data-pulse-state="${value}">同一外观</button><button data-pulse-id="other" data-pulse-instance="other" data-pulse-state="Ready">同一外观</button>`
  const page=async script=>{const reply=await host.tool("browser_evaluate",{script});return reply.result}
  const init=["const a=document.documentElement.dataset;a.pulseVersion='v1';a.pulseContext='test';a.pulseSource='s1';a.pulseRevision="+JSON.stringify(String(revision)),"document.body.innerHTML="+JSON.stringify(html),"const el=document.getElementById('record')"]
  const mutate={replaced:"el.dataset.pulseInstance='substitute'",duplicate:"document.body.append(el.cloneNode(true))",hidden:"document.body.insertAdjacentHTML('beforeend','<div style=position:fixed;inset:0;opacity:0.01;background:black></div>')",foreign:"a.pulseSource='other'",truncated:"for(let i=0;i<35;i++)document.body.append(document.createElement('button'))"}
  await page([...init,mutate[k]??"","true"].join(";"))
  const mark=(what,data={})=>logs.push({what,ms:elapsed(),...data})
  let count=0;const pending=Promise.withResolvers(),ack=Promise.withResolvers()
  const timing=(offset=0,age=0)=>{const now=performance.now();return {sentMs:now,receivedMs:performance.now(),sampleMs:now+offset-age,remoteMs:now+offset}}
  const drop=host.ctx.get("pulseObservations").registerReader({name:"orders",verification:true,open:async({purpose})=>{
    assert.equal(purpose,"verify");mark("open");return {binding:bindings,verification:{...intent,clock:"remote",origin:k==="alias"?origin+".invalid":origin},
      async read({signal,text}){
        signal.throwIfAborted();assert.equal(text,false);const r=view.prepare("SELECT * FROM facts WHERE k=?").get(key);mark("read",{revision:r.revision,owner:r.owner,state:r.value})
        return {binding:bindings,revision:r.revision,owner:r.owner,items:[{key:r.k,instance:r.inst,role:r.role,state:r.value}],clock:timing(0,k==="clock"?380:0)}
      },
      async resolveOperation({challenge,signal}){
        assert.ok(!seen.includes(challenge));seen.push(challenge);count++;const a=receipts.prepare("SELECT * FROM journal WHERE op=?").get(op);mark("journal",{status:a.state,revision:a.revision})
        if(k==="stop"){pending.resolve();await ack.promise}
        if(k==="delay")await later(370,null,{signal})
        if(k==="late")store.exec("UPDATE facts SET owner=owner+1")
        if(k==="change")await page("document.getElementById('record').dataset.pulseState='Changed';true")
        if(k==="misroute")await page("history.replaceState({},'','/change-"+seed+"');true")
        if(k==="reload"){await host.tool("browser_navigate",{url:origin+"/"});await page([...init,"true"].join(";"))}
        if(k==="reordered")await page("document.body.append(document.getElementById('record'));true")
        return {...intent,binding:bindings,challenge:k==="earlier"?randomUUID():challenge,operation:k==="copy"?"other":a.op,owner:a.owner,state:a.state,observed:a.value,changes:k==="count"?0:a.changes,revision:a.revision,clock:timing(k==="jump"?20000:0)}
      }}
  }})
  try{
    const detail=await host.tool("pulse_sense",{action:"list"});assert.deepEqual(detail.structured.verification,["orders"]);assert.equal(detail.sources.length,0)
    const command=async (s,owner=host)=>{const r=await owner.command(s);mark("reply",{kind:r.kind,text:clean(r.text)});return r}
    const cmd="verify api orders dom";let decision
    if(k==="input"){
      try{await host.tool("pulse_sense",{action:"verify",source:"orders"});throw Error("unexpected tool result")}catch(e){assert.notEqual(e.message,"unexpected tool result");decision={text:e.message,kind:"error"};mark("denied")}
    }else if(k==="lost")decision=await command(`verify dom ${key} ${inst} button ${value}`)
    else if(k==="stop"){
      const result=command(cmd);await Promise.race([pending.promise,result.then(()=>{throw Error("stopped before lookup")})]);await command("stop");decision=await result;ack.resolve()
    }else{
      decision=await command(cmd)
      if(noProof&&k!=="counter"){
        const code=decision.text.match(/verify adopt [a-f0-9]{12}/)?.[0];assert.ok(code,k+": "+clean(decision.text))
        if(k==="aba"){store.exec("UPDATE facts SET value='Revised',revision=revision+1;UPDATE facts SET value='Ready',revision=revision+1;UPDATE journal SET revision=revision+2");await page("document.documentElement.dataset.pulseRevision='"+(revision+2)+"';true");mark("restored")}
        if(k==="moved")await page("document.body.append(document.getElementById('record'));true")
        decision=await command(k==="decline"?code.replace("adopt","decline"):code,k==="switch"?shadow:host)
        if(k==="accepted"){assert.match(decision.text,/已采用/);decision=await command(cmd)}
        if(k!=="switch")assert.match((await command(code)).text,/已用过/);else await command("stop")
      }
    }
    const expect=plan.scenes[k][1];assert.match(decision.text,checks[expect],`${k}: ${clean(decision.text)}`)
    assert.equal(decision.text.includes("本次操作已生效"),expect==="applied");assert.equal((await host.tool("pulse_sense",{action:"list"})).sources.length,0)
    const final=view.prepare("SELECT * FROM facts").all();assert.equal(final.length,1);assert.equal(final[0].value,value);assert.equal(final[0].owner,epoch+Number(k==="late"));assert.equal(final[0].revision,revision+(k==="aba"?2:0))
    return {seed,k,expected:expect,decision:clean(decision.text),kind:decision.kind,logs,count,elapsed:elapsed()}
  }finally{ack.resolve();drop()}
}
try{
  server.listen(0,"127.0.0.1");await once(server,"listening");const origin="http://127.0.0.1:"+server.address().port
  host=await hostAt(join(temp,"main"));shadow=await hostAt(join(temp,"second"));await host.ctx.plugin(await import(extension))
  assert.equal((await host.tool("browser_status")).open,false);active=true;await host.tool("browser_open",{mode:"playwright",headless:true});await host.tool("browser_navigate",{url:origin+"/"})
  for(const seed of plan[group==="pilot"?"pilot":"seeds"]){for(const k of Object.keys(plan.scenes))records.push(await scenario(seed,k,origin));console.log(seed,records.length)}
  assert.deepEqual(frozen,await hashes());await writeFile(group+".json",JSON.stringify({hashes:frozen,records},null,1)+"\n",{flag:"wx"})
}finally{
  try{if(active)await host.tool("browser_close")}finally{await host?.close();await shadow?.close();view.close();receipts.close();store.close();server.close();server.closeAllConnections();assert.equal(dirname(temp),tmpdir());assert.match(basename(temp),/^pulse50-edge-/);await rm(temp,{recursive:true,force:true,maxRetries:3})}
}
