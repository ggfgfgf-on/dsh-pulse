import {fork} from "node:child_process"
import {once} from "node:events"
import {mkdtempSync,realpathSync,rmSync} from "node:fs"
import {basename,dirname,join} from "node:path"
import {tmpdir} from "node:os"
import {DatabaseSync} from "node:sqlite"
import {setTimeout as sleep} from "node:timers/promises"
import assert from "node:assert/strict"
import {planHandoff} from "../../authoring/handoff.js"
import {HandoffLedger} from "../../authoring/handoff-ledger.js"
import {fixture,FixtureApp} from "./service.mjs"

const marker="pulse-handoff-",host="host.sqlite",service="service.sqlite"
const cases=["before-acceptance","after-acceptance","after-commit","late-takeover"]

async function child(cut){
  const dir=realpathSync(process.cwd())
  assert.equal(dirname(dir),realpathSync(tmpdir()))
  assert.ok(basename(dir).startsWith(marker)&&cases.includes(cut)&&process.send)
  const ledger=new HandoffLedger(join(dir,host)),app=new FixtureApp(join(dir,service))
  const adapter={read:()=>app.read(),resolve:q=>app.resolve(q),async dispatch(intent){
    if(cut!=="before-acceptance")assert.equal(app.enqueue(intent),true)
    if(cut==="after-commit")assert.equal(app.settle(intent.step,intent.attempt),true)
    process.send({cut,step:intent.step})
    // Block before the coordinator receives any acknowledgment; parent kills only this process.
    await once(process,"message")
  }}
  const reply=await ledger.run({...fixture(),adapter,approve:()=>true})
  assert.fail(`expected hard interruption, got ${reply.status}`)
}

async function interrupt(dir,cut,step){
  const controller=fork(new URL(import.meta.url),["--fixture-child",cut],{cwd:dir,stdio:["ignore","ignore","inherit","ipc"]})
  let checkpoint=null
  controller.once("message",message=>{checkpoint=message;controller.kill("SIGKILL")})
  const timeout=setTimeout(()=>controller.kill("SIGKILL"),12000)
  try{
    const [exitCode,signal]=await once(controller,"exit")
    assert.deepEqual(checkpoint,{cut,step})
    assert.ok(signal==="SIGKILL"||exitCode===1)
    const db=new DatabaseSync(join(dir,host),{readOnly:true})
    try{
      const rows=db.prepare("SELECT step,attempt FROM handoff_intent WHERE state='intent'").all()
      assert.equal(rows.length,1);assert.equal(rows[0].step,step);assert.equal(rows[0].attempt,1)
    }finally{db.close()}
    return {exitCode,signal}
  }finally{clearTimeout(timeout)}
}

function fixtureDir(){
  const dir=mkdtempSync(join(tmpdir(),marker))
  const open=()=>{
    const ledger=new HandoffLedger(join(dir,host)),app=new FixtureApp(join(dir,service))
    const run=(opts={})=>ledger.run({...fixture(),adapter:app,...opts})
    return {ledger,app,run,close(){ledger.close();app.close()}}
  }
  return {dir,open,clear:()=>rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:180})}
}

async function crashCase(cut,step){
  const {dir,open,clear}=fixtureDir()
  const start=performance.now()
  try{
    if(step===2){
      const first=open()
      try{assert.equal((await first.run({approve:()=>true})).status,"advanced")}finally{first.close()}
    }
    const crash=await interrupt(dir,cut,step)
    const x=open()
    try{
      let prompts=0
      const retry=async()=>{
        const r=await x.run({approve:()=>{prompts++;return true}})
        assert.equal(r.dispatched,false);assert.equal(prompts,0)
        return r
      }
      const before=x.app.counts()
      assert.equal(before.writes,step-1+Number(cut==="after-commit"))
      assert.equal(before.attempts,step-1+Number(cut!=="before-acceptance"))
      if(cut!=="after-commit"){
        assert.equal((await retry()).status,"pending")
        assert.equal((await retry()).status,"pending")
      }
      if(cut==="after-acceptance"||cut==="late-takeover"){
        if(cut==="late-takeover"){x.ledger.stop(fixture());x.app.takeover()}
        await sleep(20)
        assert.equal(x.app.settle(step),cut==="after-acceptance")
        assert.equal(x.app.settle(step),false)
      }
      const result=await retry()
      const applied=cut==="after-acceptance"||cut==="after-commit"
      assert.equal(result.status,applied?(step===2?"done":"advanced"):"pending")
      assert.equal(result.completed,step-1+Number(applied))
      const after=x.app.counts()
      assert.equal(after.writes,result.completed);assert.equal(after.attempts,before.attempts)
      return {cut,step,crash,after,status:result.status,reason:result.reason,
        completed:result.completed,recoveryPrompts:prompts,durationMs:Math.round(performance.now()-start)}
    }finally{x.close()}
  }finally{clear()}
}

