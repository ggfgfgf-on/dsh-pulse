import assert from "node:assert/strict"
import {test} from "node:test"
import {randomUUID} from "node:crypto"
import {ReaderRegistry} from "../authoring/sense/structured.js"
import {SceneRecords} from "../authoring/scene-records.js"
import {sceneRequest} from "../authoring/visual-scene.js"
import {SceneMemory} from "../authoring/visual-scene.js"
import {LiveFollow} from "../authoring/live-follow.js"
import {now} from "../authoring/sense/native.js"

const names=["星","叶"],regions=[[40,60,200,300],[510,550,670,790]]
const expected=names.map((name,i)=>({name,key:"key"+i,instance:"item"+i,container:"main",generation:4}))
const owner={pid:42,birth:"123",window:"56"},binding={instance:"doc",version:"v1",context:"tab"}
const candidates=()=>regions.map((region,i)=>({slot:i+1,region:[...region],state:"candidate",view:1,segment:1}))
function rig(){
  const ticket={...owner,origin:100,source:randomUUID(),readerLife:new AbortController()},life=new AbortController()
  const data={ordinal:1,acquired:111,ready:112};let clock=118,edit
  const reader={binding,motionOwner:owner,sceneTargets:structuredClone(expected),lifetime:life.signal,sceneAt(q){
    const {signal,...req}=q;const row={...req,owner:{...owner},binding:{...binding},revision:req.ordinal,complete:true,
      items:expected.map(({name,...r},i)=>({...r,box:regions[i].slice()}))}
    return edit?.(row)??row
  }}
  const gate=new SceneRecords(reader,ticket,owner,names,()=>clock)
  return {reader,ticket,gate,data,life,setTime:t=>clock=t,read(change,targets=candidates()){edit=change;const result=gate.assess(targets,data);data.ordinal++;return result}}
}
const cmd="follow scene 星=a@1234567890abcdef 叶=b@1234567890abcdef"

test("a record source is optional and explicit, never stored as a view",()=>{
  assert.equal(sceneRequest(cmd).readerName,undefined)
  const q=sceneRequest(cmd+" records=cards pace=even seconds=4 when=星与叶持续靠近");assert.equal(q.readerName,"cards");assert.ok(q.even);assert.deepEqual(q.condition.pair,[1,2])
  for(const tail of [" records=cards records=cards"," records=x@y"," records="," pace=even records=cards"," seconds=5 records=cards"," records=Bad"])assert.throws(()=>sceneRequest(cmd+tail))
})

test("registry does not lend a stage, audit or generic source to a scene",async()=>{
  const r=new ReaderRegistry(),t=rig(),agent={id:"s1"},life=new AbortController(),use=name=>r.bind(name,agent,"test",life.signal,life.signal,false,names)
  r.register({name:"classic",association:true,open:()=>assert.fail("wrong type")})
  const drop=r.register({name:"items",scene:true,open:opts=>{assert.equal(opts.purpose,"scene");assert.deepEqual(opts.names,names);return {...t.reader,read(){}}}})
  assert.deepEqual(r.sceneNames(),["items"]);await assert.rejects(use("classic"),/场景/);const reader=await use("items");assert.ok(reader.sceneAt)
  drop();assert.ok(reader.lifetime.aborted);assert.deepEqual(r.sceneNames(),[]);r.close()
})

test("the same geometry cannot revive a replaced record or an ABA generation",()=>{
  for(const delta of [{instance:"other"},{generation:5},{container:"side"}])for(const i of [0,1]){
    const t=rig();assert.equal(t.read(),"matched");assert.equal(t.read(s=>{Object.assign(s.items[i],delta)}),"changed");assert.equal(t.read(),"unavailable")
  }
})

test("association is bijective, order independent and cannot create a hidden box",()=>{
  const x=rig();assert.equal(x.read(s=>{s.items.reverse()}),"matched")
  assert.equal(x.read(s=>{s.items.push({...s.items[0],instance:"b",key:"third"})}),"ambiguous")
  assert.equal(x.read(s=>{s.items[1].key=s.items[0].key}),"ambiguous")
  const t=candidates();t[0].region=null;t[0].state="partial";assert.equal(x.read(undefined,t),"missing")
  assert.equal(x.read(s=>{s.items[0].box=regions[1]}),"missing");assert.equal(x.read(),"matched")
})

test("proof must cover both capture endpoints and be fresh at delivery",()=>{
  for(const change of [s=>{s.through--},s=>{s.stamp++},s=>{s.through+=30},s=>{s.ordinal++},s=>{s.challenge=randomUUID()}])assert.equal(rig().read(change),"stale")
  const t=rig();assert.equal(t.read(),"matched");assert.equal(t.read(s=>{s.revision=0}),"stale");t.setTime(231);assert.equal(t.read(),"stale")
  const q=rig();assert.equal(q.read(()=>{q.setTime(232)}),"stale");assert.equal(rig().read(s=>Promise.resolve(s)),"missing")
})

