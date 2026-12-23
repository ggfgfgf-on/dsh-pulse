import test from "node:test"
import assert from "node:assert/strict"
import {LocalReaction,replayRule,ruleSpec} from "../authoring/reaction.js"
import {RuleBook} from "../authoring/rules.js"
import {parseFlash} from "../authoring/flash.js"

const red={target:"红色方块"},frames=(...states)=>states.map((state,i)=>({state,ms:i*12}))
const yes={frames:frames("absent","present","present"),expected:[2]},no={frames:frames("present","present"),expected:[]}
function memory(){const rows=new Map();rows.put=async(k,v)=>rows.set(k,v);return rows}
function use(book,root="A"){return request=>book.call(root,request)}
const draft={id:"alert",action:"draft",base:"new",rule:red}
async function install(call,base="new",rule=red){
  const row=await call({...draft,rule,base});const test=await call({action:"test",id:row.id,base:row.tag,rev:row.head,tests:[yes,no]})
  assert.ok(test.passed);return call({action:"activate",id:row.id,base:test.tag,rev:row.head})
}

test("fresh opposite state and explicit re-arm are required even after ambiguous or clipped evidence",()=>{
  for(const state of ["ambiguous","boundary"]){
    const input=frames("present","absent",state,"present","absent","present","present","absent","present")
    assert.deepEqual(replayRule(red,input).ordinals,[6,9])
  }
  const clear=replayRule({...red,when:"clear"},frames("absent","absent","present","absent","absent"))
  assert.deepEqual(clear.ordinals,[4])
})

test("change and clear status follow the gate, not the raw appearance counter",()=>{
  const g=new LocalReaction({target:"画面变化",area:[0,0,1000,400],changePct:3,when:"clear",confirmFrames:2})
  g.step("absent",0,0);assert.match(g.status("absent"),/先等变化达到/)
  g.step("present",3,0);assert.match(g.status("present"),/等待变化回落/)
  g.step("absent",8,0);assert.match(g.status("absent"),/确认中 1\/2/)
  g.step("absent",14,0);assert.match(g.status("absent"),/已触发/);assert.equal(g.report().triggers,1)
  g.step("present",19,120);assert.match(g.status("present"),/过期/)
})

test("a pending change cannot leave a concurrently requested version active after disable",async()=>{
  const store=memory(),book=new RuleBook(store),call=use(book),a=await install(call)
  const waiting=Promise.withResolvers(),release=Promise.withResolvers()
  store.put=async(k,v)=>{waiting.resolve();await release.promise;store.set(k,v)}
  const old=await book.pin("A",a.command.slice(7))
  const write=call({action:"disable",id:a.id,base:a.tag});await waiting.promise;assert.ok(old.signal.aborted)
  const other=book.pin("A",a.command.slice(7));release.resolve();await write;await assert.rejects(other,/停用/);await book.close()
})

test("cooling and old frames consume an onset and never defer a notification",()=>{
  const input=frames("absent","present","absent","present","present","present","absent","present","present","absent","present")
  input[7].ageMs=25;const r=replayRule({...red,maxAgeMs:25,cooldownMs:40},input)
  assert.deepEqual(r.ordinals,[2,11]);assert.equal(r.cooldownSkips,1);assert.equal(r.oldFrames,1)
  const gate=new LocalReaction({...red,confirmFrames:2});assert.equal(gate.step("absent",0,0),false)
  assert.equal(gate.step("present",12,0),false);assert.equal(gate.step("ambiguous",24,0),false)
  assert.equal(gate.step("present",31,0),false);assert.equal(gate.step("present",50,0),false)
})

test("no free-form actions or oversized inputs and no change detection outside an explicit area",async()=>{
  for(const bad of [{...red,action:"click"},{...red,source:"desktop"},{target:"画面变化",changePct:4},{...red,changePct:1},
    {target:"画面变化",area:[0,0,100,100]},{...red,area:[1,0,0,30]},{...red,confirmFrames:0},{...red,maxAgeMs:200},{...red,cooldownMs:-1}])
    assert.ok(!ruleSpec.safeParse(bad).success)
  const choose=ruleSpec.parse({target:"画面变化",area:[0,0,500,500],changePct:4});assert.equal(choose.source,"direct")
  assert.equal(parseFlash("flash 蓝色方块 source=rapid area=10,30,600,700").flash,"rapid")
  assert.throws(()=>replayRule(red,[{ms:1,state:"absent"},{ms:1,state:"present"}]))
  const call=use(new RuleBook(memory()));for(const q of [{action:"start"},{action:"pin"},{action:"draft",...draft,code:"x"},{action:"list",window:1}])await assert.rejects(call(q))
})

test("failed tests never activate and competing writes with the same base do not overwrite",async()=>{
  const book=new RuleBook(memory()),call=use(book);const row=await call(draft)
  await assert.rejects(call({action:"test",id:row.id,base:row.tag,rev:1,tests:[yes,yes]}))
  const t=await call({action:"test",id:row.id,base:row.tag,rev:1,tests:[{...yes,expected:[1]},no]})
  assert.equal(t.passed,false);await assert.rejects(call({action:"activate",id:row.id,base:t.tag,rev:1}))
  const r=await Promise.allSettled([call({...draft,base:t.tag}),call({...draft,base:t.tag})]);assert.equal(r.filter(x=>x.status==="fulfilled").length,1)
  assert.equal((await call({action:"read",id:row.id})).head,2);await book.close()
})

test("edits, disable and rollback revoke only matching workspace pins; recreation cannot revive old commands",async()=>{
  const store=memory(),book=new RuleBook(store),call=use(book),other=use(book,"B")
  const a=await install(call);assert.equal((await other({action:"list"})).items.length,0)
  const b=await install(other);const ap=await book.pin("A",a.command.slice(7)),bp=await book.pin("B",b.command.slice(7))
  const newer=await install(call,a.tag,{target:"蓝色圆形"});assert.equal(ap.signal.aborted,true);assert.equal(bp.signal.aborted,false)
  await assert.rejects(book.pin("A",a.command.slice(7)));await assert.rejects(book.pin("B",newer.command.slice(7)))
  const p=await book.pin("A",newer.command.slice(7)+" seconds=4");assert.equal(p.seconds,4)
  const back=await call({action:"rollback",id:a.id,base:newer.tag,rev:1});assert.equal(back.command,a.command);assert.equal(p.signal.aborted,true)
  const disabled=await call({action:"disable",id:a.id,base:back.tag});await assert.rejects(book.pin("A",a.command.slice(7)))
  await call({action:"remove",id:a.id,base:disabled.tag});const again=await install(call);assert.notEqual(again.command,a.command)
  await assert.rejects(book.pin("A",a.command.slice(7)));await book.close();assert.equal(bp.signal.aborted,true)
  const restored=new RuleBook(store);const next=await restored.pin("A",again.command.slice(7));assert.equal(next.rule.target,red.target);next.release();await restored.close()
})
