import {DatabaseSync} from "node:sqlite"
import {createInterface} from "node:readline"
import {join,dirname,basename} from "node:path"
import {realpathSync} from "node:fs"
import {tmpdir} from "node:os"
import {randomUUID} from "node:crypto"
import assert from "node:assert/strict"
import {open} from "../authoring/host.mjs"
import {compile,next,locate,observe,same} from "./graph.mjs"

const root=realpathSync(process.cwd());assert.equal(dirname(root),realpathSync(tmpdir()));assert.match(basename(root),/^pulse47-app-[a-zA-Z0-9_-]+$/)
const session=randomUUID(),db=new DatabaseSync(join(root,"local.sqlite"))
db.exec("PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,state TEXT NOT NULL)")
const host=await open(join(root,"host-"+session),"fixture:ordinary",session,{openPanel:async()=>{throw Error("not a capture")}})
const tool=host.ctx.tools.get("pulse_rule",host.agent),call=args=>tool.execute(args,{agent:host.agent,signal:AbortSignal.timeout(4000)})
assert.ok((await call({action:"list"})).guide.includes("outcomeProbe"))
let ticket=null,permission=null
const freshId=()=>randomUUID().replaceAll("-","")
function store(t){db.prepare("INSERT OR REPLACE INTO jobs VALUES(?,?)").run(t.id,JSON.stringify(t))}
const current=t=>next(t.nodes,t.done)[0]
function accept(t,node,method){
  assert.ok(node.enabled&&!t.done.includes(node.id)&&node.needs.every(k=>t.done.includes(k)))
  const cell=locate(t.base[node.app],node.record,node.instance,node.field);assert.equal(cell.binding,"same")
  t.base[node.app][cell.row][cell.col]=node.target;t.done.push(node.id);t.methods.push(method)
  t.dispatch="none";t.pending=null;ticket=null;permission=null;store(t)
}
function stop(t,reason){t.state=reason;permission=null;ticket=null;store(t);return {result:reason}}
async function handle(q){
  if(q.action==="exit")process.exit(75)
  if(q.action==="init"){
    assert.ok(!db.prepare("SELECT 1 FROM jobs WHERE id=?").get(q.id))
    const nodes=compile(q.goals,q.before),t={id:q.id,nodes,base:q.before,state:"running",signal:"run",view:0,done:[],methods:[],dispatch:"none",pending:null}
    ticket=null;permission=null;store(t);return {nodes}
  }
  const t=JSON.parse(db.prepare("SELECT state FROM jobs WHERE id=?").get(q.id).state);assert.equal(t.id,q.id)
  if(q.action==="read")return {state:t.state,done:t.done,methods:t.methods,dispatch:t.dispatch,session}
  if(t.state!=="running")return {result:t.state}
  if(q.action==="next"){
    if(t.dispatch!=="none")return {result:"blocked",node:t.pending}
    if(!same(q.files,t.base))return stop(t,"conflict")
    if(t.signal!=="run")return stop(t,"stopped")
    const ready=next(t.nodes,t.done),n=ready[0]
    if(!n)return stop(t,t.methods.includes("adopted")?"adopted":"done")
    if(!n.enabled){t.done.push(n.id);t.methods.push("skipped");store(t);return {result:"skip",node:n.id}}
    const cell=locate(t.base[n.app],n.record,n.instance,n.field);assert.equal(cell.binding,"same")
    return {result:"check",node:n.id,ready:ready.map(a=>a.id),app:n.app,row:cell.row,col:cell.col,mode:n.mode,expected:n.target,before:cell.value}
  }
  const n=current(t);assert.ok(n&&n.enabled)
  if(q.action==="check"){
    if(!same(q.files,t.base)||!same(q.application,t.base[n.app])||t.dispatch!=="none")return stop(t,"conflict")
    const cell=locate(t.base[n.app],n.record,n.instance,n.field)
    if(n.mode==="read"||n.target===cell.value){accept(t,n,n.mode==="read"?"read":"already");return {result:n.mode==="read"?"read":"already"}}
    permission={id:q.id,node:n.id,session,nonce:freshId()};return {result:"confirm",permission:permission.nonce}
  }
  if(q.action==="dispatch"){
    if(!permission||permission.id!==t.id||permission.session!==session||permission.node!==n.id||permission.nonce!==q.permission||t.dispatch!=="none")return {result:"denied"}
    permission=null;if(!same(q.files,t.base))return stop(t,"conflict")
    const cell=locate(q.files[n.app],n.record,n.instance,n.field);assert.ok(cell.binding==="same"&&cell.value===n.before)
    t.pending=n.id;t.dispatch="uncertain";store(t);return {result:"intent",app:n.app,row:cell.row,col:cell.col,value:n.target}
  }
  if(q.action==="diagnose"){
    assert.ok(t.dispatch==="uncertain"&&t.pending===n.id);permission=null;ticket=null
    t.view++;if(q.signal!=="run"){assert.ok(["stop","change"].includes(q.signal));t.signal=q.signal}
    const sample=observe({...t,dispatch:q.reply?"returned":"uncertain",session},n,q.application,q.files)
    const result=await call({action:"outcomeProbe",sample});assert.ok(!result.actionable&&!result.canResend&&result.attribution==="unproven")
    if(result.result==="satisfied"&&q.reply){accept(t,n,"returned")}else if(result.canAdopt){
      ticket={id:t.id,key:freshId(),context:sample.context,files:q.files,application:q.application};store(t)
    }else stop(t,result.result)
    return {result:result.result,diagnosis:result,offer:ticket?.key??null,sample}
  }
  if(q.action==="decision"){
    if(!ticket||ticket.id!==t.id||ticket.key!==q.key||t.dispatch!=="uncertain"||t.signal!=="run"||n.mode!=="set")return {result:"denied"}
    const offer=ticket;ticket=null
    if(!same(offer.files,q.files)||!same(q.application,offer.application))return stop(t,"conflict")
    const sample=observe({...t,session},n,q.application,q.files);sample.decision={...offer.context,choice:q.choice,observed:sample.application}
    const result=await call({action:"outcomeProbe",sample});assert.ok(!result.actionable&&!result.canResend&&result.attribution==="unproven")
    if(result.result==="adopted")accept(t,n,"adopted");else stop(t,result.result)
    return {result:result.result,diagnosis:result}
  }
  if(q.action==="hold")return stop(t,"review")
  throw Error("unknown operation")
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity});const send=x=>process.stdout.write(JSON.stringify(x)+"\n")
send({ready:true,session});let count=0
try{for await(const line of input){assert.ok(++count<=5500&&line.length<60000);const q=JSON.parse(line);if(q.action==="close")break
  try{send(await handle(q))}catch(e){send({failure:e.stack?.slice(0,1100)??String(e)})}
}}finally{db.close();await host.close()}
