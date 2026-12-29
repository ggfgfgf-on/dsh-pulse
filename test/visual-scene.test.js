import {strict as assert} from "node:assert"
import {now} from "../authoring/sense/native.js"
import test from "node:test"
import {RuleBook,splitRules} from "../authoring/rules.js"
import {Patterns,sampleTables,viewSpec,savedPattern} from "../authoring/patterns.js"
import {LiveFollow,followTool} from "../authoring/live-follow.js"

function store(){const t=new Map();t.put=(k,v)=>t.set(k,v);return t}
const grid={box:[138,396,262,604],aspect:16667,shade:"fb73".repeat(256),chroma:Array(32).fill(0)}
function setup(){
  const old=store(),detail=store(),views=store(),patterns=new Patterns(sampleTables(old,detail,views))
  const book=new RuleBook(splitRules(store(),store()),patterns)
  const learn=(name,patch=grid,check=()=>{})=>book.patternCommand("A","learn "+name,async()=>({patch,current:()=>{}}),check)
  const drop=key=>book.patternCommand("A","forget "+key,()=>{},()=>{})
  return {old,detail,views,book,learn,drop}
}
import {sceneRequest,SceneMemory,sceneRelations} from "../authoring/visual-scene.js"
const group=[{name:"星",views:["idle","active"]},{name:"叶",views:["leaf"]}]
const left=[100,100,240,300],right=[300,380,430,540]
const seen=(slot,region,view=1)=>({slot,segment:1,state:"candidate",region,view})
const held=(slot,state)=>({slot,state,segment:1,view:null,region:null})
const encode=targets=>JSON.stringify({status:"following",reason:"match",targets})

test("explicit scene groups cannot mix workspaces, handles or implied permissions",async()=>{
  const {learn,book,drop}=setup();const a=await learn("idle"),b=await learn("active",{...grid,shade:"5fff".repeat(256)}),c=await learn("leaf",{...grid,shade:"de9a".repeat(256)})
  const op=`follow scene 星=${a},${b} 叶=${c} seconds=5`,pin=await book.pin("A",op)
  assert.equal(pin.seconds,5);assert.deepEqual(pin.objects,group);assert.equal(pin.views.length,3)
  await assert.rejects(book.pin("B",op));await assert.rejects(book.call("A",{action:"scene",op}))
  for(const s of [`a=${a}`,`a=${a} a=${b}`,`a=${a} b=${a}`,`a=${a} b=${b} api web`,`a=${a} b=${b} seconds=301`,`x=${a}, y=${b}`,"x=test y=other"])assert.throws(()=>sceneRequest("follow scene "+s))
  await drop(b);assert.ok(pin.signal.aborted);pin.release();await assert.rejects(book.pin("A",op));await book.close()
})

test("relations use fresh pairs and distinguish containment, distance and both axes",()=>{
  const a=seen(1,left),b=seen(2,right),c=seen(3,[10,10,900,890])
  assert.deepEqual(sceneRelations([a,b]),[{a:1,b:2,horizontal:"left",vertical:"above",near:true,containment:"none"}])
  assert.deepEqual(sceneRelations([a,held(2,"partial")]),[])
  assert.equal(sceneRelations([a,held(2,"missing"),c])[0].containment,"inside")
  assert.equal(sceneRelations([c,b])[0].containment,"contains")
  assert.equal(sceneRelations([a,seen(2,[700,100,840,300])])[0].near,false)
})

test("the worker cannot assign one region twice, inject labels or leave stale state on a hidden target",()=>{
  const t=new SceneMemory(group);assert.deepEqual(t.parse(encode([seen(1,left),seen(2,right)])).targets.length,2)
  for(const row of [seen(2,left),seen(2,[102,101,238,297]),seen(2,right,2),{...held(2,"partial"),region:left},{...seen(2,right),name:"forged"},seen(1,right)])assert.throws(()=>t.parse(encode([seen(1,left),row])))
  assert.throws(()=>t.parse(JSON.stringify({status:"following",reason:"match",targets:[seen(1,left),seen(2,right)],relations:[]})))
})

