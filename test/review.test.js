import test from "node:test"
import assert from "node:assert/strict"
import {setTimeout as sleep} from "node:timers/promises"
import {Library} from "../authoring/library.js"
import {Observations} from "../authoring/streams.js"

const fn=`({observation:x,memory:m})=>x===null?{status:"handoff",reason:"conflict"}:
  x>0?{status:"again",afterMs:x,memory:(m??0)+1}:{status:"done",value:{n:m??0}}`
const descriptor={label:"review test",fields:"delay or null",leaseMs:5000,maxAgeMs:250,maxGapMs:600}
async function setup(t){
  const table=new Map();table.put=async(k,v)=>table.set(k,v)
  const lib=new Library(table),feeds=new Observations(),owner={id:"A"},workspace="lab"
  const scope={owner,workspace,feeds}
  t.after(async()=>{feeds.close();await lib.close()})
  const call=(args,s=scope)=>lib.call(workspace,args,undefined,s)
  const row=await call({action:"draft",kind:"skill",description:"bounded read",id:"inspect",base:"new",source:fn,
    examples:[{name:"later",input:{observation:20,memory:null,meta:{seq:1}},expected:{status:"again",afterMs:20,memory:1}}]})
  const checked=await call({action:"test",id:row.id,base:row.tag,rev:1})
  const active=await call({action:"activate",id:row.id,base:checked.tag,rev:1})
  const args=(ticket,extra={})=>({action:"review",id:row.id,base:active.tag,rev:1,
    stream:{source:ticket.source,limit:3,durationMs:700,...extra}})
  const pull=(read,opts={})=>feeds.grant(owner,workspace,{...descriptor,...opts},()=>{throw Error("unexpected stream")},undefined,undefined,read)
  const replay=(frames,extra={})=>call({action:"review",source:fn,stream:{limit:3,durationMs:500,frames,...extra}})
  return {feeds,owner,scope,call,args,pull,active,replay}
}

test("timed replay starts the next check after readiness, not before; no early or future payloads",async t=>{
  const {replay}=await setup(t)
  const out=await replay([{atMs:0,readyMs:11,observation:20},{atMs:25,observation:null},
    {atMs:31,observation:50},{atMs:81,observation:0},{atMs:90,observation:null}])
  assert.equal(out.mode,"replay");assert.equal(out.verified,false)
  assert.deepEqual(out.trace.map(r=>r.atMs),[0,31,81]);assert.deepEqual(out.value,{n:2})
  await assert.rejects(replay([{atMs:20,observation:0},{atMs:2,observation:0}]))
  await assert.rejects(replay([{atMs:0,observation:0}],{limit:5}))
})

test("an unanswered check cannot escape by hitting a limit, deadline, invalid delay or exhausted replay",async t=>{
  const {replay}=await setup(t)
  for(const [v,options,why] of [[20,{limit:1},"limit"],[100,{durationMs:100},"deadline"],
    [21,{},"invalid-update"],[20,{},"exhausted"],[null,{},"conflict"]]){
    const result=await replay([{atMs:0,observation:v}],options)
    assert.deepEqual([result.status,result.reason,result.value],["handoff",why,null])
    assert.ok(!Object.hasOwn(result,"memory"))
  }
})

test("one-use live pull checks the exact session, cannot run unsaved source or widen channels",async t=>{
  const {call,scope,args,pull}=await setup(t);const stamps=[]
  const ticket=pull(()=>{stamps.push(performance.now());return stamps.length===1?20:0})
  const input=args(ticket)
  await assert.rejects(call({action:"review",source:fn,stream:input.stream}))
  await assert.rejects(call(input,{...scope,owner:{id:"A"}}),/expired/)
  await assert.rejects(call(args(ticket,{channels:["audio"]})),/channel/)
  const result=await call(input)
  assert.equal(stamps.length,2);assert.ok(stamps[1]-stamps[0]>=20)
  assert.equal(result.mode,"pull");assert.deepEqual(result.value,{n:1})
  await assert.rejects(call(input),/expired/)
})

test("no extra reads after a terminal decision, revision change, stop or workspace switch",async t=>{
  const {call,args,pull,scope,active}=await setup(t)
  for(const mode of ["terminal","stop","workspace","edit"]){
    const first=Promise.withResolvers();let calls=0,valid=true
    const ticket=pull(()=>{calls++;first.resolve();return mode==="terminal"?0:100})
    const pending=call(args(ticket),{...scope,checkScope:async()=>{if(!valid)throw Error("workspace changed")}})
    await first.promise
    if(mode==="terminal")assert.equal((await pending).checks,1)
    else {
      const rejected=assert.rejects(pending)
      if(mode==="stop")ticket.revoke()
      if(mode==="workspace")valid=false
      if(mode==="edit")await call({action:"disable",id:active.id,base:active.tag})
      await rejected
    }
    assert.equal(calls,1)
  }
})

test("a stalled reader is cancelled at the deadline; a late value is never published",async t=>{
  const {call,args,pull}=await setup(t);let aborted=false
  const result=await call(args(pull(signal=>new Promise(res=>{
    signal.addEventListener("abort",()=>{aborted=true;res(0)},{once:true})
  })),{durationMs:100}))
  assert.ok(aborted);assert.equal(result.reason,"deadline");assert.equal(result.value,null)
  const stale=await call(args(pull(async()=>{await sleep(25);return 0},{maxAgeMs:5})))
  assert.equal(stale.reason,"stale");assert.equal(stale.value,null)
})

test("push review still validates skipped samples and closes its subscription on gaps",async t=>{
  const {feeds,owner,call,args}=await setup(t)
  for(const gap of [false,true]){
    let disposed=0
    const grant=feeds.grant(owner,"lab",descriptor,send=>{
      const emit=(seq,observation)=>send({seq,observation,at:performance.now()})
      emit(1,100)
      const early=setTimeout(()=>emit(gap?3:2,null),40),due=setTimeout(()=>emit(3,0),140)
      return ()=>{clearTimeout(early);clearTimeout(due);disposed++}
    })
    const result=await call(args(grant))
    assert.equal(result.reason,gap?"order":"skill");assert.equal(disposed,1)
    if(!gap){assert.equal(result.checks,2);assert.equal(result.seen,3);assert.deepEqual(result.value,{n:1})}
    else assert.equal(result.value,null)
  }
})

test("failed pull hands back no data, but a revoked source still rejects the call",async t=>{
  const {call,args,pull}=await setup(t)
  let count=0
  const ticket=pull(()=>{if(++count===1)return 20;throw Error("fixture cannot read")})
  const result=await call(args(ticket))
  assert.deepEqual([result.status,result.reason,result.value,result.seen],["handoff","unavailable",null,2])
  const another=pull(()=>{another.revoke();throw Error("cancelled")})
  await assert.rejects(call(args(another)))
})

test("a request longer than the source gap allowance cannot start another pull",async t=>{
  const {call,args,pull}=await setup(t);let count=0
  const r=await call(args(pull(()=>{count++;return 100},{maxGapMs:50})))
  assert.equal(count,1);assert.equal(r.reason,"gap");assert.equal(r.value,null)
})

test("the source clock bounds publication even for a pull with a newly finished read",async t=>{
  const {call,pull,args}=await setup(t)
  const read=()=>0;read.validUntil=()=>performance.now()-1
  const r=await call(args(pull(read)));assert.equal(r.status,"handoff");assert.equal(r.reason,"stale");assert.equal(r.value,null)
})
