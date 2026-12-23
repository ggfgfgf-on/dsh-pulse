import {strict as assert} from "node:assert"
import test from "node:test"
import {ContextPolicy,contextAdvice} from "../authoring/context-policy.js"
import {LocalReaction,replayRule,ruleSpec} from "../authoring/reaction.js"
import {splitRules} from "../authoring/rules.js"
import {contextText} from "../authoring/flash.js"
import {LiveFollow} from "../authoring/live-follow.js"

const rule=(profile="speed")=>({source:"rapid",target:"示范图案",contextProfile:profile,pattern:{sample:"a@1111111111111111",
  refs:["b@2222222222222222","c@3333333333333333"],radius:6,evidence:"both",adaptive:{budgetMs:profile==="speed"?16:22,withinMs:72,maxUncertain:4}}})
const sample=(ms,state="absent",nativeMs=1)=>({ms,ageMs:6,nativeMs,state,quality:"ok",grade:state==="present"?"strong":"other"})
const at=(n,step=12)=>Array.from({length:n},(_,i)=>sample(i*step))
const policy=()=>new ContextPolicy("speed",16,{light:{budgetMs:12,reason:"selected"}})
function feed(g,frames){for(const f of frames)g.observe(f.state,f.ms,f.nativeMs,f.quality!=="ok",!!f.gap,f.ageMs);return g.report()}

test("all timing policies start from their own exact rapid baseline",()=>{
  const s=rule();for(const r of [{...s,source:"direct"},{...s,contextProfile:"quiet"},{...s,cooldownMs:1},{...s,maxAgeMs:119},
    {...s,pattern:{...s.pattern,adaptive:{...s.pattern.adaptive,maxUncertain:0}}},{target:"红方块",contextProfile:"speed"}])assert.ok(!ruleSpec.safeParse(r).success)
  assert.ok(ruleSpec.safeParse(rule("quiet")).success);assert.ok(ruleSpec.safeParse(s).success)
})

test("startup intervals are excluded, but missing evidence anywhere in the opening is not",()=>{
  const f=at(13).map((v,i)=>({...v,ms:i===0?0:i===1?145:285+12*i})),g=policy()
  assert.equal(feed(g,f.slice(0,12)).selected,null);assert.equal(feed(g,f.slice(-1)).selected,12)
  for(const bad of [{gap:true},{quality:"changed"},{state:"present"},{nativeMs:undefined},{ageMs:120}]){
    const hidden=f.map((v,i)=>i===1?{...v,...bad}:v);assert.equal(feed(policy(),hidden).budgetMs,16)
  }
  const irregular=at(13);irregular[5].ms=49;assert.equal(feed(policy(),irregular).reason,"range")
})

test("two shifted clock blocks revoke once, isolated drift cannot flip the budget",()=>{
  const g=policy();feed(g,at(13));let ms=144
  const block=(gap,cost=1)=>feed(g,Array.from({length:13},()=>sample(ms+=gap,"absent",cost)))
  assert.equal(block(20).budgetMs,12);block(12);assert.equal(block(20).budgetMs,12)
  const q=block(20);assert.equal(q.revertedAt,65);assert.equal(q.budgetMs,16);assert.equal(q.reason,"drift")
  assert.deepEqual(q,block(12));const busy=policy();feed(busy,at(13))
  assert.equal(feed(busy,at(26).map(v=>sample(v.ms+156,"absent",4))).reason,"drift")
})

test("out-of-support and unavailable models cannot change budgets",()=>{
  for(const spacing of [9,19,24])assert.equal(feed(policy(),at(13,spacing)).reason,"range")
  const q=feed(new ContextPolicy("speed",16,null),at(13));assert.equal(q.reason,"unavailable");assert.equal(q.budgetMs,16)
  const next=contextAdvice("speed");next.cells.light.budgetMs=0;assert.notEqual(contextAdvice("speed").cells.light.budgetMs,0)
})

test("skip, old frames and lost native time retract a change without reapplying",()=>{
  for(const e of [{gap:true},{ageMs:120},{nativeMs:undefined},{ms:120}]){
    const g=policy();feed(g,at(13));const q=feed(g,[{...sample(156),...e}]);assert.equal(q.revertedAt,14)
    assert.equal(q.budgetMs,16);assert.deepEqual(q,feed(g,at(30).map(v=>sample(v.ms+200))))
  }
})

test("a chosen budget affects only the new rule instance, and recovery still takes two frames",()=>{
  const cfg=rule(),g=new LocalReaction(cfg);g.context=policy()
  const run=e=>g.step(e.state,e.ms,e.ageMs,undefined,e.quality,false,e.ms,undefined,e.grade,e.nativeMs)
  for(const v of at(13))assert.equal(run(v),false)
  assert.equal(run(sample(156,"present")),true);assert.equal(g.report().budgetMs,12);assert.equal(cfg.pattern.adaptive.budgetMs,16)
  run(sample(168));run({...sample(180,"ambiguous"),grade:"partial"});assert.equal(run(sample(192,"present")),false)
  assert.equal(run(sample(204,"present")),true);assert.equal(g.report().recovered,1);assert.equal(new LocalReaction(cfg).report().budgetMs,16)
})

test("legacy and contextual records cannot cross storage domains",()=>{
  const stores=Array.from({length:6},()=>{const m=new Map();m.put=(k,v)=>m.set(k,v);return m}),book=splitRules(...stores)
  const current=rule(),{contextProfile,...old}=current;book.put("a",{versions:[{rule:old}]})
  assert.throws(()=>book.validate("a",{versions:[{rule:current}]}));book.put("b",{versions:[{rule:current},{rule:old}]})
  assert.deepEqual(stores.map(t=>t.size),[0,0,0,0,1,1]);assert.equal([...book.entries()].length,2)
  const legacy=replayRule(old,at(13));assert.ok(!Object.hasOwn(legacy,"context"))
})

test("messages distinguish warmup, retention, an actual change and a retraction",()=>{
  const g=policy();assert.match(contextText(g,false),/等候/);assert.match(contextText(g,true),/未评估/)
  feed(g,at(13));assert.match(contextText(g,false),/从 16 调至 12/)
  feed(g,[{...sample(156),gap:true}]);assert.match(contextText(g,true),/第 14 帧.*撤回至 16/)
  const held=new ContextPolicy("speed",16,{light:{budgetMs:16,reason:"margin"}});feed(held,at(13))
  feed(held,at(26,24).map(f=>sample(170+f.ms)));assert.match(contextText(held,true),/保留原预算.*漂移.*未换档/)
})

test("unsupported rapid mode and expired live frames end contextual observation with accurate guidance",()=>{
  for(const [reason,message]of [["interval",/不支持.*rapid.*另建/],["stale",/帧已过期.*观察已停止/],["protocol",/格式无效.*观察已停止/]]){
    const live=new LiveFollow({},{}),controller=new AbortController();let error,released=0
    const watch={rule:{rule:rule(),release:()=>released++,signal:controller.signal},onChange:()=>{},started:{reject:e=>error=e},sent:false}
    live.finish(watch,reason);clearTimeout(watch.timer);assert.ok(watch.done);assert.equal(released,1);assert.match(error.message,message)
  }
})
