import test from "node:test"
import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"
import {Library,domainSpec} from "../authoring/library.js"
import {Chains,chainDomain} from "../authoring/chains.js"
import {Observations} from "../authoring/streams.js"

function table(schema){
  const db=new Map();db.put=async(k,v)=>db.set(k,schema.valueSchema.parse(v));return db
}
const scene="a".repeat(64),target={key:"job",instance:"gen-7",role:"row"}
const steps=[{id:"bind",rev:1,expect:"loading"},{id:"check",rev:1,expect:"ready"}]
const draft={action:"draft",id:"load",description:"Read only",base:"new",scene,steps}
const packet=(state,revision,extra={})=>({values:{structure:{sourceId:"batch-a",version:"v1",revision,
  items:[{...target,state}],...extra}}})
const sample=(seq=["loading","ready"])=>({initial:target,limit:4,durationMs:600,
  frames:seq.map((s,i)=>({atMs:70*i,observation:packet(s,i+1)}))})
const use=(v,action,more={})=>({action,id:v.id,base:v.tag,rev:v.head,...more})
const change=(v,action)=>({action,id:v.id,base:v.tag})
async function adopt(call,spec){
  const head=await call(spec);const ok=await call(use(head,"test"));assert.equal(ok.lastCheck.failed,null)
  return call(use(ok,"activate"))
}
async function harness(t){
  const db=table(domainSpec.tables.library),plans=table(chainDomain.tables.plans),practice=table(chainDomain.tables.practice)
  const library=new Library(db),chains=new Chains(library,{table:k=>({plans,practice})[k]})
  const agent={id:randomUUID()},feeds=new Observations(),signal=AbortSignal.timeout(25000)
  const ctx={owner:agent,workspace:"A",feeds,checkScope:async s=>s.throwIfAborted()}
  t.after(async()=>{feeds.close();await chains.close();await library.close()})
  const skill=r=>library.call("A",r,signal,ctx),call=(r,s=ctx)=>chains.call(s.workspace,r,signal,s)
  const input={observation:{...target,state:"loading",revision:1},memory:{previous:null},meta:{seq:1,step:1}}
  const driver={action:"draft",id:"driver",kind:"driver",base:"new",source:"x=>x",description:"normalize",examples:[{name:"one",input,expected:input}]}
  const driverRow=await adopt(skill,driver)
  const make=(id,source="({observation:o,memory:m})=>o.state==='pending'?{status:'again',afterMs:20,memory:m}:{status:'done',value:o.state}")=>({
    action:"draft",id,kind:"skill",base:"new",source,driver:{id:"driver",rev:1},description:"stage",
    examples:[{name:"step",input,expected:{status:"done",value:"loading"}}]})
  const bind=await adopt(skill,make("bind")),last=await adopt(skill,make("check"))
  function grant(read,attest){
    read.scene=scene;if(attest)read.attest=attest
    const ticket=feeds.grant(agent,"A",{label:"fixture",fields:"structure",leaseMs:8000,maxAgeMs:350,maxGapMs:500},
      ()=>{throw Error("not a push stream")},undefined,()=>{},read)
    return {source:ticket.source,initial:target,limit:4,durationMs:1800}
  }
  return {call,ctx,skill,driver,driverRow,plans,practice,grant,bind,last,make,agent,feeds}
}

test("two, three and four steps share one bounded budget; retries cannot skip a gate",async t=>{
  const {call,practice}=await harness(t)
  for(const n of [2,3,4]){
    const def=[...steps,...steps].slice(0,n);const row=await adopt(call,{...draft,id:"steps-"+n,steps:def})
    const res=await call(use(row,"review",{stream:sample(def.map(s=>s.expect))}))
    assert.equal(res.status,"done");assert.equal(res.completed,n);assert.equal(res.checks,n);assert.equal(res.verified,false)
    await assert.rejects(call(use(row,"review",{stream:{...sample(),limit:n-1}})))
    if(n===2){
      const lag=await call(use(row,"review",{stream:sample(["loading","pending","ready"])}))
      assert.equal(lag.value.state,"ready");assert.equal(lag.checks,3)
      const limit=await call(use(row,"review",{stream:sample(["loading","pending","pending","pending"])}))
      assert.equal(limit.reason,"limit");assert.equal(limit.value,null)
    }
  }
  assert.equal(practice.size,0)
})

test("wrong object, foreign source, duplicate, expired, truncated or stale evidence never returns a previous value",async t=>{
  const {call}=await harness(t),live=await adopt(call,draft)
  const variations=[{sourceId:"other"},{version:"v2"},{revision:0},{truncated:true},{items:[]},
    {items:[target,target]},{items:[{...target,instance:"gen-8",state:"ready"}]},{items:[{...target,role:"button",state:"ready"}]}]
  for(const change of variations){
    const s=sample();s.frames[1].observation=packet("ready",2,change)
    const r=await call(use(live,"review",{stream:s}));assert.equal(r.status,"handoff");assert.equal(r.value,null);assert.equal(r.step,2)
  }
  const s=sample();s.frames[1].readyMs=700
  assert.equal((await call(use(live,"review",{stream:s}))).reason,"deadline")
  await assert.rejects(call(use(live,"review",{stream:{...sample(),initial:{...target,key:"local:2"}}})))
  assert.equal((await call(use(live,"review",{stream:sample(["loading","refused"])}))).reason,"conflict")
})

