import test from "node:test"
import assert from "node:assert/strict"
import {propose,SemanticPair,GrantClock} from "../authoring/field.js"
import {Senses} from "../authoring/sense/hub.js"
import {Observations} from "../authoring/streams.js"

const readState=(state,revision=1)=>({role:"order",instance:"v3",key:"r2",state,revision})
function traces(){
  const seq=(n,layout)=>[["open","check","checked"],["checked","save","stored"],["open","refer","review"],["review","file","stored"]].map(([a,action,b],i)=>({
    run:"run"+n,layout,action,prior:readState(a,i),after:readState(b,i+1),outcome:"applied",ticket:`op-${n}-${i}`,observer:"journal"}))
  return {action:"plan",input:{current:readState("open"),goal:"stored",training:[...seq(1,"cards"),...seq(2,"list")],holdout:seq(3,"other")}}
}

test("learn from consistent transitions and return a new proposal only on fresh state",async t=>{
  const s=new Senses(new Observations());t.after(()=>s.close())
  const spec=traces(),first=await s.invoke(spec,{id:"case"},"scope",AbortSignal.timeout(800))
  assert.equal(first.steps.length,2);assert.equal(first.steps[1].predicted,"stored");assert.equal(first.authorized,false)
  const next=structuredClone(spec);const {role,...old}=next.input.current;next.input.previous=old
  assert.equal(propose(next).reason,"stale-or-replaced")
  next.input.current=readState("open",2);next.input.blocked=[first.steps[0].action]
  const other=propose(next);assert.equal(other.replanned,true);assert.notEqual(other.fingerprint,first.fingerprint)
  assert.equal(other.requiresFreshReview,true);assert.notEqual(other.steps[0].action,first.steps[0].action)
  next.input.current.instance="new";assert.equal(propose(next).status,"abstain")
  await assert.rejects(s.invoke({...spec,approval:true},{id:"case"},"scope",AbortSignal.timeout(800)))
})
test("conflicting outcome, overlapping holdout, replayed evidence, no independent trial all abstain",()=>{
  const x=traces();x.input.holdout[0].outcome="unknown";x.input.holdout[2].after.instance="replaced"
  assert.equal(propose(x).status,"abstain")
  const y=traces();y.input.holdout[1].layout="cards";assert.equal(propose(y).reason,"overlap")
  const z=traces();z.input.training[0].ticket=z.input.holdout[2].ticket;assert.equal(propose(z).reason,"duplicate-proof")
  const w=traces();w.input.training=w.input.training.slice(0,4);assert.equal(propose(w).status,"abstain")
})

const selector={role:"button",label:"检查"},obj={key:"inspect",role:"button",state:"visible",instance:"first",box:[2,4,17,49]}
const frame=(...items)=>({values:{structure:{items,sourceId:"app",revision:8},text:items.map(i=>({key:i.key,label:"检查"}))}})
test("ambiguity, anonymous keys and replacement even after a lost frame suppress the target",()=>{
  const s=new SemanticPair(selector)
  assert.equal(s.read(frame({...obj,key:"local:1"})).reason,"unstable")
  assert.equal(s.read(frame(obj,{...obj,key:"k"})).reason,"ambiguous")
  assert.equal(s.read(frame(obj)).reason,"need-second-read")
  const result=s.read(frame({...obj,box:[5,6,25,65]}));assert.equal(result.status,"candidate");assert.equal(result.authorized,false)
  assert.equal(s.read(frame()).reason,"missing");assert.equal(s.read(frame({...obj,instance:"new"})).reason,"replaced")
  assert.equal(s.read(frame(obj)).reason,"replaced")
})
test("language variants are compared as whole labels; identity hints cannot hide name collisions",()=>{
  const caption=(label,other)=>{
    const r=frame(obj,...(other?[{...obj,key:"other",instance:"second"}]:[]))
    r.values.text[0].label=label
    if(other)r.values.text[1].label=other
    return r
  }
  for(const [label,rendered] of [["Réviser","RÉVISER"],["check now","ＣＨＥＣＫ　Now"],["確認","確認"],["مراجعة","مراجعة"]]){
    const pair=new SemanticPair({...selector,label,key:obj.key,instance:obj.instance})
    assert.equal(pair.read(caption(rendered,label)).reason,"ambiguous")
    assert.equal(pair.read(caption(rendered)).reason,"need-second-read")
    assert.equal(pair.read(caption(rendered+" 2")).reason,"missing")
    assert.equal(pair.read(caption(label)).reason,"need-second-read")
    const r=pair.read(caption(rendered));assert.equal(r.status,"candidate");assert.equal(r.authorized,false)
  }
})
test("grant clock allows bounded drift, but not resets, backward samples, drift jumps or silent domain changes",()=>{
  const mark=(k,off=35)=>({sentMs:k,receivedMs:k+2,remoteMs:k+off,sampleMs:k+off-1})
  for(const invalid of [c=>c.read(mark(90),90,95,1),c=>c.read(mark(165),165,168,2),c=>c.read(null,200,205,1),c=>c.read(mark(180,60),180,182,1),c=>c.read(mark(1700),1700,1703,1)]){
    const c=new GrantClock();c.read(mark(0),0,4,1);c.read(mark(100,35.01),100,105,1);assert.throws(()=>invalid(c))
    assert.throws(()=>c.read(mark(250),250,253,1))
  }
})

