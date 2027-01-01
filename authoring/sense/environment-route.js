import {z} from "zod"
import {noEffect} from "./fusion.js"

// Pure projection: no source, grant, input callback or mutable simulation.
export const stepLimit=12
export const goalsSchema=goal=>z.array(goal).min(1).max(8)
export const stepCount=z.number().int().min(1).max(stepLimit)
const scope={...noEffect,physicalDispatch:false,observed:false,predictionOnly:true,next:"revise-plan"}
const fieldsOf=readings=>new Map(readings.map(r=>[r.name,r.value]))
const inRange=(value,bounds)=>value>=bounds.min&&value<=bounds.max
const near=(a,b,tolerance)=>Math.abs(a-b)<=tolerance
const guardsHold=(op,values)=>op.guards.every(g=>inRange(values.get(g.field),g))

export function routeSpec(contract,goals){
  const used=new Set(),targets=[]
  for(const [index,goal] of goals.entries()){
    const op=contract.actions.find(a=>a.name===goal.action)
    const field=op&&contract.fields.find(f=>f.name===op.field)
    const reason=!op?"unknown-action":used.has(op.field)?"duplicate-field":
      goal.unit!==field.unit?"unit-mismatch":!inRange(goal.value,field)?"outside-envelope":
      op.guards.some(g=>g.field===op.field&&!inRange(goal.value,g))?"target-violates-guard":null
    if(reason)return {...scope,ok:false,at:index+1,reason}
    used.add(op.field);targets.push({op,goal})
  }
  return {ok:true,targets}
}

export function planRoute(contract,goals,initial,maxSteps=stepLimit,gains={},order="listed"){
  const checked=routeSpec(contract,goals)
  if(!checked.ok)return checked
  const simulation=contract.kind==="simulation"
  const base={...scope,kind:contract.kind,maxSteps,order,model:"bounded-scalar-response",
    confirmReads:Math.max(...checked.targets.map(t=>t.op.confirmReads))}
  const next=simulation?"bind-simulation":"observe-only"
  if(base.confirmReads>contract.maxReads)return {...base,ok:false,reason:"verification-budget"}
  if(!initial)return {...base,ok:true,next,steps:null,requiresReading:true}
  const values=fieldsOf(initial),steps=[]
  if(values.size!==initial.length||values.size!==contract.fields.length||contract.fields.some(f=>
    !inRange(values.get(f.name),f)||initial.find(x=>x.name===f.name)?.unit!==f.unit))
    return {...base,ok:false,reason:"initial-readings"}
  // Each goal owns a different field. At most eight passes: only an explicitly
  // unordered request may defer a blocked goal behind a ready dependency.
  const remaining=checked.targets.map(({op,goal},index)=>({op,goal,index}))
  const sequence=[]
  while(remaining.length){
    const selected=order==="guards"?remaining.findIndex(t=>guardsHold(t.op,values)):0
    if(selected<0)return {...base,ok:false,reason:"blocked-dependencies",blocked:remaining.map(t=>t.index+1)}
    const [{op,goal,index}]=remaining.splice(selected,1)
    sequence.push(index+1)
    const fail=reason=>({...base,ok:false,at:index+1,reason,planned:steps.length})
    // Only the simulator may carry learned response. Never command past a goal.
    const gain=simulation&&Object.hasOwn(gains,op.name)?gains[op.name]:1
    if(!Number.isFinite(gain)||gain<=0||gain>1)return fail("invalid-response")
    if(!guardsHold(op,values))return fail("guard")
    while(!near(values.get(op.field),goal.value,op.tolerance)){
      if(steps.length>=maxSteps)return fail("step-budget")
      const before=values.get(op.field),delta=goal.value-before
      let target=Math.abs(delta)<=op.maxDelta?goal.value:before+Math.sign(delta)*op.maxDelta
      // Floating point addition may cross the exact guard by one ulp.
      if(Math.abs(target-before)>op.maxDelta)target-=Math.sign(delta)*Number.EPSILON*Math.max(Math.abs(target),op.maxDelta)
      if(!between(target,before,goal.value)||Math.abs(target-before)>op.maxDelta||
         Math.abs(target-before)<=op.tolerance)return fail("step-resolution")
      const expected=gain===1?target:before+(target-before)*gain
      if(!Number.isFinite(expected)||!between(expected,before,target)||expected===before)return fail("no-progress")
      values.set(op.field,expected)
      if(!guardsHold(op,values))return fail("guard")
      steps.push({action:op.name,field:op.field,unit:goal.unit,before,target,expected,
        residual:goal.value-expected,goal:goal.value,tolerance:op.tolerance,gain})
    }
  }
  for(const {op} of checked.targets)if(!guardsHold(op,values))return {...base,ok:false,reason:"final-guard",field:op.field}
  const minimumReads=simulation&&steps.length?steps.length*(base.confirmReads+2):base.confirmReads
  if(minimumReads>contract.maxReads)return {...base,ok:false,minimumReads,reason:"verification-budget"}
  return {...base,ok:true,next,steps,sequence,minimumReads,withinTolerance:steps.length===0,
    predicted:contract.fields.map(f=>({name:f.name,unit:f.unit,value:values.get(f.name)}))}
}

