import test from "node:test"
import assert from "node:assert/strict"
import {Library,domainSpec} from "../authoring/library.js"
import {isolate} from "../authoring/isolate.js"
import {mountAuthoring} from "../authoring/tool.js"

function memoryTable() {
  const rows = new Map()
  rows.put=async (key, value) => rows.set(key,domainSpec.tables.library.valueSchema.parse(value))
  return rows
}

const example={name:"ordinary", input:3, expected:6}
const draft={action:"draft",id:"sample",base:"new",kind:"skill",description:"Double a number",
  source:"x=>x*2",examples:[example]}
const on = (row,action,opts={}) => ({action,id:row.id,base:row.tag,rev:row.head,...opts})
const caller = (lib, workspace="A") => args => lib.call(workspace,args)
async function adopt(call, spec=draft) {
  const initial=await call(spec)
  const checked=await call(on(initial,"test"))
  assert.equal(checked.lastCheck.failed,null)
  return call(on(checked,"activate"))
}

test("draft failures are data; last good revision stays active through edit and rollback",async()=>{
  const table=memoryTable(),lib=new Library(table),call=caller(lib)
  const first=await adopt(call)
  const bad=await call({...draft,base:first.tag,source:"x=>x+4",examples:[{name:"another",input:4,expected:8}]})
  const failed=await call(on(bad,"test"))
  assert.deepEqual(failed.feedback,{index:0,name:"ordinary",actual:7,expected:6})
  await assert.rejects(call(on(failed,"activate")),/Pass/)
  assert.equal((await call(on(failed,"run",{rev:1,input:9}))).value,18)
  const fixed=await adopt(call,{...draft,base:failed.tag,source:"x=>Number(x)*2"})
  assert.equal(fixed.active,3)
  await assert.rejects(call(on(fixed,"rollback",{rev:2})),/adopted/)
  const old=await call(on(fixed,"rollback",{rev:1}))
  assert.equal(old.active,1)
  await assert.rejects(call(on(fixed,"run",{input:0})),/conflict/)
  await lib.close()
  const after=caller(new Library(table))
  const stored=await after({action:"read",id:first.id,rev:1})
  assert.equal(stored.history.length,3)
  assert.equal(stored.version.source,draft.source)
  assert.equal((await after(on(stored,"run",{rev:1,input:7}))).value,14)
})

test("workspace boundaries, concurrent drafts, exact fields and removal",async()=>{
  const lib=new Library(memoryTable()),call=caller(lib),other=caller(lib,"B")
  const edits=await Promise.allSettled([call(draft),call(draft)])
  assert.equal(edits.filter(e=>e.status==="fulfilled").length,1)
  assert.equal((await other({action:"list"})).total,0)
  const stored=await call({action:"read",id:draft.id})
  await assert.rejects(call({...draft,source:"",base:stored.tag}),/Invalid/)
  await assert.rejects(call({...draft,active:1,base:stored.tag}),/Invalid/)
  await assert.rejects(call(on(stored,"activate")),/Pass/)
  const active=await call(on(await call(on(stored,"test")),"activate"))
  await assert.rejects(call({action:"remove",id:active.id,base:active.tag}),/Disable/)
  const disabled=await call({action:"disable",id:active.id,base:active.tag})
  await assert.rejects(call(on(disabled,"run",{input:3})),/not active/)
  await call({action:"remove",id:active.id,base:disabled.tag})
  assert.equal((await call({action:"list"})).total,0)
})

