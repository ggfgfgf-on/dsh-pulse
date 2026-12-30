import {z} from "zod"
import {randomUUID} from "node:crypto"
import {bounded} from "./structured.js"
import {noEffect} from "./fusion.js"
import {stepLimit,stepCount,goalsSchema,planRoute,routeSpec,compareStep,observedTrend} from "./environment-route.js"
import {EnvironmentMemory,rememberSample,responseModel} from "./environment-memory.js"

const name=z.string().regex(/^[A-Za-z][A-Za-z0-9_.:-]{0,47}$/)
const number=z.number().finite().min(-1e9).max(1e9)
const field=z.strictObject({name,unit:name,min:number,max:number}).refine(p=>p.min<p.max)
const guard=z.strictObject({field:name,min:number,max:number}).refine(p=>p.min<=p.max)
const motion=z.strictObject({name,field:name,maxDelta:number.positive(),tolerance:number.nonnegative(),
  guards:z.array(guard).max(8).default([]),confirmReads:z.number().int().min(1).max(4).default(1)}).refine(p=>p.tolerance<p.maxDelta)
const unique=items=>items.length===new Set(items.map(x=>x.name)).size
export const envelope=z.strictObject({kind:z.enum(["device","simulation"]),label:name,
  fields:z.array(field).min(1).max(24).refine(unique),actions:z.array(motion).max(12).refine(unique).default([]),
  leaseMs:z.number().int().min(200).max(60000).default(10000),maxAgeMs:z.number().int().min(10).max(500).default(150),
  maxReads:z.number().int().min(1).max(64).default(8)
}).refine(p=>p.actions.every(a=>{
  const target=p.fields.find(f=>f.name===a.field)
  // Guards are simultaneous. An empty intersection can never be satisfied.
  const feasible=p.fields.every(field=>{
    const ranges=a.guards.filter(g=>g.field===field.name)
    return !ranges.length||Math.max(...ranges.map(g=>g.min))<=Math.min(...ranges.map(g=>g.max))
  })
  return !!target&&feasible&&a.maxDelta<=target.max-target.min&&a.guards.every(g=>p.fields.some(f=>
    f.name===g.field&&g.min>=f.min&&g.max<=f.max))
}),"invalid target or guard range")
const goal=z.strictObject({action:name,unit:name,value:number})
const source=z.string().uuid(),goals=goalsSchema(goal)
const readings=z.array(z.strictObject({name,unit:name,value:number})).min(1).max(24).refine(unique)
const routeOrder=z.enum(["listed","guards"]).default("listed")
const routeInput=z.strictObject({goals,maxSteps:stepCount.optional(),order:routeOrder,useExperience:z.boolean().default(false)})
export const environmentRequests=[
  z.strictObject({action:z.literal("simulateStep"),source,proposal:source}),
  z.strictObject({action:z.literal("environmentPropose"),source,input:goal}),
  z.strictObject({action:z.literal("environmentStatus"),source}),
  z.strictObject({action:z.literal("environmentRead"),source,
    input:z.strictObject({horizonMs:z.number().int().min(1).max(500)}).optional()}),
  z.strictObject({action:z.literal("environmentRoute"),source,input:routeInput}),
  z.strictObject({action:z.literal("environmentNext"),source,continueFrom:source}),
  z.strictObject({action:z.literal("environmentReconcile"),source}),
  z.strictObject({action:z.literal("environmentCompare"),source,continueFrom:source}),
  z.strictObject({action:z.literal("environmentLearn"),source}),
  z.strictObject({action:z.literal("environmentMemory"),source,clear:z.literal(true).optional()}),
  z.strictObject({action:z.literal("environmentPlan"),input:z.union([
    z.strictObject({contract:envelope,goal:goal.optional()}),
    z.strictObject({contract:envelope,goals,initial:readings.optional(),maxSteps:stepCount.optional(),order:routeOrder})
  ])})
]
export function preflightEnvironment(input){
  const {contract,goals,initial,maxSteps,goal}=input
  return goals?planRoute(contract,goals,initial,maxSteps,{},input.order):planEnvironment(contract,goal)
}
export function planEnvironment(contract,goal){
  const out={...noEffect,observed:false,kind:contract.kind,fields:contract.fields.length,
    actions:contract.actions.length,physicalDispatch:false,requiresHost:true}
  if(!goal)return {...out,ok:true,next:"select-granted-environment"}
  const actuator=contract.actions.find(a=>a.name===goal.action)
  if(!actuator)return {...out,ok:false,reason:"unknown-action"}
  const field=contract.fields.find(f=>f.name===actuator.field)
  if(field.unit!==goal.unit)return {...out,ok:false,reason:"unit-mismatch"}
  if(goal.value<field.min||goal.value>field.max)return {...out,ok:false,reason:"outside-envelope"}
  if(actuator.guards.some(g=>g.field===field.name&&(goal.value<g.min||goal.value>g.max)))
    return {...out,ok:false,reason:"target-violates-guard"}
  const confirmReads=actuator.confirmReads??1,minimumReads=confirmReads+(contract.kind==="simulation"?2:0)
  if(contract.maxReads<minimumReads)return {...out,ok:false,minimumReads,reason:"verification-budget"}
  return {...out,ok:true,minimumReads,confirmReads,field:field.name,unit:field.unit,maxDelta:actuator.maxDelta,
    tolerance:actuator.tolerance,guards:actuator.guards.map(g=>g.field),
    next:contract.kind==="device"?"observe-only":"review-in-simulator"}
}

