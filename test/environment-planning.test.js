import test from "node:test"
import assert from "node:assert/strict"
import {request} from "../authoring/sense/timeline.js"
import {preflightEnvironment,Environments} from "../authoring/sense/environment.js"
import {compareStep,observedTrend,planRoute} from "../authoring/sense/environment-route.js"
import {rememberSample,responseModel} from "../authoring/sense/environment-memory.js"

// Pure planning and evidence classification only. No grant, device or step.
const fields=[{name:"level",unit:"pct",min:0,max:100},{name:"mode",unit:"index",min:0,max:2}]
const actions=[{name:"adjust",field:"level",maxDelta:10,tolerance:.5,confirmReads:2,
  guards:[{field:"mode",min:1,max:2}]},{name:"select",field:"mode",maxDelta:1,tolerance:0}]
const contract={kind:"device",label:"Scale",fields,actions,maxReads:32}
const goals=[{action:"adjust",unit:"pct",value:25},{action:"select",unit:"index",value:1}]
const readings=(value,mode=0)=>[{name:"mode",unit:"index",value:mode},{name:"level",unit:"pct",value}]
function parse(input){return request.parse({action:"environmentPlan",input}).input}
const plan=options=>preflightEnvironment(parse({contract,goals,initial:readings(0),...options}))

test("planning never treats a proposed step as an observation or a grant",()=>{
  assert.equal(plan({}).reason,"guard");assert.equal(plan({}).next,"revise-plan")
  const result=plan({order:"guards"})
  assert.deepEqual(result.sequence,[2,1]);assert.equal(result.steps.length,4)
  assert.equal(result.steps.at(-1).expected,25)
  assert.equal(result.steps[0].action,"select")
  assert.ok(result.steps.every(s=>Math.abs(s.target-s.before)<=actions.find(a=>a.name===s.action).maxDelta))
  assert.equal(result.physicalDispatch,false);assert.equal(result.authorized,false)
  assert.equal(result.observed,false);assert.equal(result.proposal,undefined)
})

test("unknown, repeated, mismatched and unreachable goals fail closed",()=>{
  const adjust=goals[0]
  for(const [x,reason] of [[{unit:"kg"},"unit-mismatch"],[{action:"bogus"},"unknown-action"],[{value:101},"outside-envelope"]])
    assert.equal(plan({goals:[{...adjust,...x}]}).reason,reason)
  assert.equal(plan({goals:[adjust,adjust]}).reason,"duplicate-field")
  assert.equal(plan({goals:[adjust],order:"guards"}).reason,"blocked-dependencies")
  assert.equal(plan({goals:[adjust],initial:readings(5,1),maxSteps:1}).reason,"step-budget")
  assert.equal(plan({initial:readings(140)}).reason,"initial-readings")
  assert.equal(plan({goals:[adjust],initial:readings(25,1)}).withinTolerance,true)
  assert.throws(()=>plan({maxSteps:13}))
  assert.equal(plan({goals:[adjust],initial:readings(0,1),contract:{...contract,maxReads:1}}).reason,"verification-budget")
  assert.equal(plan({goals:[adjust,{...goals[1],value:0}],initial:readings(0,1)}).reason,"final-guard")
})

test("multi-step capacity and measured response are charged per step",()=>{
  const input=parse({contract:{...contract,kind:"simulation"},goals:[goals[0]],initial:readings(0,1)})
  const base=preflightEnvironment(input)
  assert.equal(base.minimumReads,12)
  assert.equal(plan({contract:{...input.contract,maxReads:11},goals:input.goals,initial:input.initial}).reason,"verification-budget")
  const samples=new Map()
  assert.equal(rememberSample(samples,base.steps[0],-1),false)
  assert.equal(rememberSample(samples,base.steps[0],5),true)
  const model=responseModel(samples,null)
  assert.equal(model.adjust,.5)
  const next=planRoute({...input.contract,maxReads:64},input.goals,readings(5,1),12,model)
  assert.equal(next.steps[0].expected,10);assert.ok(Math.abs(next.steps.at(-1).residual)<=.5)
  assert.ok(next.steps.every(s=>s.target<=25))
})

test("feedback distinguishes deviation, no progress, reversal and collateral changes",()=>{
  const c=parse({contract,goals}).contract
  const [step]=plan({goals:[goals[0]],initial:readings(0,1)}).steps
  const compare=(n,m=1)=>compareStep(c,step,{sequence:1,at:0,readings:readings(0,1)},{sequence:2,at:30,readings:readings(n,m)})
  for(const [n,state] of [[0,"no-progress"],[5,"prediction-error"],[10,"progress"],[11,"unexpected-direction"]]){
    const result=compare(n);assert.equal(result.state,state);assert.equal(result.causal,false);assert.equal(result.mayReplay,false)
  }
  assert.equal(compare(10,2).state,"other-fields-changed")
})