test("activation is explicit, failed tests preserve the prior chain, version rollback never rebinds recreated children",async t=>{
  const {call,ctx,skill,make,last}=await harness(t),first=await call(draft)
  await assert.rejects(call(use(first,"activate")),/测试/)
  const a=await call(use(first,"test")),active=await call(use(a,"activate"))
  const liar=await adopt(skill,make("liar","()=>({status:'done',value:'loading'})"))
  const bad=await call({...draft,base:active.tag,steps:[steps[0],{...steps[1],id:liar.id}]})
  const badTest=await call(use(bad,"test"));assert.equal(badTest.lastCheck.failed,"ordered");assert.equal(badTest.active,1)
  await assert.rejects(call(use(badTest,"activate")),/测试/)
  const b=await adopt(call,{...draft,description:"revision 3",base:badTest.tag})
  const back=await call(use(b,"rollback",{rev:1}));assert.equal(back.active,1)
  await assert.rejects(call(use(b,"review",{stream:sample()})))
  assert.equal((await call({action:"list"},{...ctx,workspace:"B"})).total,0)
  const replaced=await skill(change(last,"disable"));await skill(change(replaced,"remove"));await adopt(skill,make("check"))
  assert.equal((await call({action:"read",id:back.id})).runnable,false)
  await assert.rejects(call(use(back,"review",{rev:1,stream:sample()})),/重建/)
  const disabled=await call(change(back,"disable"));await call(change(disabled,"remove"));assert.equal((await call({action:"list"})).total,0)
})

test("a child, its driver, the chain, and a manual stop each cancel a pending second read",async t=>{
  const {call,skill,feeds,agent,driverRow,grant,last}=await harness(t)
  let row=await adopt(call,draft)
  for(const component of [null,driverRow,last,row]){
    let n=0;const reached=Promise.withResolvers()
    const stream=grant(async signal=>{
      if(++n===1)return packet("loading",1)
      reached.resolve();return new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(Error("stop")),{once:true}))
    })
    const end=assert.rejects(call(use(row,"review",{stream})))
    await reached.promise
    if(!component)feeds.revoke(agent)
    else if(component===row)await call(change(row,"disable"))
    else{const d=await skill(change(component,"disable"));await skill(use(d,"rollback",{rev:1}))}
    await end;assert.equal(n,2);assert.equal(feeds.list(agent,"A").length,0)
  }
})

test("practice requires a host witness; duplicate proofs, wrong steps, and self-reported success cannot trigger a draft",async t=>{
  const {call,grant,agent,practice}=await harness(t)
  const trial=(number,tweak=()=>{})=>{
    let n=0
    const stream=grant(async()=>packet(++n===1?"loading":"ready",n),async()=>{
      const events=steps.map(({expect:state},i)=>({...target,state,revision:i+1}));tweak(events);return {number,events}
    })
    return call({action:"practice",scene,steps,stream})
  }
  await assert.rejects(call({action:"practice",scene,steps,stream:sample()}))
  await assert.rejects(call({action:"practice",scene,steps,stream:sample(),verified:true}))
  assert.equal((await trial(1)).practice.accepted,1)
  assert.equal((await trial(1)).practice.duplicates,1)
  const fake=await trial(2,s=>s[0].state="ready");assert.equal(fake.reason,"conflict");assert.equal(fake.practice.streak,0)
  for(const i of [3,4,5])assert.equal((await trial(i)).practice.eligible,false)
  agent.id=randomUUID();const next=await trial(6);assert.equal(next.practice.eligible,true)
  const listed=await call({action:"list"});assert.equal(listed.total,0);assert.equal(listed.proposals.length,1)
  const stats=listed.proposals[0].stats;assert.equal(stats.handoffs,1);assert.equal(stats.duplicates,1)
  assert.equal(stats.lastFailure,"conflict");assert.ok(stats.lastVerifiedAt>0)
  const proposal=listed.proposals[0].proposal
  const plan=await call({action:"draft",id:"learned",base:"new",proposal,description:"trial"})
  assert.equal(plan.active,null);assert.equal(plan.lastCheck,null)
  await call({action:"dismiss",proposal});assert.equal((await call({action:"list"})).proposals.length,0)
  assert.doesNotMatch(JSON.stringify([...practice.values()]),/gen-7|"job"|"observation"|"sourceId"/)
  const records=await call({action:"records"});assert.equal(records.total,1);assert.equal(records.items[0].dismissed,true)
  await call({action:"forget",record:records.items[0].record});assert.equal((await call({action:"records"})).total,0)
  assert.equal((await call({action:"list"})).total,1)
})

test("an update that outlives publication cannot leave practice credit behind",async t=>{
  const {grant,practice,call}=await harness(t)
  const writing=Promise.withResolvers()
  const saved=practice.put;let expired=false,n=0
  const read=async()=>packet(++n===1?"loading":"ready",n)
  const stream=grant(read,async()=>({number:1,events:steps.map((s,i)=>({...target,revision:i+1,state:s.expect}))}))
  practice.put=async(k,s)=>{await saved(k,s);expired=true;writing.resolve();await new Promise(resolve=>setTimeout(resolve,360))}
  const resultTask=call({action:"practice",scene,steps,stream})
  await writing.promise
  const intermediate=call({action:"records"})
  const result=await resultTask
  assert.equal((await intermediate).total,0)
  assert.ok(expired);assert.equal(result.status,"handoff");assert.equal(result.reason,"stale");assert.equal(result.value,null)
  assert.equal(practice.size,0)
})

test("a child returning a malformed decision on an unseen row cannot publish it",async t=>{
  const {call,skill,make}=await harness(t)
  await adopt(skill,make("unseen","x=>x.observation.key==='job'&&x.observation.revision===2?{status:'done',value:99,verified:true}:{status:'done',value:x.observation.state}"))
  const row=await adopt(call,{...draft,steps:[steps[0],{...steps[1],id:"unseen"}]})
  const result=await call(use(row,"review",{stream:sample()}));assert.equal(result.status,"handoff")
  assert.equal(result.value,null);assert.equal(result.reason,"invalid-update")
})
