import {strict as assert} from "node:assert"
import test from "node:test"
import {LocalReaction,replayRule,ruleSpec,describeRule} from "../authoring/reaction.js"
import {splitRules} from "../authoring/rules.js"
import {flashEvent} from "../authoring/flash.js"
import {now} from "../authoring/sense/native.js"

const sample="bell@0123456789abcdef",refs=["a@1234567890abcdef","b@2345678901abcdef"]
const spec=(budgetMs=14,maxUncertain=4)=>({target:"示范图案",pattern:{sample,refs,evidence:"both",adaptive:{budgetMs,withinMs:72,maxUncertain}}})
const frame=(ms,state,grade,rest={})=>({ms,state,grade,quality:"ok",ageMs:4,nativeMs:3,...rest})
const off=t=>frame(t,"absent","other"),on=t=>frame(t,"present","strong"),partial=t=>frame(t,"ambiguous","partial")
const history=[0,12,24,36,48,60].map(off)
const probe=(tail,rule=spec(),before=history)=>replayRule(rule,[...before,...tail])

test("only a strong, timely direct onset may skip a review under a tight budget",()=>{
  const tight=probe([on(72),on(78),on(90)]),loose=probe([on(72),on(78),on(90)],spec(22))
  assert.deepEqual(tight.ordinals,[7]);assert.equal(tight.single,1);assert.equal(tight.reviewed,0)
  assert.deepEqual(loose.ordinals,[8]);assert.equal(loose.reviewed,1);assert.equal(loose.lastDecision.reason,"room")
  assert.equal(probe([on(72)],spec(15)).triggers,0)
  for(const e of [{...on(72),grade:"normal"},{...on(72),ageMs:15},{...on(72),nativeMs:14,ageMs:14}]){
    const r=probe([e,on(73),on(76)]);assert.deepEqual(r.ordinals,[9]);assert.equal(r.single,0)
  }
})

test("the decision is causal and a pending wait cannot turn into a shortcut",()=>{
  assert.equal(probe([on(72)],spec(14),history.slice(1)).triggers,0)
  const irregular=[0,5,22,28,44,60].map(off);assert.equal(probe([on(72)],spec(),irregular).triggers,0)
  const e=frame(72,"present","normal");assert.equal(probe([e,on(73),on(74)]).triggers,0)
  assert.deepEqual(probe([e,on(75),on(76)]).ordinals,[9])
  assert.equal(probe([e,on(145),on(152)]).reviewTimeouts,1)
  assert.equal(probe([on(72),off(75),on(80)]).single,1)
  assert.equal(probe([on(72)],spec(),[on(0),on(22)]).triggers,0)
})

test("a partial sequence is bounded by the first uncertain frame and by the configured count",()=>{
  const tail=[partial(66),partial(72),partial(78),partial(85),on(94),on(98),on(106)]
  const r=probe(tail);assert.deepEqual(r.ordinals,[12]);assert.equal(r.multiRecovered,1);assert.equal(r.recovered,1);assert.equal(r.single,0)
  for(let n=0;n<4;n++){const q=probe(tail,spec(14,n));assert.equal(q.triggers,0);assert.equal(q.limitHits,1)}
  assert.equal(probe([partial(66),partial(100),on(134),on(138)]).triggers,1)
  assert.equal(probe([partial(66),partial(100),on(134),on(139)]).triggers,0)
  assert.equal(probe([partial(133),on(140),on(150)]).triggers,0)
})

test("explicit mismatches and lost continuity cannot be reinterpreted as recoverable evidence",()=>{
  const hard=[{...on(80),gap:true},{...partial(80),grade:"other"},{...on(80),ageMs:120},
    frame(80,"ambiguous","other",{rejectedBy:"color"}),frame(80,"absent","other",{quality:"changed"}),frame(80,"boundary","other")]
  for(const item of hard){
    const q=probe([partial(72),item,on(92),on(102),off(110),on(120),on(130)])
    assert.deepEqual(q.ordinals,[13]);assert.equal(q.multiRecovered,0)
  }
  assert.equal(probe([partial(72),on(78),partial(80),on(88),on(94)]).triggers,0)
})

test("unavailable detail, mismatched evidence and disallowed review combinations fail closed",()=>{
  const rule=spec(),p=rule.pattern
  for(const patch of [{evidence:"edge"},{refs:[]},{refs:[refs[0]]},{review:{withinMs:52}},
    {adaptive:{budgetMs:21,withinMs:20}},{adaptive:{budgetMs:14,withinMs:72,maxUncertain:5}}])
    assert.equal(ruleSpec.safeParse({...rule,pattern:{...p,...patch}}).success,false)
  assert.equal(ruleSpec.safeParse({...rule,when:"clear"}).success,false);assert.equal(ruleSpec.safeParse({...rule,confirmFrames:2}).success,false)
  assert.match(describeRule(ruleSpec.parse(rule)),/软预算 14/)
  for(const bad of [{...on(70),grade:undefined},{...on(70),grade:"partial"},{...partial(70),rejectedBy:"color"}])assert.throws(()=>probe([bad]))
  assert.throws(()=>replayRule({target:"红方块"},[on(4)]))
})

test("the new rule family cannot enter old storage, even when a later revision is manual",()=>{
  const stores=Array.from({length:5},()=>{const m=new Map();m.put=(k,v)=>m.set(k,v);return m})
  const book=splitRules(...stores),manual={target:"红方块"}
  book.put("old",{versions:[{rule:manual}]});assert.throws(()=>book.validate("old",{versions:[{rule:spec()}]}))
  book.put("new",{versions:[{rule:spec()}]});book.put("new",{versions:[{rule:spec()},{rule:manual}]})
  assert.deepEqual(stores.map(m=>m.size),[1,0,0,0,1]);assert.equal([...book.entries()].length,2)
})

test("the live bridge refuses packets with missing or contradictory match grades",()=>{
  for(const grade of [undefined,"partial","other"]){
    const t={gate:new LocalReaction(spec()),rule:{rule:spec()},origin:now()-15,flash:"direct"};let result
    const ms=t.origin+1;flashEvent({finish(_,s){result=s}},t,{kind:"follow-flash",source:"f",id:1,ordinal:1,stamp:ms,acquired:ms,ready:ms,sent:ms,
      state:"present",quality:"ok",edge:false,refMask:0,screened:false,skip:0,signals:1,grade})
    assert.equal(result,"protocol");assert.equal(t.gate.report().triggers,0)
  }
})

test("decision diagnostics include both clocks; hitting the budget cannot become a fast trigger",()=>{
  const r=probe([{...on(72),ageMs:14,nativeMs:3},on(74),on(76)])
  assert.deepEqual(r.lastDecision,{reason:"spent",spacingMs:12,nativeMs:3,ageMs:14});assert.equal(r.single,0);assert.equal(r.reviewed,1)
  assert.equal(probe([partial(133)]).oldBaselines,1);assert.equal(probe([partial(133)]).reviewTimeouts,0)
  const gate=new LocalReaction(spec());for(const e of [off(0),partial(10),off(12)])gate.step(e.state,e.ms,e.ageMs,undefined,"ok",false,e.ms,undefined,e.grade,3)
  assert.match(gate.status("absent"),/已见消失/);assert.equal(gate.report().interrupted,1)
})