test("short trends reject stale samples, long horizons, reversals and overflow",()=>{
  const c=parse({contract,goals}).contract
  const frames=(values)=>values.map((v,i)=>({readings:readings(v,1),sequence:i+1,at:10*i}))
  const trend=(vs,h=10,now=20)=>observedTrend(c,frames(vs),h,now)
  assert.equal(trend([1,2]).reason,"need-three-readings")
  assert.equal(trend([1,2,3]).estimates[0].predicted,4)
  assert.equal(trend([1,2,3],30).reason,"horizon")
  assert.equal(trend([1,2,3],10,300).reason,"stale-history")
  assert.equal(trend([1,2,3],10,30).reason,"expired-forecast")
  assert.equal(trend([1,2,1]).estimates[0].withheld,"reversal")
  assert.equal(trend([94,97,100]).estimates[0].predicted,null)
})

test("physical ports cannot accept writes; a dry plan cannot authorize or attach",async()=>{
  const host=new Environments(),agent={},signal=new AbortController().signal
  const input=parse({contract,goals,initial:readings(0),order:"guards"})
  const source={binding:"no-write",contract:input.contract,read:()=>assert.fail("unexpected read"),valid:()=>true}
  try{
    assert.throws(()=>host.offer(agent,"scope",{...source,apply:()=>{}},signal),/device-observation-only/)
    assert.throws(()=>host.offer(agent,"scope",{...source,contract:{...contract,kind:"simulation"}},signal),/use-createSimulation/)
    const lease=host.offer(agent,"scope",source,signal)
    const invoke=(action,workspace="scope")=>host.invoke(agent,workspace,{action,source:lease.source},signal,async()=>{})
    await assert.rejects(invoke("simulateStep"),/simulation-scope/)
    await assert.rejects(invoke("environmentRead","elsewhere"),/environment-scope/)
    await assert.rejects(invoke("environmentReconcile"),/environment-no-pending/)
    const status=await invoke("environmentStatus")
    assert.equal(status.issued,false);assert.equal(status.remainingReads,contract.maxReads)
    assert.equal(status.physicalDispatch,false);assert.equal(status.proposalActive,false)
    lease.revoke();assert.equal(host.active(agent),false)
  }finally{await host.close()}
})

test("only environment requests with explicit references pass schema checks",()=>{
  const source="d0000000-0000-4000-8000-000000000000"
  const route={action:"environmentRoute",input:{goals},source}
  const parsed=request.parse(route)
  assert.equal(parsed.input.order,"listed");assert.equal(parsed.input.useExperience,false)
  assert.throws(()=>request.parse({...route,input:{...route.input,initial:readings(0)}}))
  assert.throws(()=>request.parse({action:"environmentNext",source}))
  assert.throws(()=>request.parse({action:"environmentMemory",source,clear:false}))
})

test("read-only host clock: a comparison consumes a fresh reading and cannot replay",async()=>{
  const host=new Environments(),agent={},signal=new AbortController().signal
  const clock={kind:"device",label:"LocalClock",fields:[{name:"elapsed",unit:"ms",min:0,max:1e9}],
    actions:[{name:"observe",field:"elapsed",maxDelta:1e9,tolerance:0}],maxAgeMs:500}
  const start=performance.now()
  const lease=host.offer(agent,"local",{contract:clock,binding:"clock",valid:()=>true,read:({after})=>{
    const at=performance.now()
    return {binding:"clock",sequence:after+1,at,readings:[{name:"elapsed",unit:"ms",value:at-start}]}
  }},signal)
  const call=body=>host.invoke(agent,"local",request.parse({source:lease.source,...body}),signal,async()=>{})
  try{
    const plan=await call({action:"environmentRoute",input:{goals:[{action:"observe",unit:"ms",value:1e9}]}})
    assert.equal(plan.phase,"observe-only");assert.equal(plan.proposal,undefined)
    const compare={action:"environmentCompare",continueFrom:plan.continueFrom}
    const result=await call(compare)
    assert.ok(result.toSequence>result.fromSequence);assert.equal(result.causal,false)
    assert.equal(result.physicalDispatch,false);assert.equal(result.state,"prediction-error")
    await assert.rejects(call(compare),/comparison-expired/)
    const status=await call({action:"environmentStatus"})
    assert.equal(status.remainingReads,6);assert.equal(status.steps,0)
  }finally{await host.close()}
})

test("a holdout jump, source change or skipped sample cannot produce a smooth extrapolation",()=>{
  const c=parse({contract,goals}).contract
  const frames=[1,2,25].map((v,i)=>({at:i*10,binding:"a",sequence:i+1,readings:readings(v,1)}))
  const trend=()=>observedTrend(c,frames,10,20)
  const unstable=trend().estimates[0];assert.equal(unstable.withheld,"unsteady-motion");assert.equal(unstable.predicted,null)
  frames[2].readings=readings(3,1);assert.equal(trend().estimates[0].predicted,4)
  frames[2].sequence=4;assert.equal(trend().reason,"source-gap")
  frames[2].sequence=3;frames[2].binding="b";assert.equal(trend().reason,"source-gap")
})
