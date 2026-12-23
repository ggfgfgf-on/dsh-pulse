import test from "node:test"
import assert from "node:assert/strict"
import {checkOwner,checkedJournal,constrainVisual} from "../authoring/motion-journal.js"
import {StorySession,storyTool} from "../authoring/story.js"
import {historyOf,describeAt} from "../authoring/story-state.js"
import {PanelBus} from "../authoring/sense/live.js"
import {now} from "../authoring/sense/native.js"
import {randomUUID} from "node:crypto"
const owner={pid:33,birth:"109",window:"1314"},binding={instance:"A",context:"demo",version:"1"}
const sample={key:"row17",instance:"1",box:[100,100,200,200]},other={key:"row18",instance:"7",box:[300,100,400,200]}
const ticket={id:randomUUID(),origin:401,owner,reader:{binding}}
const row=(atMs,items=[sample,other])=>({revision:atMs+1,atMs,complete:true,items})
const make=rows=>({source:ticket.id,origin:ticket.origin,owner,binding,rows})
const record={boxes:[sample.box,sample.box,sample.box],reason:"end"}
const run=rows=>constrainVisual(record,[1,24,50],[6,31,60],checkedJournal(make(rows),ticket))

test("a reordering retains the same instance, but a swap between two frames is final",()=>{
  assert.equal(run([row(0),row(16,[other,sample])]),record)
  const changed=run([row(0),row(13,[{...sample,instance:"2"}]),row(16)])
  assert.equal(changed.reason,"binding");assert.equal(changed.boxes.length,1)
  assert.equal(run([row(0),row(18,[]),row(20)]).boxes.length,1)
  assert.equal(run([row(0),row(31,[{...other,box:sample.box},sample])]).reason,"ambiguous")
  assert.equal(run([row(0),row(42,[{...sample,box:other.box}])]).reason,"alignment")
})

test("a future observation, revoked instance or missing coverage never extends a visual trace",()=>{
  assert.deepEqual(run([row(10)]),{boxes:[],reason:"evidence"})
  assert.equal(constrainVisual(record,[1,92,120],[2,104,123],[row(0)]).boxes.length,1)
  assert.equal(constrainVisual(record,[1,15,105],[4,98,189],[row(0),row(98)]).reason,"evidence")
  for(const patch of [{origin:42},{owner:{...owner,window:"1315"}},{binding:{...binding,version:"2"}},
    {source:randomUUID()},{rows:[row(0),row(0)]},{rows:[row(3,[sample,sample])]},
    {rows:[row(0,[{...sample,key:"local:1"}])]},{rows:[{...row(0),complete:false}]}])
    assert.throws(()=>checkedJournal({...make([row(0)]),...patch},ticket))
  for(const change of [{pid:34},{birth:"12"},{window:"98"}])assert.throws(()=>checkOwner({motionOwner:owner},{...owner,...change},owner))
})

test("a model cannot choose an adapter, replace the evidence or continue after unregister",async t=>{
  const agent={id:"lab"},bus=new PanelBus(),life=new AbortController(),out=[],active=new AbortController()
  const panel={agent,bus,life,feed:{},app:{send:m=>out.push(m)}}
  const ctx={get:k=>k==="attachments"?{async saveImage(){return {attachmentId:"local"}}}:{scopeOf:async sessionId=>({sessionId,workspaceRoot:"A"})}}
  const observed=Promise.withResolvers(),slow=Promise.withResolvers()
  const reader={binding,motionOwner:owner,lifetime:active.signal,motionJournal(){observed.resolve();return slow.promise}}
  const story=panel.story=new StorySession(ctx,panel,async()=>reader);t.after(()=>story.drop())
  const push=m=>{bus.event(m);story.event(m)}
  push({kind:"cut",id:5});push({kind:"state",mode:"window",stage:"preview",binding:{pid:owner.pid,birth:owner.birth}})
  const signal=AbortSignal.timeout(2800),op=story.arm(signal,["motion","api","test"])
  await new Promise(setImmediate);const {source}=out.at(-1)
  push({kind:"story-started",id:5,source,origin:now(),owner});await op
  push({kind:"story-ready",id:5,source,count:2,width:480,height:320,previews:0,maxGapMs:17,lastMs:18,trimmed:false,expires:now()+55000,
    cells:[{cell:1,atMs:1,readyMs:4,sample:1,role:"context"},{cell:2,atMs:18,readyMs:20,sample:2,role:"context"}]})
  const tool=storyTool(a=>a===agent?panel:null),call=args=>tool.execute(args,{agent,signal})
  const args={action:"motion",source,cell:1,region:sample.box}
  for(const patch of [{adapter:"other"},{rows:[]},{application:sample},{window:owner.window}])assert.throws(()=>call({...args,...patch}))
  await assert.rejects(call(args),/sheet/)
  const pending=call({action:"sheet",source});await new Promise(setImmediate)
  push({...out.at(-1),kind:"story-image",crop:false,encoded:Buffer.from([137,80,78,71,13,10]).toString("base64")});await pending
  await assert.rejects(call({...args,action:"track"}),/motion/)
  const result=assert.rejects(call(args));await observed.promise;active.abort();slow.resolve(make([row(1)]));await result
  assert.equal((await call({action:"list"})).sources.length,0);assert.ok(!out.some(m=>m.kind==="story-batch"))
})

