import {strict as assert} from "node:assert"
import test from "node:test"
import {compileEvent,TemporalEvents,probeEvent} from "../authoring/time-events.js"
import {sceneRequest,SceneMemory} from "../authoring/visual-scene.js"
import {RuleBook,splitRules} from "../authoring/rules.js"
const names=["星","叶"],condition="星与叶持续靠近后，星进入区域(460,250,630,750)并停留300毫秒"
const spec=compileEvent(condition,names),pairs=x=>[x==null||typeof x==="string"?x:[x,500],[810,500]]
const frames=(xs,step=80)=>xs.map((v,i)=>({ms:i*step,points:pairs(v)}))
const run=(xs,text=condition)=>probeEvent({action:"eventProbe",names,condition:text,frames:frames(xs)})
const lead=[140,180,260,330,405],stop=[490,495,501,510,511,512,513,510]
const target=(slot,x,state="candidate",segment=1)=>({slot,state,view:x==null?null:1,segment,region:x==null?null:[x-40,430,x+40,570]})

test("Chinese preview compiles names without claiming a grant or accepting an action",async()=>{
  const maps=new Map(),book=new RuleBook(splitRules(maps,new Map()))
  const r=await book.call("A",{action:"eventProbe",names,condition,frames:frames([...lead,...stop])})
  assert.deepEqual(r.ordinals,[10]);assert.equal(r.actionable,false);assert.equal(maps.size,0)
  assert.deepEqual(compileEvent("先星与叶持续靠近，然后星进入区域（460，250，630，750）并保持至少300毫秒，提醒我",names),spec)
  for(const text of ["星开始时点击","星和星靠近","星和雨靠近",condition+"并点击",condition.replace("630","446"),condition.replace("300","0"),"星和叶靠近后，星和叶远离"])assert.throws(()=>compileEvent(text,names))
  await assert.rejects(book.call("A",{action:"eventProbe",names,condition,source:"live"}));await book.close()
})

test("outside, approaching, entering, hold is ordered; initial inside and brief excursions do not count",()=>{
  assert.deepEqual(run(stop).ordinals,[]);assert.deepEqual(run([...lead,495,520,530,390,380,370,350]).ordinals,[])
  assert.deepEqual(run([...lead,...stop,...stop]).ordinals,[10]);assert.deepEqual(run([...lead,...stop,420,310,290,310,...lead,...stop]).ordinals,[10,27])
  assert.deepEqual(run([430,430,430,430,...stop]).ordinals,[])
  assert.deepEqual(run([...lead,460,459,463,457,458,466,461,461]).ordinals,[])
})

test("only corroborated intervals accrue; no time leakage during occlusion, conflict or lost frames",()=>{
  const r=run([...lead,490,490,"partial","partial",490,490,490,490,490])
  assert.deepEqual(r.ordinals,[13]);assert.equal(r.history.events.find(e=>e.type==="alert").observedMs,320)
  for(const lost of [[null],["conflict"],["partial","partial","partial","partial","partial","partial"]])assert.deepEqual(run([...lead,490,490,...lost,...stop]).ordinals,[])
  const q=frames([...lead,...stop]);q[7].gap=true;assert.deepEqual(probeEvent({action:"eventProbe",names,condition,frames:q}).ordinals,[])
  assert.throws(()=>probeEvent({action:"eventProbe",names,condition,frames:[q[2],q[0]]}))
})

test("enter and leave are debounced; strict greater-than is not at-least",()=>{
  const text="星离开区域(460,250,630,750)并保持320毫秒",xs=[500,510,400,390,380,370,360,350,340]
  assert.deepEqual(run(xs,text).ordinals,[7]);assert.deepEqual(run(xs,text.replace("320","超过320")).ordinals,[8])
  assert.deepEqual(run([490,490,449,490,449,490,449,490],text).ordinals,[])
  assert.deepEqual(run([500,500,430,420,410,400,390,380,370],"星与叶持续远离").ordinals,[3])
})

test("a trend computed after entry cannot match it, nor can a stale pair be reported",()=>{
  const q=run([310,310,460,475,495,520,555,560,565,569,580]);assert.deepEqual(q.ordinals,[])
  const watch=new TemporalEvents(spec);for(let i=0;i<5;i++)watch.step([target(1,100+25*i),target(2,740)],i*80)
  assert.equal(watch.report(true).current.pairs[0].trend,"approach");assert.equal(watch.report(false).current,null)
  const r=watch.report(true);r.history.events[0].type="bad";assert.notEqual(watch.report(true).history.events[0].type,"bad")
  watch.close();assert.equal(watch.report(true).current,null);assert.throws(()=>watch.step([],500))
})

