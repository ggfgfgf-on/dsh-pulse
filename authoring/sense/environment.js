import {z} from "zod"
import {randomUUID} from "node:crypto"
import {bounded} from "./structured.js"
import {noEffect} from "./fusion.js"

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
export const environmentRequests=[
  z.strictObject({action:z.literal("simulateStep"),source:z.string().uuid(),proposal:z.string().uuid()}),
  z.strictObject({action:z.literal("environmentPropose"),source:z.string().uuid(),input:goal}),
  z.strictObject({action:z.literal("environmentStatus"),source:z.string().uuid()}),
  z.strictObject({action:z.literal("environmentRead"),source:z.string().uuid()}),
  z.strictObject({action:z.literal("environmentPlan"),input:z.strictObject({contract:envelope,goal:goal.optional()})})
]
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
  readings:z.array(z.strictObject({name,unit:name,value:number})).min(1).max(24).refine(unique)})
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
export function createSimulation({contract,initial,approve,signal}){
  const spec=envelope.parse(contract)
  assert(spec.kind==="simulation"&&signal instanceof AbortSignal&&typeof approve==="function","simulation-scope")
  signal.throwIfAborted()
  const binding="sim-"+randomUUID(),state=new Map(),snapshot=()=>spec.fields.map(({name,unit})=>({name,unit,value:state.get(name)}))
  for(const f of spec.fields){
    const v=initial?.[f.name]
    assert(Number.isFinite(v)&&v>=f.min&&v<=f.max,"simulation-initial")
    state.set(f.name,v)
  }
  let sequence=0,used=false,attached=false
  const port=Object.freeze({signal,binding,contract:structuredClone(spec),valid:()=>!signal.aborted,
    read:()=>({binding,sequence:++sequence,at:performance.now(),readings:snapshot()})})
  simulators.set(port,{spec,approve,
    attach(){assert(!attached,"simulation-reused");attached=true},
    update(field,value){assert(!used,"simulation-reused");used=true;state.set(field,value)}
  })
  return port
}

function sameReadings(a,b){
  return a.readings.every(x=>b.readings.some(y=>x.name===y.name&&x.unit===y.unit&&x.value===y.value))
}