test("pinned driver must match even after deletion and recreation",async()=>{
  const lib=new Library(memoryTable()),call=caller(lib)
  const driverSpec={...draft,id:"factor",kind:"driver"}
  const driver=await adopt(call,driverSpec)
  const skill=await adopt(call,{...draft,driver:{id:driver.id,rev:1},source:"x=>x+1",
    examples:[{name:"pipeline",input:4,expected:9}]})
  assert.equal((await call(on(skill,"run",{input:10}))).value,21)
  const disabled=await call({action:"disable",id:driver.id,base:driver.tag})
  const blocked=await call({action:"read",id:skill.id})
  assert.equal(blocked.runnable,false)
  assert.deepEqual(blocked.dependency,{id:"factor",pinned:1,current:null})
  assert.match(blocked.blocked,/draft, test and activate/)
  await assert.rejects(call(on(skill,"run",{input:4})),/inactive/)
  await call({action:"remove",id:driver.id,base:disabled.tag})
  await adopt(call,driverSpec)
  await assert.rejects(call(on(skill,"run",{input:4})),/revalidation/)
})

test("test sees fresh contexts; examples are persisted but transient checks are not",async()=>{
  const table=memoryTable(),call=caller(new Library(table))
  const initial=await call({...draft,source:"x=>{if(globalThis.once) throw Error('state');globalThis.once=true;return x*2}"})
  const checked=await call(on(initial,"test",{checks:[{name:"private-case",input:5,expected:11}]}))
  assert.equal(checked.feedback.actual,10)
  assert.equal(checked.feedback.index,1)
  assert.doesNotMatch(JSON.stringify([...table.values()]),/private-case|"expected":11/)
  await assert.rejects(call(on(checked,"test")),/new draft/)
  await assert.rejects(call(on(checked,"activate")),/Pass/)
})

test("malformed code cannot update a newer draft in flight",async()=>{
  const lib=new Library(memoryTable()),call=caller(lib)
  const bad=await call({...draft,source:"x=>{"})
  const checked=await call(on(bad,"test"))
  assert.ok(checked.feedback.error)
  const retry=await call({...draft,base:checked.tag})
  const testJob=call(on(retry,"test"))
  const replacement=await call({...draft,base:retry.tag})
  await assert.rejects(testJob,/conflict/)
  assert.equal((await call({action:"read",id:bad.id})).head,replacement.head)
})

test("QuickJS provides no filesystem, process, network or shared JS globals",async()=>{
  const signal=AbortSignal.timeout(5000)
  const [row]=await isolate(["x=>[typeof require,typeof process,typeof fetch,typeof Buffer,typeof WebAssembly,typeof Date,typeof Math.random]"],[1],signal)
  assert.deepEqual(row.value,Array(7).fill("undefined"))
  for (const source of ["async x=>1","x=>NaN","x=>undefined","x=>'X'.repeat(17000)","x=>{while(true){}}", "x=>Array(10000000).fill(0)"]) {
    const [failed]=await isolate([source],[1],signal)
    assert.ok(failed.error,source)
  }
  assert.deepEqual(await isolate(["x=>x"],[false,0,null],signal),[{value:false},{value:0},{value:null}])
})

test("session stop and plugin unload cannot publish a stale verification",async()=>{
  const table=memoryTable(),disposers=[]
  let def,closed=false
  const scope={
    workspaceFiles:{async scopeOf(sessionId){return {sessionId,workspaceRoot:"test-workspace"}}},
    storageDomain:{async open(){return {table:()=>table,async close(){closed=true}}}},
    tools:{register(tool){def=tool;return ()=>{def=undefined}}},
    effect:f=>disposers.push(f()),on(){},provide(){}
  }
  const cancel=mountAuthoring({inject:(_,init)=>init(scope)})
  const agent={id:"one"},env={agent,signal:new AbortController().signal}
  const initial=await def.execute(draft,env)
  const work=def.execute(on(initial,"test"),env)
  assert.equal(cancel({id:"two"}),false)
  assert.equal(cancel(agent),true)
  await assert.rejects(work)
  const again=def.execute(on(initial,"test"),env)
  const rejected=assert.rejects(again)
  while(disposers.length)await disposers.pop()()
  await rejected
  assert.equal(closed,true)
  assert.equal(def,undefined)
  assert.equal([...table.values()][0].versions[0].check,null)
})