test("only direct confirmed state changes are counted; unknown periods do not become a transition",()=>{
  const t=new SceneMemory(group),step=(a,gap=false)=>t.observe([a,seen(2,right)],gap)
  step(seen(1,left));step(held(1,"confirming"));assert.deepEqual(step({...seen(1,left,2),switchFrom:1}).changes,[{slot:1,from:"idle",to:"active"}])
  step(held(1,"partial"));step(held(1,"confirming"));assert.deepEqual(step(seen(1,left)).changes,[])
  step(held(1,"confirming"));assert.deepEqual(step(seen(1,left,2),true).changes,[])
  for(let i=0;i<5;i++)step(held(1,"contested"))
  assert.equal(t.describe(null).history[0].changes,1);assert.match(t.describe(null).advice[0],/星/);assert.deepEqual(t.describe(null).relations,[])
})

test("superseded, stopped and expired scene frames do not expose boxes or relations",async t=>{
  const agent={id:"session"},bus={binding:{pid:44,birth:"3"},epoch:1},session={agent,bus,life:new AbortController(),app:{send(){}}}
  const live=session.follow=new LiveFollow({get:()=>({scopeOf:async sessionId=>({sessionId,workspaceRoot:"A"})})},session);t.after(()=>live.close())
  const scene=new SceneMemory(group),targets=[seen(1,left),seen(2,right)],acquired=now()-3,latest={...scene.observe(targets,false),targets,status:"candidate",reason:"match",acquired}
  const state=live.current={...bus.binding,id:1,root:"A",scene,terms:group,visual:true,viewCount:3,latest,newest:acquired,started:{reject(){}},origin:acquired-80,processed:1}
  const query=()=>followTool(()=>session).execute({},{agent,signal:session.life.signal});const q=await query();assert.equal(q.scene.relations.length,1);assert.equal(q.targets[0].appearance,"idle")
  q.targets[0].region[0]=0;assert.equal((await query()).targets[0].region[0],100)
  state.newest+=1;assert.deepEqual((await query()).scene.relations,[]);assert.deepEqual((await query()).targets,[])
  state.latest.acquired=state.newest=now()-130;assert.deepEqual((await query()).scene.changes,[])
  live.finish(state,"end");assert.equal((await query()).targets.length,0);assert.equal(scene.history.length,0)
})

test("remote replacement does not become a state transition, and overflow cannot blame another target",()=>{
  const t=new SceneMemory(group);t.observe([seen(1,left),seen(2,right)])
  t.observe([held(1,"confirming"),seen(2,right)]);assert.deepEqual(t.observe([seen(1,[620,200,770,405],2),seen(2,right)]).changes,[])
  for(let i=0;i<4;i++)t.observe([held(1,"crowded"),held(2,"unresolved")])
  const report=t.describe(null);assert.equal(report.advice.length,1);assert.match(report.advice[0],/星.*候选过多/);assert.equal(report.history[1].conflicts,0)
})

test("long scenes count a reacquisition without a view change or preserved dwell",()=>{
  const scene=new SceneMemory(group);const live=seen(1,left)
  scene.observe([live,seen(2,right)],false,0)
  for(let ms=85;ms<4600;ms+=85)scene.observe([held(1,"missing"),seen(2,right)],false,ms)
  scene.observe([held(1,"confirming"),seen(2,right)],false,4700)
  const report=scene.observe([{...live,segment:2},seen(2,right)],false,4800)
  assert.equal(scene.describe(null).history[0].afterLongLoss,1);assert.deepEqual(report.changes,[])
  scene.clear();assert.equal(scene.lastSeen.length,0)
})

test("five minute summaries retain only after-veto counts and measured intervals",()=>{
  const m=new SceneMemory(group,null,300),both=[seen(1,left),seen(2,right)],none=[held(1,"missing"),held(2,"missing")]
  for(let i=0;i<3600;i++){
    const at=i*1000/12
    m.observe(i%3===0?both:i%3===1?[both[0],none[1]]:none,i%3===2,at,both)
  }
  m.clear();const d=m.describe(null)
  assert.equal(d.windows.length,10);assert.deepEqual(d.relations,[])
  for(const [i,w] of d.windows.entries())assert.deepEqual(w,{fromMs:i*30000,lastMs:i*30000+29916,frames:360,complete:120,mixed:120,withheld:120,breaks:120})
  d.windows[0].complete=0;assert.equal(m.describe(null).windows[0].complete,120)
  assert.equal(new SceneMemory(group).describe(null).windows,undefined)
})