async function normalCase(fault){
  const {open,clear}=fixtureDir()
  const x=open(),start=performance.now(),queryKeys=new Set()
  let prompts=0,attempts=0,duplicate=0,wrongTarget=0,reads=0,delivered=false
  const adapter={
    read(){
      const table=x.app.read();if(++reads%2)table.tables.target.rows.reverse()
      return table
    },
    dispatch(intent){
      attempts++
      const key=intent.step===1?"B":"D"
      if(intent.key!==key)wrongTarget++
      if(queryKeys.has(intent.step))duplicate++
      queryKeys.add(intent.step)
      x.app.dispatch(intent)
      if(fault==="disconnect"&&intent.step===1)throw Error("transport lost")
    },
    resolve(q){
      const reply=x.app.resolve(q)
      if(!delivered&&fault==="wrong-proof")return {...reply,step:2}
      if(!delivered&&fault==="withheld")return null
      return reply
    },
  }
  const run=()=>x.run({adapter,approve:()=>{prompts++;return true}})
  try{
    const proposal=planHandoff(fixture().tables)
    assert.deepEqual(proposal.changes.map(v=>v.key),["B","D"])
    assert.equal(proposal.matched,1);assert.equal(proposal.already,1)
    let reply=await run()
    if(["wrong-proof","withheld","disconnect"].includes(fault)){
      assert.equal(reply.status,"pending");assert.equal(reply.completed,0)
      delivered=true;reply=await run()
      assert.equal(reply.dispatched,false);assert.equal(prompts,1)
    }
    assert.equal(reply.status,"advanced");assert.equal(reply.completed,1)
    if(fault==="changed-goal")x.ledger.stop(fixture())
    reply=await run()
    const completed=fault==="changed-goal"?1:2
    assert.equal(reply.status,completed===1?"stopped":"done")
    assert.equal(prompts,completed);assert.equal(attempts,completed)
    assert.equal(reply.completed,completed);assert.equal(wrongTarget+duplicate,0)
    assert.equal((await run()).dispatched,false);assert.equal(prompts,completed)
    assert.equal(x.app.counts().writes,completed)
    const {target}=x.app.read().tables
    assert.deepEqual(Object.fromEntries(target.rows.map(row=>[row.key,row.value])),{
      A:"preserve",B:"ready-b",C:"ready-c",D:completed===1?"empty-d":"ready-d",
    })
    return {fault,status:reply.status,completed,reads,approvals:prompts,attempts,duplicate,wrongTarget,
      durationMs:Math.round((performance.now()-start)*100)/100}
  }finally{x.close();clear()}
}

if(process.argv[2]==="--fixture-child"){
  await child(process.argv[3])
}else{
  assert.equal(process.argv.length,2,"unexpected arguments")
  const faults=["normal","withheld","wrong-proof","disconnect","changed-goal"]
  const runs=[],crashes=[]
  for(const fault of faults)runs.push(await normalCase(fault))
  for(const step of [1,2])for(const cut of cases)crashes.push(await crashCase(cut,step))
  console.log(JSON.stringify({mode:"synthetic-independent-sqlite",nativeBusinessReceipts:false,
    fullTransfers:runs.filter(r=>r.status==="done").length,hardInterruptions:crashes.length,
    unproven:crashes.filter(r=>r.status==="pending").length,runs,crashes}))
}
