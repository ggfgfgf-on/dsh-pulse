import {strict as assert} from "node:assert"
import test from "node:test"
import {InstanceCheck} from "../authoring/identity-memory.js"
import {ruleSpec,replayRule} from "../authoring/reaction.js"
import {splitRules} from "../authoring/rules.js"
import {flashEvent} from "../authoring/flash.js"
import {now} from "../authoring/sense/native.js"
const key=n=>n+"@1234567890abcdef",sample=key("ready"),refs=[key("l"),key("r")]
const spec={association:"record",source:"rapid",target:"示范图案",pattern:{sample,refs,evidence:"both",radius:8,
  stages:{samples:[key("open"),key("mid")],alternatives:[key("alt")],withinMs:180,hideMs:48}}}
const owner={pid:55,birth:"321",window:"900"},binding={instance:"doc",version:"1",context:"page"},source="40db840d-347b-4b60-9ddb-7934a320d864"
const ticket={...owner,source,origin:100,rule:{exemplar:{patches:[{box:[100,100,250,250]}]}}}
const item={key:"row",container:"panel",instance:"a",generation:11,box:[110,105,260,240]}
const snapshot=(stamp,patch={})=>({owner,binding,source,origin:100,revision:stamp,stamp,through:stamp+2,items:[item],complete:true,...patch})
const get=()=>{let data;const ctl=new AbortController(),reader={associationAt:()=>data,binding,motionOwner:owner,lifetime:ctl.signal},check=new InstanceCheck(reader,ticket,owner);return {read:(v,stamp,clock=stamp+3)=>{data=v;return check.read({stamp,acquired:stamp+1,stage:1,hitBox:ticket.rule.exemplar.patches[0].box},clock)},ctl,check}}
const f=(ms,stage,evidence,meta={})=>({ms,stage,quality:"ok",evidence,state:!stage?"absent":stage<=2?"ambiguous":"present",travel:stage?"hold":"none",...meta})
const event=[f(0,0,"idle"),f(12,1,"bound",{travel:"start"}),f(26,2,"same",{travel:"move"}),f(39,0,"same"),f(52,2,"same"),f(67,4,"same"),f(79,4,"same")]

test("visible movement and one occlusion require a stable instance throughout",()=>{
  const r=replayRule(spec,event);assert.deepEqual(r.ordinals,[7]);assert.equal(r.stages.hiddenHits,1);assert.equal(r.association.corroborated,1)
  for(const evidence of ["ambiguous","changed","unknown",undefined,"bound"]){
    for(const i of [2,3,4,5,6]){const seq=structuredClone(event);seq[i].evidence=evidence;assert.equal(replayRule(spec,seq).triggers,0)}
  }
})

test("key, container, instance, or ABA generation changes all stop the link",()=>{
  for(const difference of [{key:"x"},{container:"side"},{instance:"y"},{generation:13}]){
    const g=get();assert.equal(g.read(snapshot(113),113),"bound");assert.equal(g.read(snapshot(122),122),"same")
    assert.equal(g.read(snapshot(137,{items:[{...item,...difference}]}),137),"changed")
    g.check.clear();assert.equal(g.read(snapshot(149),149),"bound")
  }
})

test("untrusted, stale or ambiguous coverage cannot supply positive evidence",()=>{
  for(const patch of [{owner:{...owner,window:"88"}},{binding:{...binding,context:"elsewhere"}},{source:"other"},{origin:2},{through:120},{through:177},{stamp:123},{complete:false},{items:[]},{items:[{...item,box:[500,500,650,660]}]},{items:[{...item,key:"local:1"}]},{items:[{...item,generation:undefined}]},{role:"secret"}])
    assert.equal(get().read(snapshot(122,patch),122),"unknown")
  const g=get();assert.equal(g.read(snapshot(122,{items:[item,{...item,key:"other"}]}),122),"ambiguous")
  assert.equal(g.read(snapshot(132),132,174),"unknown");assert.equal(g.read(snapshot(150),150),"bound")
  assert.equal(g.read(snapshot(172,{revision:148}),172),"unknown");g.ctl.abort();assert.equal(g.read(snapshot(180),180),"unknown")
})

test("owner checks reject a different process, birth, or window",()=>{
  for(const patch of [{pid:66},{birth:"abc"},{window:"7"}])assert.throws(()=>new InstanceCheck({motionOwner:owner,binding},ticket,{...owner,...patch}))
})

test("movement is optional, never a substitute for evidence",()=>{
  const plain={...spec,association:"motion"},frames=event.map(({evidence,...rest})=>rest)
  const r=replayRule(plain,frames);assert.equal(r.triggers,1);assert.equal(r.association.visualOnly,1);assert.equal(r.association.corroborated,0)
  assert.throws(()=>replayRule(plain,event));assert.equal(replayRule(spec,frames).triggers,0)
  const jump=structuredClone(event);jump[3]=f(39,0,"idle",{travel:"jump",state:"ambiguous"});assert.equal(replayRule(spec,jump).triggers,0)
  assert.equal(ruleSpec.safeParse({...spec,readerName:"app"}).success,false);assert.equal(ruleSpec.safeParse({...spec,pattern:{...spec.pattern,stages:undefined}}).success,false)
})

