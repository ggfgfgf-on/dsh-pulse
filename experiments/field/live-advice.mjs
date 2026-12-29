// Exercise the real DSH command and pulse_sense handlers with a disposable order service.
import {open} from "../live-models/dsh-host.mjs"
import {orderApp} from "./order-app.mjs"
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"

const dir=await mkdtemp(join(tmpdir(),"pulse-live-orders-"))
const app=orderApp(dir);let host,release
try{
  const examples=[]
  for(let i=0;i<3;i++)for(const path of [["inspect","save"],["forward","finalize"]]){
    const run=`example-${i}-${path[0]}`,layout=["grid","list","cards"][i],task=app.order(run,layout)
    for(const action of path)examples.push({...await task.step(action),run,layout})
  }
  const input={training:examples.slice(0,8),holdout:examples.slice(8),goal:"stored"}
  host=await open(join(dir,"host"),"fixture:plan-live")
  const cmd=async rawInput=>{
    const res=await host.ctx.commands.find(host.agent,"pulse").handler({agent:host.agent,rawInput,signal:AbortSignal.timeout(4000)})
    assert.equal(res.kind,"success");return res.text
  }
  const binding={instance:"warehouse-app",version:"1",context:"warehouse"}
  let reads=0,task,generation=1,replaced=false
  const install=()=>host.ctx.get("pulseObservations").registerReader({name:"orders",open:()=>({
    binding,get generation(){return generation},
    read({text}){
      assert.ok(text);reads++;const {revision,...item}=task.state()
      return {binding,revision,items:[{...item,...(replaced?{instance:"replacement"}:{}),label:"订单复核",box:[30,30,360,130]},
        {key:"other",instance:"hidden-detail",role:"order",state:"other",label:"隔离字段",box:[20,300,380,400]}]}
    }
  })})
  release=install()
  const grant=async()=>{
    await cmd("listen api orders text")
    const result=await host.sense({action:"list"});assert.equal(result.sources.length,1)
    return result.sources[0].source
  }
  const plan=async (previous,blocked=[])=>{
    const source=await grant(),params={action:"planLive",source,target:{role:"order",label:"订单复核"},input:{...input,blocked}}
    if(previous)params.continueFrom=previous.continuation
    const before=reads,r=await host.sense(params)
    assert.ok(!r.authorized&&!r.verified&&r.requiresFreshReview);assert.doesNotMatch(JSON.stringify(r),/hidden-detail|隔离字段|订单复核|instance-order|example-|box/)
    assert.equal((await host.sense({action:"list"})).sources.length,0)
    assert.equal(reads-before,r.reason==="expired-plan"?0:2)
    return r
  }
  const rows=[]
  for(let i=0;i<8;i++){
    task=app.order("order-"+i);const corrected=i%2===1
    const first=await plan();assert.equal(first.status,"candidate");assert.equal(first.steps.length,2)
    let selected=first
    if(corrected){
      task.revise();selected=await plan(first,[first.steps[0].action]);assert.equal(selected.status,"candidate")
      assert.notEqual(first.steps[0].action,selected.steps[0].action);assert.ok(selected.replanned)
    }
    // Only the fixture owns this decision. A returned action string is never executed as code.
    const expected=selected.steps[0].action==="inspect"?["inspect","save"]:["forward","finalize"]
    assert.deepEqual(selected.steps.map(s=>s.action),expected)
    const a=await task.step(expected[0]);const next=await plan(selected)
    assert.equal(next.status,"candidate");assert.equal(next.steps.length,1);assert.equal(next.steps[0].action,expected[1])
    const b=await task.step(expected[1]);const final=await plan(next);assert.equal(final.reason,"already-at-goal")
    const row={corrected,steps:expected,predictions:selected.steps.map(s=>s.predicted),observed:[a.after.state,b.after.state],
      revisions:[selected.observedRevision,next.observedRevision,final.observedRevision],terminal:final.reason}
    assert.deepEqual(row.observed,row.predictions);rows.push(row)
  }
  const faults={}
  for(const name of ["same-revision","replaced","generation","reregister","stop"]){
    task=app.order("case-"+name);const a=await plan()
    if(name!=="same-revision")task.revise()
    if(name==="replaced")replaced=true
    if(name==="generation")generation++
    if(name==="reregister"){release();release=install()}
    if(name==="stop")await cmd("stop")
    const b=await plan(a);assert.equal(b.status,"abstain");assert.equal(b.steps.length,0);faults[name]=b.reason;replaced=false
  }
  const report={host:"isolated DSH",input:"generated orders",approvals:"fixture only",training:8,holdout:4,rows,reads,faults}
  console.log(JSON.stringify({orders:rows.length,corrected:rows.filter(r=>r.corrected).length,reads,faults}))
  if(process.argv.includes("--record")){
    const folder=new URL("../../results/stop-transport/",import.meta.url);await mkdir(folder,{recursive:true})
    await writeFile(new URL("advice.json",folder),JSON.stringify(report,null,2)+"\n",{flag:"wx"})
  }
}finally{release?.();if(host)await host.close();app.close();await rm(dir,{recursive:true,force:true,maxRetries:5})}
