import {strict as assert} from "node:assert"
import test from "node:test"
import {LocalReaction,replayRule,ruleSpec} from "../authoring/reaction.js"
import {flashEvent} from "../authoring/flash.js"
import {now} from "../authoring/sense/native.js"
import {splitRules,RuleBook} from "../authoring/rules.js"
import {Patterns} from "../authoring/patterns.js"
const key=n=>n+"@1234567890abcdef",refs=[key("left"),key("right")],stages={samples:[key("a"),key("b")],alternatives:[key("end")],withinMs:170,hideMs:48}
const rule={target:"示范图案",source:"rapid",pattern:{sample:key("ready"),evidence:"both",refs,stages}}
const f=(ms,stage,patch={})=>({ms,stage,quality:"ok",state:!stage?"absent":stage<=2?"ambiguous":"present",...patch})
const run=(rows,r=rule)=>replayRule(r,rows)
const pre=[f(0,0),f(12,1),f(44,1),f(85,2)]
const t=(...stages)=>stages.map((n,i)=>f(i*12,n))

test("finals never follow bare, skipped, reversed or mixed appearances",()=>{
  for(const seq of [[1,2,3,3],[0,3,3],[0,2,3,3],[0,1,3,3],[0,2,1,2,3,3],[0,1,2,1,2,3,3],[0,1,2,3,4,4],[0,1,2,3,0,3,3]])assert.equal(run(t(...seq)).triggers,0)
  const r=run(t(0,1,2,3,3,3,4,4,0,1,2,4,4));assert.deepEqual(r.ordinals,[5,13]);assert.equal(r.stages.primary,1);assert.equal(r.stages.alternative,1)
})

test("first preface fixes the deadline; the second matching terminal needs four source milliseconds",()=>{
  assert.deepEqual(run([...pre,f(178,3),f(181,3),f(182,3)]).ordinals,[7])
  const r=run([...pre,f(179,3),f(183,3),f(187,3)]);assert.equal(r.triggers,0);assert.equal(r.stages.expired,1)
  const gate=new LocalReaction(rule);for(const e of [...pre,f(178,3),f(183,3)])gate.step(e.state,e.ms/10,1,undefined,e.quality,false,e.ms,undefined,undefined,undefined,e.stage)
  assert.equal(gate.report().triggers,0)
})

test("one brief clear blank must return to its last measured preface",()=>{
  const prefix=[f(0,0),f(8,1),f(21,0),f(31,0)],tail=[f(67,2),f(88,4),f(102,4)]
  const r=run([...prefix,f(56,1),...tail]);assert.equal(r.stages.resumed,1);assert.equal(r.stages.hiddenHits,1)
  assert.equal(run([...prefix,f(57,1),...tail]).triggers,0);assert.equal(run([...prefix,f(40,2),...tail]).triggers,0)
  assert.equal(run(t(0,1,0,1,2,0,2,3,3)).triggers,0)
  const disabled={...rule,pattern:{...rule.pattern,stages:{...stages,hideMs:0}}}
  const fresh=run(t(0,1,0,1,2,3,3),disabled);assert.equal(fresh.triggers,1);assert.equal(fresh.stages.hiddenHits,0)
  assert.equal(run(t(0,1,2,0,2,3,3),disabled).triggers,0);assert.equal(run(t(0,1,2,0,2,3,3)).stages.hiddenHits,1)
})

test("lost samples, mismatches and reference failures cannot be bridged",()=>{
  for(const e of [f(88,2,{gap:true}),f(88,0,{state:"ambiguous"}),f(88,0,{quality:"changed"}),f(88,0,{state:"ambiguous",rejectedBy:"color"}),f(88,2,{ageMs:120})]){
    const r=run([...pre,e,f(94,2),f(106,3),f(111,3),f(125,0),f(142,1),f(165,2),f(181,3),f(190,3)]);assert.deepEqual(r.ordinals,[13])
  }
})

test("strict stage definitions prevent reuse, overlap and implied opt-in",()=>{
  for(const value of [{samples:[]},{samples:refs},{samples:[key("ready")]},{samples:[key("a"),key("a")]},{hideMs:49},{withinMs:48},{withinMs:241}])assert.equal(ruleSpec.safeParse({...rule,pattern:{...rule.pattern,stages:{...stages,...value}}}).success,false)
  for(const patch of [{refs:refs.slice(0,1)},{evidence:"edge"},{review:{withinMs:12}},{adaptive:{budgetMs:16,withinMs:72}}])assert.equal(ruleSpec.safeParse({...rule,pattern:{...rule.pattern,...patch}}).success,false)
  for(const patch of [{when:"clear"},{source:"direct"},{confirmFrames:2},{contextProfile:"speed"}])assert.equal(ruleSpec.safeParse({...rule,...patch}).success,false)
  for(const bad of [f(5,2,{state:"present"}),f(5,4,{state:"ambiguous"}),f(5,5),f(5,1,{rejectedBy:"edge"}),f(5,1,{grade:"partial"}),f(5,2,{stage:undefined})])assert.throws(()=>run([bad]))
  assert.throws(()=>run([f(6,0)],{target:"红方块"}))
})

test("malformed production stage packets close observation before counters advance",()=>{
  for(const stage of [undefined,1,5]){
    let why;const tick=now()-4,t={gate:new LocalReaction(rule),rule:{rule},origin:tick-2,flash:"rapid"}
    flashEvent({finish(_,reason){why=reason}},t,{kind:"follow-flash",id:2,source:"q",ordinal:1,acquired:tick,stamp:tick,ready:tick,sent:tick,stage,state:"present",quality:"ok",refMask:0,edge:false,skip:0,signals:1,screened:false})
    assert.equal(why,"protocol");assert.equal(t.gate.report().triggers,0)
  }
})

test("stored history never enters a 36-era domain",()=>{
  const stores=Array.from({length:7},()=>{const m=new Map();m.put=(k,v)=>m.set(k,v);return m}),book=splitRules(...stores)
  book.put("x",{versions:[{rule:{target:"红方块"}}]});assert.throws(()=>book.validate("x",{versions:[{rule}]}))
  book.put("y",{versions:[{rule},{rule:{target:"红方块"}}]});assert.deepEqual(stores.map(m=>m.size),[1,0,0,0,0,0,1]);assert.equal([...book.entries()].length,2)
})

test("one wrong opening read cannot authorize a strict first stage",()=>{
  const r={...rule,pattern:{...rule.pattern,stages:{...stages,firstFrames:2}}}
  assert.equal(run(t(0,1,2,3,3),r).triggers,0);assert.equal(run(t(0,1,0,1,2,3,3),r).triggers,0)
  assert.equal(run([f(0,0),f(10,1),f(13,1),f(18,2),f(26,3),f(42,3)],r).triggers,0)
  assert.equal(run([f(0,0),f(10,1),f(14,1),f(18,2),f(26,3),f(42,3)],r).triggers,1)
  assert.equal(run(t(0,1,1,2,0,2,4,4),r).stages.hiddenHits,1)
  assert.equal(run(t(0,1,1,2,3,3,0,1,2,3,3),r).triggers,1)
  assert.ok(!ruleSpec.safeParse({...r,pattern:{...r.pattern,stages:{...stages,firstFrames:3}}}).success)
})