test("state cannot disclose a later break before the determining frame arrives",()=>{
  const times=[1,21,41,61],ready=[8,29,49,70],geometry={width:640,height:400}
  const complete=historyOf(geometry,1,times,ready,{boxes:Array(4).fill(sample.box),reason:"end"},true,0)
  const stopped=historyOf(geometry,1,times,ready,{boxes:Array(2).fill(sample.box),reason:"ambiguous"},true,1)
  for(const t of [0,8,21,29,39,49,52,69.99])assert.deepEqual(describeAt(stopped,t,48),describeAt(complete,t,48))
  assert.equal(describeAt(stopped,69).observed.sample,2)
  const later=describeAt(stopped,70);assert.equal(later.reason,"ambiguous");assert.equal(later.detectedAtMs,70)
  assert.equal(describeAt(complete,70).observed.sample,3);assert.equal(describeAt(complete,2000).status,"stale")
  const final=historyOf(geometry,1,[1941,1961,1981],[1944,1964,1987],{boxes:Array(3).fill(sample.box),reason:"end"},true,0)
  assert.equal(describeAt(final,1999).observed.sample,2);assert.equal(describeAt(final,2000).observed.sample,3)
})

test("a native replacement invalidates old cached evidence even on same-process wrong window",async t=>{
  const agent={id:"lab"},bus=new PanelBus(),life=new AbortController(),out=[],active=new AbortController()
  const panel={agent,bus,life,feed:{},app:{send:m=>out.push(m)}}
  const ctx={get:k=>k==="attachments"?{async saveImage(){return {attachmentId:"local"}}}:{scopeOf:async sessionId=>({sessionId,workspaceRoot:"A"})}}
  const reader={binding,motionOwner:owner,lifetime:active.signal,motionJournal(){throw Error("unexpected read")}}
  const story=panel.story=new StorySession(ctx,panel,async()=>reader);t.after(()=>story.drop())
  const push=m=>{bus.event(m);story.event(m)}
  push({kind:"cut",id:5});push({kind:"state",mode:"window",stage:"preview",binding:{pid:owner.pid,birth:owner.birth}})
  const signal=AbortSignal.timeout(3000),asked=story.arm(signal,["motion"])
  await new Promise(setImmediate);const {source}=out.at(-1)
  push({kind:"story-started",id:5,source,origin:now()});await asked
  push({kind:"story-ready",id:5,source,count:2,width:640,height:400,previews:0,maxGapMs:17,lastMs:18,trimmed:false,expires:now()+55000,
    cells:[{cell:1,atMs:1,readyMs:4,sample:1,role:"context"},{cell:2,atMs:18,readyMs:20,sample:2,role:"context"}]})
  const tool=storyTool(a=>a===agent?panel:null),call=args=>tool.execute(args,{agent,signal})
  const first=call({action:"sheet",source});await new Promise(setImmediate)
  push({...out.at(-1),kind:"story-image",crop:false,encoded:Buffer.from([137,80,78,71,13,10]).toString("base64")});await first
  await assert.rejects(call({action:"motion",source,cell:1,region:[100,200,125,400]}),/16×80/)
  await assert.rejects(call({action:"motion",source,cell:1,region:[0,0,900,900]}),/20–250/)
  const old=story.current;assert.equal(old.traces.size,0);assert.ok(old.saved.has(0))
  const objectId=randomUUID();old.traces.set("track:motion:existing",{track:{objectId,fromCell:1},history:{rows:[]}});old.saved.set("track:motion:existing",{})
  const thrown=assert.rejects(story.arm(signal,["motion","api","test"]),/日志不完整|窗口已变/);await new Promise(setImmediate)
  push({kind:"story-started",id:5,source:out.at(-1).source,origin:now(),owner:{...owner,window:"321"}});await thrown
  assert.equal(old.saved.size,0);assert.equal(old.traces.size,0);assert.equal((await call({action:"list"})).sources.length,0)
  for(const query of [{action:"sheet",source},{action:"state",source,objectId},{action:"zoom",source,cell:1}])await assert.rejects(call(query))
})