function liveKit(t){
  const agent={id:"orders"},root="work",scope={sessionId:agent.id,workspaceRoot:root}
  const feeds=new Observations(),s=new Senses(feeds,{workspaceFiles:{scopeOf:()=>scope}})
  const source={binding:{instance:"desk",version:"v1",context:"grid"},generation:1,revision:1,items:[
    {key:"r2",instance:"v3",role:"order",state:"open",box:[20,50,220,100],label:"受控订单"},
    {key:"r3",instance:"v7",role:"order",state:"private",box:[220,50,420,100],label:"不得回传"}]}
  let count=0,hook=()=>{}
  s.readers.register({name:"orders",open:()=>({binding:source.binding,get generation(){return source.generation},
    read({text}){assert.equal(text,true);hook(++count);const {binding,revision,items}=source;return {binding,revision,items}}})})
  t.after(async()=>{feeds.close();await s.close()})
  const {current,...input}=traces().input
  const grant=async(text=true)=>{
    await s.command("listen api orders"+(text?" text":""),null,agent,root,AbortSignal.timeout(2000))
    return {action:"planLive",source:feeds.list(agent,root)[0].source,target:{role:"order",label:"受控订单"},input}
  }
  return {source,grant,s,feeds,agent,get count(){return count},hook:fn=>{hook=fn},
    call:(args,ctl=AbortSignal.timeout(3000))=>s.invoke(args,agent,root,ctl)}
}

test("live planning uses a single text grant and two host reads, never caller state or sibling content",async t=>{
  const x=liveKit(t);const raw=await x.grant()
  await assert.rejects(x.call({...raw,input:{...raw.input,current:readState("stored")}}));assert.equal(x.count,0)
  const advice=await x.call(raw);assert.equal(advice.status,"candidate");assert.equal(advice.observations,2);assert.equal(x.count,2)
  assert.equal(advice.authorized,false);assert.equal(advice.verified,false);assert.ok(advice.continuation)
  assert.doesNotMatch(JSON.stringify(advice),/受控订单|不得回传|private|r2|v3|box|op-1-/)
  await assert.rejects(x.call(raw));await assert.rejects(x.call(await x.grant(false)));assert.equal(x.count,2)
})
test("live replan after correction excludes the rejected action and consumes the prior proposal",async t=>{
  const x=liveKit(t),a=await x.call(await x.grant());x.source.revision++
  const b=await x.grant();b.continueFrom=a.continuation;b.input.blocked=[a.steps[0].action]
  const alt=await x.call(b);assert.equal(alt.status,"candidate");assert.equal(alt.replanned,true)
  assert.notEqual(a.steps[0].action,alt.steps[0].action);assert.notEqual(a.continuation,alt.continuation)
  const reused=await x.call({...await x.grant(),continueFrom:a.continuation});assert.equal(reused.reason,"expired-plan")
})
test("live replan refuses stale or replaced objects, change of producer or user revocation",async t=>{
  for(const change of ["stale","new-id","generation","revoke"]){
    const x=liveKit(t),first=await x.call(await x.grant())
    if(change!=="stale")x.source.revision++
    if(change==="new-id")x.source.items[0].instance="different"
    if(change==="generation")x.source.generation++
    if(change==="revoke")x.s.revoke(x.agent)
    const r=await x.call({...await x.grant(),continueFrom:first.continuation})
    assert.equal(r.status,"abstain",change);assert.equal(r.authorized,false);assert.deepEqual(r.steps,[])
  }
})
test("an unstable or cancelled second read cannot create a plan",async t=>{
  const x=liveKit(t);x.hook(k=>{if(k===2)x.source.revision++})
  assert.equal((await x.call(await x.grant())).reason,"changing-snapshot")
  const y=liveKit(t),ctl=new AbortController();y.hook(()=>ctl.abort());await assert.rejects(y.call(await y.grant(),ctl.signal));assert.equal(y.count,1)
})

test("changing producer between grant and first read invalidates the entire window",async t=>{
  const x=liveKit(t),req=await x.grant();x.source.generation++
  await assert.rejects(x.call(req),/来源/);assert.equal(x.count,1)
  await assert.rejects(x.call(req),/expired/)
})

test("two semantic reads must share one revision even when the label and instance match",()=>{
  const pair=new SemanticPair(selector),a=frame(obj),b=frame(obj);b.values.structure.revision++
  assert.equal(pair.read(a).reason,"need-second-read");assert.equal(pair.read(b).reason,"changing-snapshot")
  assert.equal(pair.read(b).status,"candidate")
  b.values.text.push({key:obj.key,label:"other"});assert.equal(pair.read(b).reason,"ambiguous")
})
