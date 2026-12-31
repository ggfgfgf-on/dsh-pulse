import {strict as assert} from "node:assert"
import test from "node:test"
import {LocalReaction,replayRule,ruleSpec,ruleInput} from "../authoring/reaction.js"
import {Patterns,sampleTables} from "../authoring/patterns.js"
import {splitRules} from "../authoring/rules.js"

const sample="badge@1234567890abcdef",ref="gate@1122334455667788"
const target="示范图案",pattern={sample,refs:[ref],evidence:"both"}
const full={target,pattern:{...pattern,review:{withinMs:52,recover:true}}}
const simple={target,pattern},strict={target,pattern:{...pattern,review:{withinMs:52}}}
const f=(ms,state,extra={})=>({ms,state,quality:"ok",...extra})
const on=ms=>f(ms,"present"),off=ms=>f(ms,"absent"),unsure=ms=>f(ms,"ambiguous")
const run=(frames,spec=full)=>replayRule(spec,frames)

test("old immediate rules and new time-bounded rules take the same read-only route",()=>{
  for(const rule of [simple,strict,full]){
    const parsed=ruleSpec.parse(rule);const a=ruleInput({rule:parsed,seconds:6});assert.equal(a.flash,"direct");assert.equal(a.terms[0].color,"pattern")
  }
  const seq=[off(0),on(10),on(11),on(14),on(19)]
  assert.deepEqual(run(seq,simple).ordinals,[2]);assert.deepEqual(run(seq).ordinals,[4])
  assert.deepEqual(run([off(0),on(10),on(62)]).ordinals,[3]);assert.equal(run([off(0),on(10),on(63),on(80)]).reviewTimeouts,1)
})

test("a rejected upgrade leaves a running older rule pinned",async()=>{
  const {RuleBook}=await import("../authoring/rules.js")
  const table=()=>{const t=new Map();t.put=(k,v)=>t.set(k,v);return t}
  const book=new RuleBook(splitRules(table(),table(),table(),table()),new Patterns(table())),call=q=>book.call("A",q)
  const key=await book.patternCommand("A","learn crest",async()=>({patch:{box:[100,100,200,200],aspect:17778,bits:"a5".repeat(32)},current:()=>{}}),()=>{})
  const draft=await call({action:"draft",id:"demo",base:"new",rule:{target,pattern:{sample:key}}})
  const cases=[{frames:[off(0),on(6)].map(({state,ms})=>({state,ms})),expected:[2]},{frames:[{state:"present",ms:0}],expected:[]}]
  const test=await call({action:"test",id:"demo",rev:1,base:draft.tag,tests:cases})
  const entry=await call({action:"activate",id:"demo",rev:1,base:test.tag})
  const pin=await book.pin("A",entry.command.slice(7))
  await assert.rejects(call({action:"draft",id:"demo",base:entry.tag,rule:{target,pattern:{sample:key,review:{withinMs:50}}}}),/新规则名/)
  assert.equal(pin.signal.aborted,false);assert.equal((await call({action:"read",id:"demo"})).command,entry.command)
  await call({action:"disable",id:"demo",base:entry.tag});assert.ok(pin.signal.aborted);await book.close()
})

test("summary checks workspace both while observing and after a successful run",async()=>{
  const {LiveFollow}=await import("../authoring/live-follow.js")
  for(const after of [false,true]){
    let root="A";const sent=[]
    const bus={epoch:5,binding:{pid:3,birth:"11"}},life=new AbortController()
    const f=new LiveFollow({get:()=>({scopeOf:async()=>({sessionId:"agent",workspaceRoot:root})})},
      {agent:{id:"agent"},bus,life,app:{send:e=>sent.push(e)}})
    const ctl=new AbortController();const t=f.current={root,id:5,pid:3,birth:"11",flash:"direct",sent:true,started:{reject(){}},
      processed:4,rule:{id:"internal-example",rev:1,rule:full,signal:ctl.signal,release(){}},onChange:()=>{},gate:new LocalReaction(full)}
    if(after)f.finish(t,"end");assert.match(await f.checkedSummary(),/internal-example/);sent.length=0
    root="B";assert.equal(await f.checkedSummary(),"");assert.equal(f.lastSummary,null);assert.equal(f.current,null);assert.doesNotMatch(JSON.stringify(sent),/internal-example/);assert.doesNotMatch(await f.checkedSummary(),/internal-example/)
    root="A";assert.equal(await f.checkedSummary(),"");await f.close()
  }
})