const telemetry=z.strictObject({binding:name,sequence:z.number().int().safe().positive(),at:z.number().finite().nonnegative(),
  readings})
const assert=(ok,reason)=>{if(!ok)throw Error(reason)}
const publicReading=frame=>({sequence:frame.sequence,ageMs:Math.ceil(performance.now()-frame.at),
  readings:structuredClone(frame.readings),untrusted:true})

function inspectGoal(contract,goal,frame){
  const planned=planEnvironment(contract,goal)
  if(!planned.ok)return planned
  const act=contract.actions.find(a=>a.name===goal.action)
  const value=k=>frame.readings.find(r=>r.name===k).value
  const current=value(act.field),delta=Math.abs(current-goal.value)
  const failed=act.guards.filter(g=>value(g.field)<g.min||value(g.field)>g.max).map(g=>g.field)
  const reason=failed.length?"guard":delta<=act.tolerance?"already-in-range":delta>act.maxDelta?"step-too-large":null
  return {...planned,current,delta,observed:true,failed,ok:!reason,reason,
    next:reason?"inspect-reading":planned.next}
}

// Only an in-memory instance constructed here is executable. No callback
// supplied as a device or external actuator is used to write a physical target.
const simulators=new WeakMap()
export function createSimulation({contract,initial,approve,signal,maxSteps=1,response={},memoryKey}){
  const spec=envelope.parse(contract)
  assert(spec.kind==="simulation"&&signal instanceof AbortSignal&&typeof approve==="function","simulation-scope")
  signal.throwIfAborted()
  const binding="sim-"+randomUUID(),state=new Map(),snapshot=()=>spec.fields.map(({name,unit})=>({name,unit,value:state.get(name)}))
  for(const f of spec.fields){
    const v=initial?.[f.name]
    assert(Number.isFinite(v)&&v>=f.min&&v<=f.max,"simulation-initial")
    state.set(f.name,v)
  }
  const limit=stepCount.parse(maxSteps),gains=new Map()
  if(memoryKey!==undefined)name.parse(memoryKey)
  for(const [key,gain] of Object.entries(z.record(name,z.number().finite().min(.25).max(1)).parse(response))){
    assert(spec.actions.some(a=>a.name===key),"simulation-action")
    gains.set(key,gain)
  }
  let sequence=0,used=0,attached=false
  const port=Object.freeze({signal,binding,contract:structuredClone(spec),valid:()=>!signal.aborted,
    read:()=>({binding,sequence:++sequence,at:performance.now(),readings:snapshot()})})
  simulators.set(port,{spec,approve,limit,memoryKey,
    attach(){assert(!attached,"simulation-reused");attached=true},
    update(field,value,action){
      assert(used<limit,"simulation-reused");used++
      const gain=action===undefined?1:gains.get(action)??1,prior=state.get(field)
      const actual=gain===1?value:prior+(value-prior)*gain
      assert(Number.isFinite(actual)&&actual>=Math.min(value,prior)&&actual<=Math.max(value,prior),"simulation-numeric")
      state.set(field,actual)
    }
  })
  return port
}