const between=(value,a,b)=>value>=Math.min(a,b)&&value<=Math.max(a,b)

// A device comparison is an observation, never an assertion of causality.
export function compareStep(contract,step,before,after){
  const previous=fieldsOf(before.readings),actual=fieldsOf(after.readings)
  const op=contract.actions.find(a=>a.name===step.action),value=actual.get(step.field)
  const collateral=contract.fields.filter(f=>f.name!==step.field&&previous.get(f.name)!==actual.get(f.name)).map(f=>f.name)
  const residual=step.goal-value,error=value-step.expected,change=value-step.before
  const state=collateral.length?"other-fields-changed":!guardsHold(op,actual)?"guard-changed":
    !between(value,step.before,step.target)?"unexpected-direction":change===0?"no-progress":
    Math.abs(error)>step.tolerance?"prediction-error":Math.abs(residual)<=step.tolerance?"in-range":"progress"
  return {state,field:step.field,unit:step.unit,expected:step.expected,actual:value,error,residual,collateral,
    fromSequence:before.sequence,toSequence:after.sequence,elapsedMs:Math.max(0,Math.round(after.at-before.at)),
    observed:true,causal:false,physicalDispatch:false,businessConfirmed:false,mayReplay:false}
}

// The third observation is held out: the model made from the first two must
// account for that sample before we expose a new, short-horizon estimate.
export function observedTrend(contract,frames,horizonMs,now){
  const result={...noEffect,observed:true,physicalDispatch:false,untrusted:true,
    model:"local-linear",observations:frames.length,horizonMs,causal:false}
  if(frames.length<3)return {...result,available:false,reason:"need-three-readings"}
  const [a,b,c]=frames.slice(-3),first=b.at-a.at,last=c.at-b.at,span=c.at-a.at
  if([a,b,c].some(x=>!Number.isSafeInteger(x.sequence)||!Number.isFinite(x.at)||x.binding!==a.binding)||
    b.sequence!==a.sequence+1||c.sequence!==b.sequence+1)return {...result,available:false,reason:"source-gap"}
  if(now-a.at>contract.maxAgeMs||now<c.at)return {...result,available:false,reason:"stale-history"}
  if(now-c.at>=horizonMs)return {...result,available:false,reason:"expired-forecast"}
  if(Math.min(first,last)<1||Math.max(first,last)>4*Math.min(first,last))
    return {...result,available:false,reason:"uneven-cadence"}
  if(horizonMs>Math.min(span,contract.maxAgeMs))return {...result,available:false,reason:"horizon",maxHorizonMs:Math.floor(span)}
  const start=fieldsOf(a.readings),middle=fieldsOf(b.readings),end=fieldsOf(c.readings)
  const estimates=contract.fields.map(f=>{
    const prior=(middle.get(f.name)-start.get(f.name))/first
    const rate=(end.get(f.name)-middle.get(f.name))/last
    const error=end.get(f.name)-(middle.get(f.name)+prior*last)
    // The third sample must actually fit the first interval before projecting.
    // Compare motion on the same time scale, never smooth through a turn.
    const scale=Math.max(Math.abs(prior*last),Math.abs(rate*last))
    const tolerance=Math.max(1e-8,Math.abs(end.get(f.name))*Number.EPSILON*8,scale*.35)
    const predicted=end.get(f.name)+rate*horizonMs
    const reason=!inRange(predicted,f)?"outside-envelope":prior*rate<0?"reversal":
      Math.abs(error)>tolerance?"unsteady-motion":null
    return {field:f.name,unit:f.unit,perSecond:rate*1000,error,tolerance,
      predicted:reason?null:predicted,withheld:reason}
  })
  return {...result,available:estimates.some(f=>!f.withheld),estimates,
    fromSequence:a.sequence,toSequence:c.sequence,spanMs:Math.floor(span)}
}
