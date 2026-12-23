import {test} from "node:test"
import assert from "node:assert/strict"
import {inspectNetwork} from "../authoring/network-preview.js"
import {mountRules} from "../authoring/rules.js"
const sample=()=>({"action":"networkProbe","sample":{"local":{"workspace":"lab","job":"demo","instance":"A","revision":1,"owner":"new","fence":2,"signal":"run","initial":[8],"plan":[{"key":"p1","after":[7]},{"key":"p2","after":[6]}],"intents":[{"key":"p1","attempt":1,"verified":false}]},"request":"query2","minVersion":4,"reply":{"request":"query2","version":5,"serverTime":59,"detailsUntil":60,"dedupUntil":180,"remote":{"workspace":"lab","instance":"A","revision":1,"owner":"new","fence":2,"values":[7],"entries":[{"key":"p1","job":"demo","instance":"A","revision":1,"step":1,"attempt":1,"state":"applied","before":[8],"after":[7]}]}}}})
const run=(modify,reason)=>{const q=sample();modify(q.sample,q.sample.reply);const v=inspectNetwork(q);assert.equal(v.reason,reason);assert.ok(v.simulation&&!v.canResend&&!v.actionable);if(v.result!=="confirm")assert.equal(v.next,null);return v}

test("expiry includes equality even if values look complete",()=>{
  assert.equal(run(()=>{},"needs_confirmation").next,2)
  for(const time of [60,61,179])assert.equal(run((_,r)=>r.serverTime=time,"expired").retention,"marker")
  for(const time of [180,181])assert.equal(run((_,r)=>r.serverTime=time,"forgotten").retention,"gone")
})
test("unanswered and replayed reads never move the checkpoint",()=>{
  run(s=>s.reply=null,"offline");run((_,r)=>r.request="old","stale_reply");run((_,r)=>r.version=3,"stale_reply")
  run((_,r)=>r.remote.owner="old","changed_owner");run((_,r)=>r.remote.fence++,"changed_owner")
})
test("illegal deadlines and absent timestamps do not excuse a missing result",()=>{
  run((_,r)=>r.dedupUntil=50,"lifetime");run((_,r)=>r.detailsUntil=null,"lifetime");run((_,r)=>r.detailsUntil=r.dedupUntil=null,"lifetime")
  assert.equal(run((_,r)=>r.remote.entries=[],"missing").retention,"within_window");run((_,r)=>{r.remote.entries=[];r.remote.values=[42]},"observed")
})
test("stopped, changed and busy are independent of a good transport",()=>{
  run(s=>s.local.signal="stop","stopped");run(s=>s.local.signal="change","changed")
  run((_,r)=>{r.remote.entries[0].state="accepted";r.remote.values=[8];r.detailsUntil=r.dedupUntil=null},"pending")
})
test("the network diagnostic never opens the rule book, a device or a real endpoint",async()=>{
  const closed=[];let definition;const scope={tools:{register(v){definition=v;return ()=>{}}},storageDomain:{open(){throw Error("storage")}},workspaceFiles:{scopeOf(){throw Error("scope")}},effect(fn){closed.push(fn())}}
  mountRules({inject:(_,fn)=>fn(scope)})
  try{const invoke=q=>definition.execute(q,{agent:{id:"isolated"},signal:AbortSignal.timeout(1000)});assert.equal((await invoke(sample())).prefix,1)
    const q=sample();q.sample.reply.serverTime=-1;await assert.rejects(invoke(q));await assert.rejects(invoke({...sample(),url:"live"}))
    const withWrite=sample();withWrite.sample.local.commit=true;await assert.rejects(invoke(withWrite))
  }finally{for(const fn of closed.reverse())if(fn)await fn()}
})