test("an old window, changed source, bad context, detached reader or leaked session cannot supply evidence",()=>{
  for(const change of [s=>{s.owner.window="88"},s=>{s.origin++},s=>{s.source=randomUUID()},s=>{s.binding.context="stale"}]){
    const t=rig();assert.equal(t.read(change),"unavailable");assert.equal(t.read(),"unavailable")
  }
  const x=rig();assert.equal(x.read(()=>{x.ticket.readerLife.abort()}),"unavailable")
  const y=rig();y.life.abort();assert.equal(y.read(),"unavailable")
  const z=rig();assert.throws(()=>new SceneRecords(z.reader,z.ticket,{...owner,birth:"other"},names));assert.throws(()=>new SceneRecords(z.reader,z.ticket,owner,[...names].reverse()))
})

test("only aligned evidence reaches the panel, and missing proof cuts off relations and event dwell",async t=>{
  const agent={id:"watch"},session={agent,life:new AbortController(),bus:{binding:owner,epoch:3},app:{send:m=>events.push(m)}},events=[]
  const live=new LiveFollow({get:()=>({scopeOf:async sessionId=>({sessionId,workspaceRoot:"demo"})})},session);t.after(()=>live.close())
  const terms=names.map(name=>({name,views:["v"]})),scene=new SceneMemory(terms),proof=rig(),at=now()-5
  const s=live.current={...owner,id:3,root:"demo",origin:at-90,source:proof.ticket.source,scene,terms,visual:true,viewCount:2,newest:at,started:Promise.withResolvers(),processed:0,records:proof.gate,paused:0,skipped:0,sent:true}
  const put=()=>live.publishTargets(s,{status:"following",reason:"match",targets:candidates()},{ordinal:s.processed+1,acquired:s.newest,ready:s.newest})
  const verify=new SceneRecords(proof.reader,{...proof.ticket,origin:s.origin},owner,names);s.records=verify;put();const okay=await live.read(session.life.signal)
  assert.equal(okay.scene.records.current,"matched");assert.equal(okay.scene.relations.length,1);assert.equal(okay.actionable,false);assert.equal(okay.identityVerified,false)
  assert.doesNotMatch(JSON.stringify(okay),/challenge|item0|key0|binding|generation/)
  s.newest=now();proof.reader.sceneAt=()=>null;put();const held=await live.read(session.life.signal);assert.equal(held.scene.records.current,"missing");assert.equal(held.scene.relations.length,0);assert.ok(held.targets.every(v=>!v.region))
  for(let i=0;i<6;i++){s.newest=now();put()}
  assert.equal(s.records.counts.missing,7);assert.deepEqual(scene.describe(null).advice,[])
  assert.ok(scene.describe(null).history.every(q=>q.missing===0))
  assert.equal(events.at(-1).targets.filter(t=>t.region).length,0);live.finish(s,"cancelled");assert.equal((await live.read(session.life.signal)).targets.length,0)
  assert.match(events.at(-1).text,/同窗记录相符 1 帧/)
})

test("same-window checks accept late five-minute samples but never recycled or over-budget ordinals",()=>{
  const x=rig();x.data.ordinal=721;assert.equal(x.read(),"matched")
  x.data.ordinal=721;assert.equal(x.read(),"stale")
  x.data.ordinal=3600;assert.equal(x.read(),"matched");assert.equal(x.read(),"missing")
})

test("same-workspace finish retains only the bounded segment counts in a temporary local summary",async t=>{
  const session={agent:{id:"fixture"},life:new AbortController(),bus:{binding:owner,epoch:5},app:{send(){}}}
  const workspace={scopeOf:async sessionId=>({sessionId,workspaceRoot:"demo"})}
  const f=new LiveFollow({get:()=>workspace},session);t.after(()=>f.close())
  const terms=names.map(name=>({name,views:["confidential"]})),scene=new SceneMemory(terms,null,300)
  for(let i=0;i<10;i++)scene.observe(candidates(),false,i*30000+320)
  const promise=Promise.withResolvers();promise.promise.catch(()=>{})
  f.current={...owner,id:5,root:"demo",origin:now()-270320,seconds:300,source:"private-id",scene,terms,visual:true,
    viewCount:2,started:promise,processed:10,skipped:0,sent:true}
  f.finish(f.current,"end");clearTimeout(f.current.timer);f.current=null
  const summary=await f.checkedSummary()
  assert.equal(summary.split("全部有框").length-1,10);assert.match(summary,/270–271 秒/)
  assert.doesNotMatch(summary,/private-id|confidential|星|叶|region|300 秒/)
  assert.equal((await f.read(session.life.signal)).status,"inactive")
  f.lastSummary.expires=0;assert.equal(await f.checkedSummary(),"")
})