function sameReadings(a,b){
  return a.readings.every(x=>b.readings.some(y=>x.name===y.name&&x.unit===y.unit&&x.value===y.value))
}

export class Environments {
  #owners=new Map()
  #closed=false
  #memory
  constructor(storage){this.#memory=new EnvironmentMemory(storage)}
  offer(agent,workspace,registration,signal){
    const simulator=simulators.get(registration)
    const {read,valid}=registration,contract=envelope.parse(simulator?.spec??registration.contract)
    if(contract.kind==="simulation"&&!simulator)throw Error("use-createSimulation")
    const binding=name.parse(registration.binding)
    signal.throwIfAborted()
    assert(!this.#closed&&typeof read==="function"&&typeof valid==="function"&&valid()===true,"environment-binding")
    assert(!this.#owners.has(agent),"environment-already-attached")
    const source=randomUUID(),stop=new AbortController(),until=performance.now()+contract.leaseMs
    if(contract.kind==="device"&&(registration.apply||registration.approve))throw Error("device-observation-only")
    simulator?.attach()
    const row={source,workspace,contract,read,valid,binding,stop,until,simulator,seq:0,at:-1,used:0,busy:false,
      proposal:null,phase:"ready",issued:false,pending:false,steps:0,log:[],observations:[],samples:new Map(),
      forecast:null,continuation:null,execution:null,learned:false,model:null}
    const close=()=>{
      if(this.#owners.get(agent)!==row)return
      this.#owners.delete(agent);clearTimeout(timer);signal.removeEventListener("abort",close);stop.abort()
    }
    const timer=setTimeout(close,contract.leaseMs);timer.unref?.()
    this.#owners.set(agent,row);row.close=close;signal.addEventListener("abort",close,{once:true})
    return {source,revoke:close}
  }
  interrupt(agent){
    const row=this.#owners.get(agent)
    if(!row)return
    row.execution?.abort()
    if(row.proposal||row.continuation||row.forecast){
      row.proposal=row.continuation=row.forecast=null
      if(!row.pending)row.phase="interrupted"
    }
  }
  revoke(agent){this.#owners.get(agent)?.close()}
  async close(){this.#closed=true;for(const r of this.#owners.values())r.close();await this.#memory.close()}
  active(agent){return this.#owners.has(agent)}
  list(agent,workspace){
    const row=this.#owners.get(agent)
    if(!row||row.workspace!==workspace||row.until<=performance.now())return []
    return [{source:row.source,contract:structuredClone(row.contract),remainingReads:row.contract.maxReads-row.used,
      remainingMs:Math.max(0,Math.floor(row.until-performance.now())),busy:row.busy,physicalDispatch:false,
      maxSteps:row.simulator?.limit??0,remainingSteps:row.simulator?Math.max(0,row.simulator.limit-row.steps):0,
      experience:!!row.simulator?.memoryKey}]
  }
  #check(row,signal){
    signal.throwIfAborted()
    assert(!this.#closed&&!row.stop.signal.aborted&&row.until>performance.now()&&row.valid()===true,"environment-expired")
  }
  async #sample(row,signal,verify){
    this.#check(row,signal);assert(row.used<row.contract.maxReads,"environment-read-budget")
    row.used++;const requested=performance.now()
    const result=telemetry.safeParse(await bounded(signal,()=>row.read({signal,after:row.seq})))
    assert(result.success,"environment-invalid")
    await bounded(signal,()=>verify(signal));this.#check(row,signal)
    const frame=result.data,now=performance.now()
    assert(frame.binding===row.binding&&frame.sequence>row.seq&&frame.at>row.at&&frame.at>=requested&&frame.at<=now&&
      now-frame.at<=row.contract.maxAgeMs,"environment-stale")
    assert(frame.readings.length===row.contract.fields.length&&row.contract.fields.every(f=>frame.readings.some(r=>
      r.name===f.name&&r.unit===f.unit&&r.value>=f.min&&r.value<=f.max)),"environment-reading")
    row.at=frame.at;row.seq=frame.sequence
    if(!row.simulator){
      if(row.observations.length===3)row.observations.shift()
      row.observations.push(frame)
    }
    return frame
  }
  async #stable(row,count,signal,verify){
    assert(row.used+count<=row.contract.maxReads,"environment-read-budget")
    const first=await this.#sample(row,signal,verify)
    let frame=first
    for(let n=1;n<count;n++){
      frame=await this.#sample(row,signal,verify)
      if(!sameReadings(first,frame)||performance.now()-first.at>row.contract.maxAgeMs)return null
    }
    return frame
  }
  async #route(row,route,signal,verify){
    const {contract,simulator}=row,simulation=!!simulator
    const checked=routeSpec(contract,route.goals)
    if(!checked.ok)return this.#block(row,checked.reason,{at:checked.at})
    const reads=Math.max(...checked.targets.map(t=>t.op.confirmReads))
    if(row.used+reads>contract.maxReads)return this.#block(row,"verification-budget")
    const frame=await this.#stable(row,reads,signal,verify)
    if(!frame)return this.#block(row,"unstable-readings")
    if(route.after&&!sameReadings(route.after,frame))return this.#block(row,"environment-changed")
    const remaining=route.limit-row.steps
    const projection=planRoute(contract,route.goals,frame.readings,remaining,responseModel(row.samples,row.model),route.order)
    if(!projection.ok)return this.#block(row,projection.reason,{at:projection.at??null})
    if(projection.minimumReads>contract.maxReads-row.used+reads)return this.#block(row,"verification-budget")
    const step=projection.steps[0]
    const out={...projection,...publicReading(frame),observed:true,atGoal:!step,mayReplay:false,
      reads,remainingReads:contract.maxReads-row.used,priorSteps:row.steps,usingExperience:!!row.model}
    if(!step){row.phase=row.steps?"verified":"already-in-range";return {...out,phase:row.phase,next:"inspect-result"}}
    const expires=Math.min(row.until,performance.now()+10000),id=randomUUID()
    if(!simulation){
      row.phase="observe-only"
      if(row.used+reads>contract.maxReads)return {...out,phase:row.phase,next:"new-grant-for-comparison"}
      row.forecast={id,frame,step:structuredClone(step),reads,expires}
      return {...out,phase:row.phase,next:"environmentCompare",continueFrom:id,expiresMs:Math.floor(expires-performance.now())}
    }
    const goal={action:step.action,value:step.target,unit:step.unit}
    row.proposal={id,frame,expires,goal,step:structuredClone(step),route:{goals:route.goals,limit:route.limit,order:route.order}};row.phase="preview"
    return {...out,phase:row.phase,proposal:id,next:"simulateStep",requiresFreshRead:true,
      expiresMs:Math.floor(expires-performance.now())}
  }
  #block(row,reason,detail={}){
    row.phase="blocked"
    return {...noEffect,physicalDispatch:false,kind:row.contract.kind,phase:row.phase,ok:false,
      reason,...detail,mayReplay:false,next:"inspect-reading"}
  }
  async #compare(row,id,signal,verify){
    const draft=row.forecast
    assert(!row.simulator&&draft?.id===id&&performance.now()<draft.expires,"environment-comparison-expired")
    row.forecast=null;row.phase="checking"
    const after=await this.#stable(row,draft.reads,signal,verify)
    if(!after)return this.#block(row,"unstable-readings")
    assert(performance.now()<draft.expires,"environment-comparison-expired")
    const result=compareStep(row.contract,draft.step,draft.frame,after)
    row.phase="compared";row.last=structuredClone(result)
    return {...noEffect,...result,kind:"device",phase:row.phase,next:"inspect-reading"}
  }
  async #simulate(row,id,signal,verify){
    const draft=row.proposal,sim=row.simulator
    assert(sim&&draft?.id===id&&!row.pending&&(!row.issued||draft.route)&&row.steps<sim.limit,"simulation-scope")
    row.proposal=null;row.phase="review"
    assert(row.used+2<=row.contract.maxReads&&performance.now()<draft.expires,"simulation-budget")
    const ok=await bounded(signal,()=>sim.approve({signal,goal:structuredClone(draft.goal),
      ...(draft.route?{step:row.steps+1,limit:draft.route.limit,goals:structuredClone(draft.route.goals),
        prediction:structuredClone(draft.step)}:{}),
      before:publicReading(draft.frame),simulation:true,physicalDispatch:false}))
    await bounded(signal,()=>verify(signal));this.#check(row,signal)
    if(ok!==true){row.phase="declined";return {...noEffect,simulated:false,physicalDispatch:false,phase:row.phase}}
    const current=await this.#sample(row,signal,verify),plan=inspectGoal(row.contract,draft.goal,current)
    assert(performance.now()<draft.expires&&sameReadings(draft.frame,current)&&plan.ok,"simulation-changed")
    this.#check(row,signal);row.issued=true;row.pending=true;row.phase="pending"
    sim.update(plan.field,draft.goal.value,draft.step?.action);row.steps++
    row.unsettled={draft,current,plan}
    return this.#settle(row,signal,verify)
  }
  async #settle(row,signal,verify){
    const {draft,current,plan}=row.unsettled
    const after=await this.#sample(row,signal,verify)
    row.unsettled=null
    if(draft.route)return this.#feedback(row,draft,current,after)
    const result=inspectGoal(row.contract,draft.goal,after)
    const confirmed=result.reason==="already-in-range"&&after.readings.every(r=>r.name===plan.field?
      r.value===draft.goal.value:current.readings.some(v=>v.name===r.name&&v.value===r.value&&v.unit===r.unit))
    row.pending=!confirmed;row.phase=confirmed?"verified":"pending"
    return {...noEffect,kind:"simulation",physicalDispatch:false,simulated:true,simulationVerified:confirmed,
      phase:row.phase,pending:row.pending,mayReplay:false,after:publicReading(after)}
  }
  #feedback(row,draft,before,after){
    const {route,step}=draft,result=compareStep(row.contract,step,before,after)
    row.last=structuredClone(result)
    const entry={step:row.steps,action:step.action,...result}
    row.log.push(structuredClone(entry))
    const output={...noEffect,kind:"simulation",physicalDispatch:false,simulated:true,
      step:row.steps,comparison:result,after:publicReading(after),mayReplay:false}
    // A bounded response smaller than predicted is useful evidence, not a
    // verified end state. Never learn an unexpected direction or side effect.
    if(!["in-range","progress","prediction-error"].includes(result.state)||
      !rememberSample(row.samples,step,result.actual)){
      row.phase="pending"
      return {...output,phase:row.phase,pending:true,simulationVerified:false,completed:false,next:"inspect-result"}
    }
    row.pending=false
    const remaining=route.limit-row.steps
    const next=planRoute(row.contract,route.goals,after.readings,remaining,responseModel(row.samples,row.model),route.order)
    const completed=next.ok&&next.withinTolerance
    const stopped=!completed&&(!next.ok||row.used+next.minimumReads>row.contract.maxReads)
    row.phase=completed?"verified":stopped?"blocked":result.state==="prediction-error"?"deviation":"step-verified"
    if(!stopped&&!completed)row.continuation={id:randomUUID(),...route,after}
    return {...output,phase:row.phase,pending:false,completed,simulationVerified:completed,
      movementObserved:true,predictionMatched:result.state!=="prediction-error",remainingSteps:remaining,
      ...(stopped?{reason:next.reason??"verification-budget"}:{}),
      ...(row.continuation?{continueFrom:row.continuation.id,requiresNewApproval:true}:{}),
      next:row.continuation?"environmentNext":"inspect-result"}
  }
  async invoke(agent,workspace,args,signal,verify){
    const row=this.#owners.get(agent)
    assert(row&&row.workspace===workspace&&row.source===args.source&&!row.busy,"environment-scope")
    const controller=row.execution=new AbortController()
    const active=AbortSignal.any([signal,controller.signal,row.stop.signal,AbortSignal.timeout(4500)])
    row.busy=true
    const check=async()=>{await bounded(active,()=>verify(active));this.#check(row,active)}
    try{
      await check()
      const kind=row.contract.kind
      if(row.proposal&&performance.now()>=row.proposal.expires){row.proposal=null;row.phase="expired"}
      if(row.forecast&&performance.now()>=row.forecast.expires)row.forecast=null
      if(args.action==="environmentStatus")return {...noEffect,kind,physicalDispatch:false,historical:true,
        phase:row.phase,issued:row.issued,pending:row.pending,remainingReads:row.contract.maxReads-row.used,
        steps:row.steps,history:structuredClone(row.log),last:row.last?structuredClone(row.last):null,
        canContinue:!!row.continuation,canReconcile:!!row.unsettled&&row.used<row.contract.maxReads,learned:row.learned,mayReplay:false,
        proposalActive:!!row.proposal&&performance.now()<row.proposal.expires}
      if(args.action==="environmentMemory"||args.action==="environmentLearn"){
        const save=args.action==="environmentLearn"
        if(save)assert(row.phase==="verified"&&!row.pending&&row.samples.size&&!row.learned,"environment-not-learnable")
        assert(!row.proposal&&!row.forecast&&!row.continuation,"environment-in-progress")
        const result=await this.#memory.access(row,save?"save":args.clear?"clear":"read",check)
        if(save)row.learned=true
        if(args.clear)row.model=null
        await check();return result
      }
      if(args.action==="environmentReconcile"){
        assert(row.simulator&&row.pending&&row.unsettled,"environment-no-pending")
        const result=await this.#settle(row,active,verify)
        return {...result,reconciled:true,simulated:false}
      }
      if(args.action==="simulateStep")return await this.#simulate(row,args.proposal,active,verify)
      if(args.action==="environmentCompare")return await this.#compare(row,args.continueFrom,active,verify)
      if(args.action==="environmentNext"){
        const route=row.continuation
        assert(row.simulator&&!row.pending&&route?.id===args.continueFrom&&["step-verified","deviation"].includes(row.phase),"environment-continuation")
        row.continuation=null;row.phase="checking"
        return await this.#route(row,route,active,verify)
      }
      row.proposal=row.continuation=row.forecast=null
      if(args.action==="environmentRoute"){
        assert(!row.issued,"environment-already-issued")
        row.phase="checking";row.model=null
        const {goals,maxSteps,useExperience}=args.input,limit=row.simulator?.limit??stepLimit
        if(maxSteps>limit)return this.#block(row,"step-budget")
        if(useExperience){
          const memory=await this.#memory.access(row,"read",check)
          await check()
          if(!memory.coefficients.some(c=>goals.some(g=>g.action===c.action)))return this.#block(row,"no-experience")
          row.model=Object.fromEntries(memory.coefficients.map(c=>[c.action,c.response]))
        }
        return await this.#route(row,{goals:structuredClone(goals),limit:maxSteps??limit,order:args.input.order},active,verify)
      }
      if(args.action==="environmentPropose"){
        assert(!row.issued,"environment-already-issued")
        row.phase="checking"
        const check=planEnvironment(row.contract,args.input)
        if(!check.ok){row.phase="blocked";return check}
        if(row.used+check.minimumReads>row.contract.maxReads)return this.#block(row,"verification-budget")
        const reads=check.confirmReads,frame=await this.#stable(row,reads,active,verify)
        if(!frame)return this.#block(row,"unstable-readings")
        const review=inspectGoal(row.contract,args.input,frame)
        const state={...review,...publicReading(frame),reads,target:args.input.value}
        row.phase=!review.ok?"blocked":kind==="device"?"observe-only":"preview"
        if(!review.ok||kind==="device")return state
        const id=randomUUID(),expires=Math.min(row.until,performance.now()+10000)
        row.proposal={id,goal:structuredClone(args.input),expires,frame}
        return {...state,proposal:id,expiresMs:Math.max(0,Math.floor(expires-performance.now())),requiresFreshRead:true}
      }
      assert(args.action==="environmentRead"&&(!args.input||kind==="device"),"environment-action")
      const frame=await this.#sample(row,active,verify)
      if(!row.issued)row.phase="observed"
      else if(["step-verified","deviation"].includes(row.phase))row.phase="interrupted"
      const trend=args.input?observedTrend(row.contract,row.observations,args.input.horizonMs,performance.now()):undefined
      return {...noEffect,kind,physicalDispatch:false,...publicReading(frame),...(trend?{trend}:{})}
    }catch(error){
      if(row.phase==="checking"||row.phase==="review"||active.aborted&&!row.pending){
        row.proposal=row.forecast=row.continuation=null;row.phase="blocked"
      }
      throw error
    }finally{row.busy=false;row.execution=null;controller.abort()}
  }
}