test("timeline holds only the last 64 transitions without old positions",()=>{
  const w=new TemporalEvents(spec);for(let t=0;t<144;t++)w.step([target(1,300),target(2,550)],t*80,true)
  const history=w.report(false).history;assert.equal(history.events.length,64);assert.equal(history.omitted,80);assert.equal(history.events.at(-1).seq,144)
  assert.doesNotMatch(JSON.stringify(history),/region|jpeg|shade|box/);assert.equal(history.alerts,0)
})

test("scene pin, current evidence and historical results have different lifetimes",()=>{
  const k="@1234567890abcdef",text=`follow scene 星=star${k} 叶=leaf${k} seconds=5 when=${condition}`
  const request=sceneRequest(text);assert.deepEqual(request.condition,spec);assert.throws(()=>sceneRequest(text.replace("300毫秒","5000毫秒")))
  const t=new SceneMemory(request.objects,spec);let result
  for(const [i,x]of [...lead,...stop].entries())result=t.observe([target(1,x),target(2,810)],false,80*i)
  assert.equal(t.describe(result).time.history.alerts,1);assert.equal(t.describe(null).time.current,null);t.clear();assert.equal(t.describe(result).time.current,null)
})

test("known names are never rebound when a name starts with 先",()=>{
  assert.throws(()=>compileEvent("先手与叶持续靠近后，先手进入区域(460,250,630,750)并保持300毫秒",["先手","手","叶"]),/多种解释/)
  assert.deepEqual(compileEvent("先手与叶持续靠近",["先手","叶"]).pair,[1,2]);assert.deepEqual(compileEvent("后卫与叶靠近",["后卫","叶"]).pair,[1,2])
})

test("source intervals beyond 120 ms supply no unobserved dwell time",()=>{
  const samples=frames([...lead,...stop]);for(const row of samples.slice(8))row.ms+=80
  const r=probeEvent({action:"eventProbe",names,condition,frames:samples});assert.deepEqual(r.ordinals,[13]);assert.ok(r.history.events.some(e=>e.type==="interval"))
})

test("a trajectory gap never re-arms a held trend or masks a second object conflict",()=>{
  const seq=frames([140,180,220,260,300,340]);seq[3].gap=true;assert.deepEqual(probeEvent({action:"eventProbe",names,condition:"星与叶持续靠近",frames:seq}).ordinals,[3])
  const sample=frames([...lead,...stop,...stop]);sample[7].points[1]="partial"
  const v=probeEvent({action:"eventProbe",names,condition,frames:sample});assert.deepEqual(v.ordinals,[12]);assert.equal(v.history.events.find(e=>e.type==="pause").slot,2)
  sample[8].points[1]=[400,550];assert.equal(probeEvent({action:"eventProbe",names,condition,frames:sample}).ordinals.length,0)
  sample[7].points[1]="conflict";assert.equal(probeEvent({action:"eventProbe",names,condition,frames:sample}).ordinals.length,0)
})

test("a single entry sample before partial occlusion still needs two fresh observations after it",()=>{
  const partial=[...lead,480,"partial","partial",...stop]
  const event=run(partial);assert.deepEqual(event.ordinals,[13])
  const entry=event.history.events.find(e=>e.type==="enter")
  assert.equal(entry.since,640);assert.equal(entry.ms,720)
  for(const seq of [[...lead,480,"partial",400,400,400,400], [...lead,480,"partial",620,620,620,620,620,620],
    [...lead,480,null,...stop],[...lead,480,"partial","conflict",...stop]])assert.deepEqual(run(seq).ordinals,[])
})

test("optional single-frame stress uses original indices and leaves the trajectory intact",async()=>{
  const book=new RuleBook(splitRules(new Map(),new Map())),data=frames([...lead,...stop])
  const input={action:"eventProbe",names,condition,frames:data},raw=structuredClone(input)
  const baseline=await book.call("scope",input),result=await book.call("scope",{...input,stress:"dropOne"})
  assert.deepEqual(input,raw);assert.deepEqual(result.ordinals,baseline.ordinals);assert.equal(result.stress.cases,data.length)
  assert.ok(result.stress.fewer.includes(7));assert.ok(!result.stress.fewer.includes(data.length))
  const changed=[...result.stress.more,...result.stress.fewer,...result.stress.moved]
  assert.equal(new Set(changed).size+result.stress.unchanged,data.length);assert.ok(changed.every(n=>n>=1&&n<=data.length))
  for(const bad of [[],data.slice(0,1),Array.from({length:49},(_,i)=>({ms:i*80,points:pairs(400)}))])await assert.rejects(book.call("scope",{...input,frames:bad,stress:"dropOne"}))
  await assert.rejects(book.call("scope",{...input,stress:"start"}));await book.close()
})