test("the native channel never accepts a synthetic identity field",()=>{
  let reason;const t={gate:{},origin:now()-12,flash:"rapid",rule:{rule:spec}},stamp=t.origin+1
  flashEvent({finish(_,v){reason=v}},t,{kind:"follow-flash",source:"x",id:1,ordinal:1,acquired:stamp,stamp,ready:stamp,sent:stamp,stage:1,
    state:"ambiguous",quality:"ok",refMask:0,edge:false,signals:1,screened:false,skip:0,travel:"start",evidence:"bound"})
  assert.equal(reason,"protocol")
})

test("association history cannot be written into a prior stage domain",()=>{
  const stores=Array.from({length:8},()=>{const m=new Map();m.put=(k,v)=>m.set(k,v);return m}),book=splitRules(...stores)
  const {association,...old}=spec;book.put("plain",{versions:[{rule:old}]});assert.throws(()=>book.validate("plain",{versions:[{rule:spec}]}))
  book.put("linked",{versions:[{rule:spec},{rule:old}]});assert.deepEqual(stores.map(v=>v.size),[0,0,0,0,0,0,1,1])
})

test("late source timestamps require coverage through both ends and are never used in advance",()=>{
  const frame={stamp:136,acquired:130,stage:1,hitBox:item.box},r={binding,motionOwner:owner,lifetime:new AbortController().signal,associationAt:()=>snapshot(125,{through:134})}
  const check=new InstanceCheck(r,ticket,owner);assert.equal(check.read(frame,137),"unknown");assert.equal(check.read(frame,133),"unknown")
  r.associationAt=()=>snapshot(125,{through:136});assert.equal(check.read(frame,137),"bound")
})

test("use the moved box instead of the original position, and retain it only through the candidate",()=>{
  const a={...item,box:[100,100,130,140]},b={...item,key:"other",instance:"other",box:[130,100,160,140]}
  const g=new InstanceCheck({binding,motionOwner:owner,lifetime:new AbortController().signal,associationAt:()=>snapshot(130,{items:[a,b],through:151})},ticket,owner)
  assert.equal(g.read({stamp:140,acquired:141,stage:1,hitBox:a.box},151),"bound")
  assert.equal(g.read({stamp:143,acquired:145,stage:0},151),"same")
  assert.equal(g.read({stamp:147,acquired:149,stage:2,hitBox:b.box},151),"unknown")
  g.clear();assert.equal(g.read({stamp:148,acquired:150,stage:0},151),"unknown")
})

import {ReaderRegistry} from "../authoring/sense/structured.js"
import {LiveFollow} from "../authoring/live-follow.js"

test("the reader observes the watch lifetime, not the short open timeout",async()=>{
  const reg=new ReaderRegistry(),a=new AbortController(),watch=new AbortController();let seen
  const off=reg.register({name:"cards",association:true,open({signal}){seen=signal;return {read(){},binding,motionOwner:owner,associationAt(){return null}}}})
  reg.register({name:"basic",open(){return {read(){},binding}}});assert.deepEqual(reg.associationNames(),["cards"])
  await assert.rejects(reg.bind("basic",{},"A",a.signal,watch.signal))
  const reader=await reg.bind("cards",{},"A",a.signal,watch.signal);a.abort();assert.equal(seen.aborted,false)
  watch.abort();assert.equal(seen.aborted,true);assert.equal(reader.lifetime.aborted,false);off();assert.equal(reader.lifetime.aborted,true);reg.close()
})

test("stop removes delayed frames and drops the last in-memory identity",async()=>{
  const watch=new AbortController(),slot=new AbortController(),life=new AbortController()
  const session={life,bus:{epoch:1,binding:owner}},live=new LiveFollow({},session);let count=0
  const t=live.current={...owner,id:1,readerLife:watch,reader:{lifetime:slot.signal},onReader:()=>{},started:{reject(){}},instance:{close(){count++}}}
  const start=now();live.acceptAssociation(t,{stamp:start+7,acquired:start});assert.equal(t.recordQueue.length,1)
  live.drop();assert.equal(count,1);assert.ok(watch.signal.aborted);assert.equal(t.recordQueue.length,0);assert.equal(t.reader,null);assert.equal(t.instance,null)
})

test("record and motion commands cannot borrow a previous visual or synthetic verdict",()=>{
  for(const e of ["same","bound","ambiguous","unknown","changed"]){
    const seq=structuredClone(event);seq[1].evidence=e
    assert.equal(replayRule(spec,seq).triggers,e==="bound"?1:0)
  }
  assert.equal(replayRule(spec,[...event.slice(0,3),f(27,2,"unknown"),...event.slice(3)]).triggers,0)
})