export class Environments {
  #owners=new Map()
  #closed=false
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
      proposal:null,phase:"ready",issued:false,pending:false}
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
    if(row?.proposal){row.proposal=null;row.phase="interrupted"}
  }
  revoke(agent){this.#owners.get(agent)?.close()}
  close(){this.#closed=true;for(const r of this.#owners.values())r.close()}
  active(agent){return this.#owners.has(agent)}
  list(agent,workspace){
    const row=this.#owners.get(agent)
    if(!row||row.workspace!==workspace||row.until<=performance.now())return []
    return [{source:row.source,contract:structuredClone(row.contract),remainingReads:row.contract.maxReads-row.used,
      remainingMs:Math.max(0,Math.floor(row.until-performance.now())),busy:row.busy,physicalDispatch:false}]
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
    await verify();this.#check(row,signal)
    const frame=result.data,now=performance.now()
    assert(frame.binding===row.binding&&frame.sequence>row.seq&&frame.at>row.at&&frame.at>=requested&&frame.at<=now&&
      now-frame.at<=row.contract.maxAgeMs,"environment-stale")
    assert(frame.readings.length===row.contract.fields.length&&row.contract.fields.every(f=>frame.readings.some(r=>
      r.name===f.name&&r.unit===f.unit&&r.value>=f.min&&r.value<=f.max)),"environment-reading")
    row.at=frame.at;row.seq=frame.sequence;return frame
  }
  async #simulate(row,id,signal,verify){
    const draft=row.proposal,sim=row.simulator
    assert(row.contract.kind==="simulation"&&sim&&draft?.id===id&&!row.issued,"simulation-scope")
    row.proposal=null;row.phase="review"
    assert(row.used+2<=row.contract.maxReads&&performance.now()<draft.expires,"simulation-budget")
    const ok=await bounded(signal,()=>sim.approve({signal,goal:structuredClone(draft.goal),
      before:publicReading(draft.frame),simulation:true,physicalDispatch:false}))
    await verify();this.#check(row,signal)
    if(ok!==true){row.phase="declined";return {...noEffect,simulated:false,physicalDispatch:false,phase:row.phase}}
    const current=await this.#sample(row,signal,verify),plan=inspectGoal(row.contract,draft.goal,current)
    assert(performance.now()<draft.expires&&sameReadings(draft.frame,current)&&plan.ok,"simulation-changed")
    this.#check(row,signal);row.issued=true;row.pending=true;row.phase="pending"
    sim.update(plan.field,draft.goal.value)
    const after=await this.#sample(row,signal,verify)
    const result=inspectGoal(row.contract,draft.goal,after)
    const confirmed=result.reason==="already-in-range"&&after.readings.every(r=>r.name===plan.field?
      r.value===draft.goal.value:current.readings.some(v=>v.name===r.name&&v.value===r.value&&v.unit===r.unit))
    row.pending=!confirmed;row.phase=confirmed?"verified":"pending"
    return {...noEffect,kind:"simulation",physicalDispatch:false,simulated:true,simulationVerified:confirmed,
      phase:row.phase,pending:row.pending,mayReplay:false,after:publicReading(after)}
  }
  async invoke(agent,workspace,args,signal,verify){
    const row=this.#owners.get(agent)
    assert(row&&row.workspace===workspace&&row.source===args.source&&!row.busy,"environment-scope")
    const active=AbortSignal.any([signal,row.stop.signal,AbortSignal.timeout(4500)])
    row.busy=true
    try{
      await verify();this.#check(row,active)
      const kind=row.contract.kind
      if(args.action==="simulateStep")return await this.#simulate(row,args.proposal,active,verify)
      if(args.action==="environmentStatus")return {...noEffect,kind,physicalDispatch:false,historical:true,
        phase:row.phase,issued:row.issued,pending:row.pending,remainingReads:row.contract.maxReads-row.used,
        mayReplay:false,proposalActive:!!row.proposal&&performance.now()<row.proposal.expires}
      if(args.action==="environmentPropose"){
        assert(!row.issued,"environment-already-issued")
        row.proposal=null;row.phase="checking"
        const check=planEnvironment(row.contract,args.input)
        if(!check.ok){row.phase="blocked";return check}
        if(row.used+check.minimumReads>row.contract.maxReads){
          row.phase="blocked";return {...noEffect,observed:false,physicalDispatch:false,ok:false,reason:"verification-budget"}
        }
        const initial=await this.#sample(row,active,verify)
        let frame=initial,reads=1
        const review=inspectGoal(row.contract,args.input,frame)
        while(reads<check.confirmReads){
          frame=await this.#sample(row,active,verify);reads++
          if(!sameReadings(initial,frame)||frame.at-initial.at>row.contract.maxAgeMs){
            row.phase="blocked"
            return {...noEffect,physicalDispatch:false,observed:true,ok:false,reads,
              reason:"unstable-readings",next:"inspect-reading",mayReplay:false}
          }
        }
        if(performance.now()-initial.at>row.contract.maxAgeMs)throw Error("environment-stale")
        const state={...review,...publicReading(frame),reads,target:args.input.value}
        row.phase=!review.ok?"blocked":kind==="device"?"observe-only":"preview"
        if(!review.ok||kind==="device")return state
        const id=randomUUID(),expires=Math.min(row.until,performance.now()+10000)
        row.proposal={id,goal:structuredClone(args.input),expires,frame}
        return {...state,proposal:id,expiresMs:Math.max(0,Math.floor(expires-performance.now())),requiresFreshRead:true}
      }
      assert(args.action==="environmentRead","environment-action")
      row.proposal=null;const frame=await this.#sample(row,active,verify)
      if(!row.issued)row.phase="observed"
      return {...noEffect,kind,physicalDispatch:false,...publicReading(frame)}
    }catch(error){
      if(!row.issued){row.proposal=null;row.phase="blocked"}
      throw error
    }finally{row.busy=false}
  }
}