test("explain why the last uncertain state was discarded",()=>{
  const g=new LocalReaction(full),feed=(s,t)=>g.step(s,t,0,undefined,"ok")
  feed("absent",0);feed("ambiguous",53);assert.equal(g.report().oldBaselines,1);assert.match(g.status("ambiguous"),/基准过旧/)
  feed("absent",60);feed("ambiguous",65);feed("ambiguous",66);assert.match(g.status("ambiguous"),/复查中断/)
})

test("one uncertain onset needs prior absence and two new clear source frames",()=>{
  const stream=[off(0),unsure(10),on(17),on(20),on(21),on(31)]
  assert.equal(run(stream,strict).triggers,0);assert.deepEqual(run(stream).ordinals,[5]);assert.equal(run(stream).recovered,1)
  for(const seq of [[unsure(0),on(10),on(20)],[off(0),unsure(55),on(60),on(80)],
     [off(0),unsure(10),unsure(12),on(20),on(30)],[off(0),on(10),unsure(12),on(20),on(30)],
     [off(0),unsure(1),on(44),on(55)],[off(0),unsure(10),on(12)]])assert.equal(run(seq).triggers,0)
})

test("a hard veto, stale late arrival, known gap or weak reference cancels provisional evidence",()=>{
  for(const bad of [f(11,"absent",{quality:"changed"}),f(11,"boundary"),f(11,"present",{ageMs:120}),f(11,"present",{gap:true}),
    f(11,"ambiguous",{rejectedBy:"color"}),f(11,"ambiguous",{rejectedBy:"edge"}),f(11,"ambiguous",{rejectedBy:"both"})]){
    const result=run([off(0),unsure(5),bad,on(19),on(30),off(43),on(50),on(61)])
    assert.deepEqual(result.ordinals,[8]);assert.equal(result.recovered,0)
  }
  const r=run([off(0),f(5,"ambiguous",{rejectedBy:"both"}),on(10),on(20)]);assert.deepEqual([r.triggers,r.colorRejects,r.edgeRejects],[0,1,1])
})

test("source clock defines the review window even on a compressed readback path",()=>{
  const a=new LocalReaction(full);a.step("absent",0,0,undefined,"ok",false,0)
  a.step("present",50,45,undefined,"ok",false,5);assert.equal(a.step("present",70,4,undefined,"ok",false,66),false)
  assert.equal(a.report().reviewTimeouts,1)
  assert.deepEqual(run([off(0),on(8),on(17),off(18),unsure(30),on(40),on(55),on(115)],{...full,cooldownMs:80}).ordinals,[3])
})

test("no ambiguous rule combinations, implicit opt-in, or unsupported reason codes",()=>{
  for(const spec of [{...full,when:"clear"},{...full,confirmFrames:2},{target,pattern:{...pattern,evidence:"rgb"}},
     ...[0,7,121].map(withinMs=>({target,pattern:{...pattern,review:{withinMs}}}))])assert.equal(ruleSpec.safeParse(spec).success,false)
  assert.throws(()=>run([f(0,"present",{rejectedBy:"color"})]))
  assert.throws(()=>run([f(0,"ambiguous",{rejectedBy:"edge"})],{target,pattern:{...pattern,evidence:"color"}}))
})

test("legacy stores never receive new feature metadata or review settings",async()=>{
  const map=()=>{const x=new Map();x.put=(k,v)=>x.set(k,v);return x}
  const base=map(),added=map(),table=sampleTables(base,added),library=new Patterns(table)
  const make=(box,detail)=>({box,aspect:17778,bits:"a5".repeat(32),...(detail?{detail:{chroma:[12,-80],transitions:Array(64).fill(4)}}:{})})
  table.put("badge",{key:sample,patch:make([0,0,100,200],true)});table.put("gate",{key:ref,patch:make([200,0,300,200],false)})
  assert.equal(added.size,1);assert.equal(base.size,1);assert.deepEqual(library.detailed(""),[sample])
  assert.throws(()=>library.bind("",{target,pattern:{...pattern,sample:ref,refs:[sample]}}),/轮廓/)
  assert.ok(library.bind("",full).patches[0].detail);assert.ok(!library.bind("",{target,pattern:{sample,refs:[],radius:4}}).patches[0].detail)
  const old=map(),next=map(),book=splitRules(map(),map(),old,next)
  book.put("a",{versions:[{rule:{target,pattern:{sample}}}]});book.put("b",{versions:[{rule:full}]})
  assert.equal(old.size,1);assert.equal(next.size,1);assert.throws(()=>book.put("a",{versions:[{rule:full}]}))
})
