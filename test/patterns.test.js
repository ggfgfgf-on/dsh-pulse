import test from "node:test"
import assert from "node:assert/strict"
import {RuleBook,splitRules} from "../authoring/rules.js"
import {Patterns} from "../authoring/patterns.js"
import {ruleSpec,replayRule} from "../authoring/reaction.js"
import {LiveFollow} from "../authoring/live-follow.js"
import {now} from "../authoring/sense/native.js"

const box=[150,125,250,303],sample="crest@1234567890abcdef",ref="gate@0123456789abcdef"
const target="示范图案",rule={target,pattern:{sample,radius:6,refs:[ref]}}
const map=()=>{const store=new Map();store.put=async(k,v)=>store.set(k,v);return store}
function setup(){
  const legacy=map(),extended=map(),patternRules=map(),items=map(),library=new Patterns(items)
  const book=new RuleBook(splitRules(legacy,extended,patternRules),library)
  const call=q=>book.call("A",q),user=(text,rectangle=box,check=()=>{})=>book.patternCommand("A",text,async()=>({
    patch:{box:rectangle,aspect:17778,bits:"fa50".repeat(16)},current:()=>{}
  }),check)
  return {call,book,user,legacy,extended,patternRules,items}
}

test("sample definitions reject ambiguous modes, duplicates, invalid geometry options and arbitrary data",()=>{
  for(const p of [{sample:"unknown"},{sample,radius:9},{sample,radius:-1},{sample,refs:[sample]},{sample,refs:[ref,ref]},
    {sample,bits:"f".repeat(64)},{sample,box},{sample,bypass:true}])assert.ok(!ruleSpec.safeParse({target,pattern:p}).success)
  for(const x of [{pair:{mode:"both",target:"绿色圆形"}},{target:"红色方块"},{area:box},{anchor:box},{changePct:4}])assert.ok(!ruleSpec.safeParse({...rule,...x}).success)
  assert.equal(ruleSpec.parse({target,pattern:{sample}}).pattern.radius,4)
})

test("a preview selection cannot cross a workspace or a same-process cut",async()=>{
  let root="first",count=0
  const life=new AbortController(),bus={binding:{pid:2,birth:"100"},epoch:9},agent={id:"x"}
  const live=new LiveFollow({get:()=>({scopeOf:async()=>({sessionId:"x",workspaceRoot:root})})},
    {life,bus,agent,app:{send:()=>count++},cadence:"fixed80",precise:true})
  const select=()=>live.event({kind:"follow-selection",pickId:3,id:bus.epoch,region:box})
  select();const pending=live.selection;root="other";await assert.rejects(live.learnSelection(root,life.signal,pending),/工作区/)
  select();const before=live.selection;live.event({kind:"cut",id:++bus.epoch});await assert.rejects(live.learnSelection(root,life.signal,before))
  live.session.cadence="periodic";select();await assert.rejects(live.learnSelection(root,life.signal,live.selection))
  assert.equal(count,0);await live.close()
})

test("missing reference, uncertain silhouette and a skipped frame cannot re-arm a held signal",()=>{
  const f=(ms,state,quality="ok")=>({ms,state,quality})
  const log=[f(0,"absent"),f(10,"absent","changed"),f(20,"present"),f(30,"absent"),f(40,"ambiguous"),f(50,"present"),
    f(60,"absent"),{...f(70,"present"),gap:true},f(80,"absent"),f(90,"present")]
  const r=replayRule(rule,log);assert.deepEqual(r.ordinals,[10]);assert.equal(r.rejectedFrames,1);assert.equal(r.gapResets,1)
  assert.throws(()=>replayRule(rule,[{ms:0,state:"absent"}]))
  const clear=replayRule({...rule,when:"clear"},[f(0,"present"),f(10,"absent","changed"),f(20,"absent"),f(30,"present"),f(40,"absent")])
  assert.deepEqual(clear.ordinals,[5])
})

test("saved masks stay private, workspace-scoped and cannot replace older strict rows",async()=>{
  const {book,call,user,items,legacy,extended,patternRules}=setup()
  const one=await user("learn badge"),two=await user("learn guard",[555,105,665,310])
  const value={target,pattern:{sample:one,refs:[two]}}
  await assert.rejects(user("learn badge"));await assert.rejects(book.call("B",{action:"draft",id:"x",base:"new",rule:value}))
  const row=await call({action:"draft",id:"only",base:"new",rule:{target:"蓝色圆形"}})
  await assert.rejects(call({action:"draft",id:"only",base:row.tag,rule:value}))
  await call({action:"draft",id:"example",base:"new",rule:value});assert.deepEqual([legacy.size,extended.size,patternRules.size,items.size],[1,0,1,2])
  for(const response of [await call({action:"list"}),await call({action:"read",id:"example"})])assert.doesNotMatch(JSON.stringify(response),/fa50fa50|"bits"|"box"|"patches"/)
  const overlap=await user("learn same",[120,125,222,320])
  await assert.rejects(call({action:"draft",id:"alias",base:"new",rule:{target,pattern:{sample:one,refs:[overlap]}}}),/重叠/)
  for(const action of ["learn","forget","export","start"])await assert.rejects(call({action}))
  await book.close()
})

test("revocation during persistence leaves no selection behind",async()=>{
  const {user,items,book}=setup();let n=0
  await assert.rejects(user("learn hidden",box,()=>{if(++n===3)throw Error("lost")}),/lost/)
  assert.equal(n,3);assert.equal(items.size,0);await book.close()
})

test("preview selection binds user command to the original pick and denies changed or expired areas",async()=>{
  const life=new AbortController(),bus={binding:{pid:2,birth:"100"},epoch:9},agent={id:"x"};let count=0
  const live=new LiveFollow({get:()=>({scopeOf:async()=>({sessionId:"x",workspaceRoot:"A"})})},
    {life,bus,agent,app:{send:m=>{count++;live.event({kind:"follow-learned",id:m.id,source:m.source,patch:{box:[0,0,200,200],aspect:17778,bits:"59".repeat(32)}})}},cadence:"fixed80",precise:true})
  const pick=n=>live.event({kind:"follow-selection",id:9,pickId:n,region:box})
  const read=s=>live.learnSelection("A",life.signal,s)
  pick(1);const old=live.selection;pick(2);await assert.rejects(read(old));live.selection.expires=now()-1;await assert.rejects(read(live.selection));assert.equal(count,0)
  pick(3);await assert.rejects(read(live.selection));await assert.rejects(read(live.selection));assert.equal(count,1);await live.close()
})
