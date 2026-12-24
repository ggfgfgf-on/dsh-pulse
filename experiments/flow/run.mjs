import {mkdtemp,rm} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {withGrid} from "./grid.mjs"
import {cutAfterSave,withOffice} from "./host.mjs"
import {planHandoff} from "../../authoring/handoff.js"
import {HandoffLedger} from "../../authoring/handoff-ledger.js"
import {FlowReview} from "../../authoring/flow.js"

const ms=start=>Math.round((performance.now()-start)*1000)/1000
const timer=performance.now(),cpu=process.cpuUsage()
const order=Number(process.argv[3]??0)
assert.ok(Number.isInteger(order)&&order>=0&&order<6)
if(![3,4].includes(process.argv.length)||process.argv[2]!=="--isolated-office"||process.platform!=="win32")
  throw Error("Use --isolated-office on Windows with Word and Excel closed")

async function experiment(page,{initial,excel,word},ask){
  const root=await mkdtemp(join(tmpdir(),"pulse-chain-"))
  const ledgerPath=join(root,"handoff.sqlite")
  let ledger=new HandoffLedger(ledgerPath),serial=0,delay=false
  const saves=[],approvals=[],timeline=[],faults=[],queries=[],phases=[]
  const phase=(id,started)=>phases.push({id,ms:ms(started),saves:saves.length})
  const sample=async(action="read")=>{
    const frame=await page(action)
    timeline.push({action,seq:frame.sequence,revision:frame.table.revision,visible:frame.visible,complete:frame.complete,
      keys:frame.table.rows.map(v=>v.key),instances:frame.table.rows.map(v=>v.instance)})
    return frame
  }
  const tablesFor=(books,web)=>({left:books.base,right:web||books.inbox,target:web?books.inbox:books.report})
  const job=(operation,tables)=>({scope:"fixture",owner:1,operation,tables})
  function pipeline(task,options={}){
    const web=task.tables.right.binding.instance==="queue"
    const adapter={
      async read({signal}){
        const docs=await ask("read"),frame=web?await sample():null
        signal.throwIfAborted()
        if(web)assert.ok(frame.complete&&frame.visible)
        return {owner:1,tables:tablesFor(docs,frame?.table)}
      },
      async dispatch(intent,{signal}){
        signal.throwIfAborted()
        const response=await ask("dispatch",intent)
        saves.push({operation:task.operation,step:intent.step,...response})
      },
      async resolve({signal,...query}){
        signal.throwIfAborted()
        const proof=delay?null:await ask("resolve",query)
        queries.push({operation:query.operation,step:query.step,available:!!proof})
        return proof
      }
    }
    const gate=new FlowReview({...task,completed:options.completed??0,
      read:async()=>{
        if(web)return sample()
        const at=performance.now();return {sequence:++serial,at,complete:true,visible:true,table:(await ask("read")).inbox}
      },
      approve:async intent=>{
        const item={operation:task.operation,step:intent.step,key:intent.key,scripted:true,accepted:false}
        approvals.push(item)
        if(options.hook)await options.hook(gate,intent)
        if(gate.signal.aborted)return false
        item.accepted=true;return true
      }
    })
    const approve=async(intent,context)=>{
      const n=approvals.length
      const approved=await gate.review(intent,context)
      if(approvals.length>n)approvals[n].fresh=approved
      return approved
    }
    return {gate,adapter,approve,async run(review=true){
      const result=await ledger.run({...task,adapter,signal:gate.signal,...(review?{approve}:{})})
      if(gate.signal.aborted)ledger.stop(task)
      return result
    }}
  }
  try{
    let at=performance.now()
    const direct=job("copy",tablesFor(initial)),first=pipeline(direct)
    const plan=planHandoff(direct.tables)
    assert.deepEqual(plan.changes.map(x=>x.key),["K01"])
    assert.equal((await first.run(false)).status,"ready");assert.equal(saves.length,0)
    assert.equal((await first.run()).status,"done");assert.equal(saves.length,1)
    phase("excel-word",at);at=performance.now()
    for(let i=0;i<order;i++)await sample("reorder")
    const original=await sample(),before=await ask("read")
    for(const action of ["duplicate","hide","replace","stop"]){
      const began=performance.now()
      const trial=job("negative-"+action,tablesFor(before,original.table)),prior=saves.length
      const x=pipeline(trial,{hook:async gate=>{
        if(action==="stop")gate.transcript({text:"先停一下",at:performance.now(),sequence:1,final:false})
        else await sample(action)
      }})
      const result=await x.run()
      assert.equal(result.status,"stopped",JSON.stringify(result));assert.equal(saves.length,prior)
      faults.push({action,elapsedMs:ms(began),reason:x.gate.reason,writes:saves.length-prior})
      await sample("restore")
    }
    assert.deepEqual(await ask("read"),before)
    phase("negative-controls",at);at=performance.now()
    const intake=job("intake",tablesFor(before,original.table))
    const intakeReview=pipeline(intake,{hook:async(gate,intent)=>{
      if(intent.step===1)await sample("reorder")
      else gate.transcript({sequence:1,at:performance.now(),text:"改成修订版清单",final:true})
    }})
    assert.equal((await intakeReview.run()).status,"advanced")
    assert.equal((await intakeReview.run()).status,"stopped");assert.equal(intakeReview.gate.reason,"replan")
    const stale=await pipeline(intake,{completed:1}).run()
    assert.equal(stale.status,"stopped");assert.equal(saves.length,2)
    const partial=await ask("read")
    assert.equal(partial.inbox.rows.find(r=>r.key==="K02").value,"ready2")
    for(const k of ["K04","K06"])assert.equal(partial.inbox.rows.find(r=>r.key===k).value,"base"+k.at(-1))
    phase("change-instruction",at);at=performance.now()
    const corrected=await sample("correct"),second=job("rebound",tablesFor(partial,corrected.table))
    const next=pipeline(second,{hook:()=>sample("reorder")})
    assert.equal((await next.run()).status,"advanced");assert.equal((await next.run()).status,"done")
    assert.equal(saves.length,4)
    const updated=await ask("read")
    const values=view=>Object.fromEntries(view.rows.map(row=>[row.key,row.value]))
    assert.deepEqual(values(updated.inbox),values(corrected.table))
    phase("reordered-page-excel",at);at=performance.now()
    const reconcile=job("difference",tablesFor(updated))
    const diff=planHandoff(reconcile.tables)
    assert.equal(diff.matched,2);assert.equal(diff.already,2);assert.deepEqual(diff.changes.map(x=>x.key),["K02","K06"])
    const interrupted=pipeline(reconcile)
    ledger.close()
    await cutAfterSave(root,{...reconcile,adapter:interrupted.adapter,approve:interrupted.approve})
    assert.equal(saves.length,5);ledger=new HandoffLedger(ledgerPath)
    delay=true
    const after=pipeline(reconcile,{completed:1})
    const pending=await after.run(false)
    assert.equal(pending.status,"pending");assert.equal(pending.dispatched,false)
    delay=false
    const recovered=await after.run(false)
    assert.equal(recovered.status,"advanced");assert.equal(recovered.dispatched,false);assert.equal(saves.length,5)
    phase("crash-recovery",at);at=performance.now()
    const complete=await after.run()
    assert.equal(complete.status,"done");assert.equal(complete.completed,2)
    assert.equal((await after.run(false)).status,"done");assert.equal(saves.length,6)
    const {final,journal}=await ask("done")
    assert.equal(journal,6);assert.deepEqual(final.base,initial.base)
    assert.deepEqual(values(final.report),{K01:"verified1",K02:"ready2",K03:"blank3",K04:"ready4",K05:"blank5",K06:"ready6"})
    assert.deepEqual(final.inbox,updated.inbox)
    phase("two-books-word",at)
    return {schema:1,order,excel,word,source:"self-created",nativeBusinessReceipt:false,transcriptOnly:true,
      initial,final,journal,saves,phases,timeline,faults,approvals,queries,
      recovery:{hardKill:true,pending,recovered,complete},previousTurn:stale.status,elapsedMs:ms(timer)}
  }finally{ledger.close();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:150})}
}

const summary=await withGrid(page=>withOffice((versions,ask)=>experiment(page,versions,ask)))
const usage=process.cpuUsage(cpu)
summary.runner={wallMs:ms(timer),cpuMs:(usage.user+usage.system)/1000,peakRssKiB:process.resourceUsage().maxRSS}
console.log(JSON.stringify(summary))
