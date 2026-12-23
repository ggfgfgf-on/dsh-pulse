import test from "node:test"
import assert from "node:assert/strict"
import {RuleBook,splitRules} from "../authoring/rules.js"
import {inspectTakeover} from "../authoring/takeover-preview.js"
const fixture=()=>({"action":"takeoverProbe","sample":{"workspace":"lab","job":"demo","instance":"A","revision":1,"owner":"new","fence":2,"signal":"run","initial":[8],"plan":[{"key":"p1","after":[7]},{"key":"p2","after":[6]}],"intents":[{"key":"p1","attempt":1,"verified":false}],"remote":{"workspace":"lab","instance":"A","revision":1,"owner":"new","fence":2,"values":[7],"entries":[{"key":"p1","job":"demo","instance":"A","revision":1,"step":1,"attempt":1,"state":"applied","before":[8],"after":[7]}]}}})
const check=(edit,expected,reason)=>{const q=fixture();edit(q.sample);const a=inspectTakeover(q);assert.equal(a.result,expected);assert.equal(a.reason,reason);assert.ok(!a.actionable&&!a.canResend&&a.simulation);return a}
const ack=s=>s.remote.entries[0]
const claim=(s,state)=>{ack(s).state=state;s.remote.values=[8]}
const finish=s=>{s.intents[0].verified=true;s.intents.push({key:"p2",attempt:1,verified:false});s.remote.entries.push({...ack(s),step:2,key:"p2",before:[7],after:[6]});s.remote.values=[6]}

test("restart reconstructs a confirmed prefix even when the local ack is missing",()=>{
  const q=check(()=>{},"confirm","grant");assert.deepEqual([q.prefix,q.verified,q.next],[1,0,2]);assert.equal(check(finish,"done","done").prefix,2)
  check(s=>{finish(s);s.remote.entries.shift()},"review","layout");check(s=>{finish(s);s.intents[0].verified=false},"review","layout")
})
test("a stale owner or a changed source must not borrow a result",()=>{
  for(const field of ["owner","fence","instance","revision","workspace"])check(s=>{s.remote[field]=typeof s[field]==="number"?9:"other"},["owner","fence"].includes(field)?"fenced":"review",["owner","fence"].includes(field)?"stale_owner":"binding")
  for(const field of ["instance","revision","key","job","attempt","before","after"])check(s=>{const t=ack(s);t[field]=Array.isArray(t[field])?[9]:typeof t[field]==="number"?2:"unknown"},"review","different")
  check(s=>s.remote.values=[8],"review","observed")
})
test("absence is different from a conclusive refusal and cannot be retried",()=>{
  check(s=>s.remote=null,"unknown","unreachable");check(s=>s.remote.entries=[],"unknown","missing");check(s=>claim(s,"accepted"),"waiting","pending")
  assert.equal(check(s=>claim(s,"denied"),"confirm","denied").next,1);check(s=>{claim(s,"denied");s.intents[0].attempt=ack(s).attempt=2},"review","limit")
  check(s=>{s.intents[0].verified=true;s.remote.entries=[]},"review","layout");check(s=>ack(s).state="no_proof","unknown","missing")
})
test("stop and change remain in force after the last commit",()=>{
  const t=check(s=>{finish(s);s.signal="stop"},"stopped","stopped");assert.equal(t.prefix,2);assert.equal(t.next,null)
  check(s=>s.signal="change","review","changed");check(s=>{s.signal="stop";claim(s,"accepted")},"waiting","pending")
})
test("a skipped branch requires unchanged values and recorded evidence",()=>{
  check(s=>ack(s).state="skipped","review","different");check(s=>{ack(s).state="skipped";s.remote.values=s.plan[0].after=ack(s).after=[8]},"confirm","grant")
  check(s=>s.plan[1].key="p1","review","layout")
})
test("the isolated tool rejects live inputs or writes and leaves the rule book empty",async()=>{
  const db=new Map(),store=new RuleBook(splitRules(db,new Map()))
  try{assert.equal((await store.call("workspace",fixture())).prefix,1);await assert.rejects(store.call("workspace",{...fixture(),source:"live"}))
    const q=fixture();q.sample.execute=true;await assert.rejects(store.call("workspace",q));assert.equal(db.size,0)
  }finally{await store.close()}
})

test("an implausible observation cannot be hidden by absent evidence",()=>{
  for(const state of ["missing","no_proof"]){
    for(const x of [7,8,99]){
      const sample=fixture();sample.sample.remote.values=[x]
      if(state==="missing")sample.sample.remote.entries=[];else ack(sample.sample).state=state
      const a=inspectTakeover(sample);assert.equal(a.result,x===99?"review":"unknown");assert.equal(a.next,null)
    }
  }
})
