import test from "node:test"
import assert from "node:assert/strict"
import {LocalReaction,replayRule,ruleSpec} from "../authoring/reaction.js"
import {RuleBook,splitRules} from "../authoring/rules.js"
import {flashEvent,flashText} from "../authoring/flash.js"
import {now} from "../authoring/sense/native.js"

const red={target:"红色方块"},anchor=[540,620,940,900],both={...red,pair:{mode:"both",target:"绿色圆形"}}
const then={...red,pair:{...both.pair,mode:"then",withinMs:130}}
const f=(ms,state="absent",other="absent",extra={})=>({ms,state,other,...extra})
const a=ms=>f(ms,"present"),b=ms=>f(ms,"absent","present"),ab=ms=>f(ms,"present","present")
function memory(){const m=new Map();m.put=async(k,v)=>m.set(k,v);return m}

test("both compares the same frame only; clear is an explicit transition",()=>{
  const input=[f(0),a(10),b(20),ab(30),ab(40),a(50),ab(60)]
  assert.deepEqual(replayRule(both,input).ordinals,[4,7])
  assert.deepEqual(replayRule({...both,when:"clear"},input).ordinals,[6])
  assert.deepEqual(replayRule({...both,confirmFrames:2},input).ordinals,[5])
  assert.equal(replayRule(both,[ab(0),ab(1)]).triggers,0)
})

test("sequence excludes initial, simultaneous, reversed, timed out or held candidates",()=>{
  for(const stream of [[a(0),b(10)],[f(0),ab(5)],[f(0),b(3),ab(5)],[f(0),a(1),a(49),a(80),b(132)]])
    assert.equal(replayRule(then,stream).triggers,0)
  assert.deepEqual(replayRule(then,[f(0),a(1),f(15),ab(131),ab(132),b(133)]).ordinals,[4])
  assert.equal(replayRule({...then,confirmFrames:2},[f(0),a(1),b(130),b(132)]).timeouts,1)
})

test("invalid reference, stale, ambiguity, known drop and crop edge break pending sequences",()=>{
  for(const bad of [{quality:"changed"},{quality:"flat"},{ageMs:120},{other:"ambiguous"},{other:"boundary"},{state:"boundary"},{gap:true}]){
    const input=[f(0),a(1),{...a(5),...bad},b(7),f(8),a(10),b(20)].map(q=>({quality:"ok",...q}))
    assert.deepEqual(replayRule({...then,anchor},input).ordinals,[7])
  }
  const lost=replayRule({...both,anchor},[{...f(0),quality:"ok"},{...ab(4),quality:"flat"},{...ab(10),quality:"ok"}])
  assert.equal(lost.triggers,0);assert.equal(lost.rejectedFrames,1)
})

test("synthetic input cannot omit or invent a guard, second target or action",()=>{
  for(const v of [{...then,when:"clear"},{...both,pair:{...both.pair,target:"红色圆形"}},
    {...then,pair:{...then.pair,withinMs:0}},{...both,pair:{...both.pair,withinMs:200}},
    {...both,anchor:[1,2,3,2]},{...both,action:"click"},{...both,target:"画面变化",changePct:3,area:anchor}])assert.equal(ruleSpec.safeParse(v).success,false)
  assert.throws(()=>replayRule(both,[{ms:1,state:"absent"}]))
  assert.throws(()=>replayRule(red,[f(2)]));assert.throws(()=>replayRule({...both,anchor},[f(3)]))
})

function flow(spec){
  const calls=[],live={finish(_,r){calls.push(r)},session:{app:{send:m=>calls.push(m)}}}
  const base=now()-250,gate=new LocalReaction(spec)
  const t={flash:"direct",origin:base,duration:5000,received:0,processed:0,limit:600,last:-1,skipped:0,conflicts:0,appearances:0,
    requestAt:base-1,started:{resolve(){}},rule:{id:"demo",rev:1,rule:spec},gate}
  function push(x,dt,src=dt,extra={}){
    const acquired=base+dt,edge=t.previous==="absent"&&x.state==="present"
    flashEvent(live,t,{kind:"follow-flash",id:4,source:"trial",ordinal:t.received+1,stamp:base+src,acquired,ready:acquired+.1,sent:acquired+.2,
      signals:t.received+1,skip:0,screened:false,edge,state:x.state,other:x.other,...extra});clearTimeout(t.timer)
  }
  return {gate,t,calls,push}
}

test("sequence deadline uses source time even when readback is compressed",()=>{
  const q=flow(then);q.t.origin+=180;q.t.requestAt+=180
  const step=(s,ms,src)=>q.push(s,ms+180,src+180)
  step(f(0),5,4);step(a(0),20,8);step(b(0),60,40)
  assert.equal(q.gate.fired,1)
  const t=new LocalReaction(then);t.step("absent",0,0,"absent",undefined,false,0);t.step("present",40,30,"absent",undefined,false,10)
  assert.equal(t.step("absent",155,5,"present",undefined,false,150),false);assert.equal(t.report().timeouts,1)
})

test("a full client pair can report boundary; bad packets stop before any trigger",()=>{
  const q=flow(both);q.t.origin+=180;q.t.requestAt+=180
  q.push(f(0),185);q.push(f(0,"present","boundary"),190);q.push(ab(0),195)
  assert.equal(q.gate.report().otherBoundary,1);assert.equal(q.gate.fired,0);assert.match(flashText(q.t),/触边 1/)
  q.push(a(0),205,205,{quality:"changed"});assert.equal(q.calls.at(-1),"protocol")
})

test("extended rows never enter the strict previous store; a mixed history keeps its own store",async()=>{
  const legacy=memory(),extended=memory(),book=new RuleBook(splitRules(legacy,extended)),call=q=>book.call("fixture",q)
  const v=await call({action:"draft",id:"legacy",base:"new",rule:red});assert.equal(legacy.size,1)
  await assert.rejects(call({action:"draft",id:v.id,base:v.tag,rule:both}),/另取名称/)
  const n=await call({action:"draft",id:"pair",base:"new",rule:both})
  await call({action:"draft",id:n.id,base:n.tag,rule:red});assert.equal(extended.size,1);assert.equal(legacy.size,1)
  assert.equal((await call({action:"list"})).items.length,2);await book.close()
})
