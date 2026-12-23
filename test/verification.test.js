import test from "node:test"
import assert from "node:assert/strict"
import {Senses} from "../authoring/sense/hub.js"
import {Observations} from "../authoring/streams.js"
import {Verification} from "../authoring/sense/verification.js"

function rig(t){
  const owner={id:"owner"},place={sessionId:"owner",workspaceRoot:"site"},ctx={workspaceFiles:{scopeOf:async()=>({...place})}}
  const senses=new Senses(new Observations(),ctx),binding={instance:"source",version:"v1",context:"jobs"}
  const target={key:"item",instance:"r1",role:"row"},intent={operation:"a1",target,kind:"set",before:"old",wanted:"ready",initialRevision:4,epoch:2}
  const proof={...intent,binding,owner:2,revision:5,observed:"ready",state:"applied",changes:1}
  const row={binding,owner:2,revision:5,items:[{...target,state:"ready"}]}
  const x={owner,place,senses,row,intent,proof,read:()=>row,mode:"local",time:0,resolve:()=>proof,reads:0,queries:0}
  senses.verification=new Verification(ctx,senses.readers,()=>performance.now()+x.time)
  x.register=()=>senses.readers.register({name:"jobs",verification:true,open:async({purpose})=>{
    assert.equal(purpose,"verify")
    return {binding,openReadWindow:x.openWindow,verification:{...intent,clock:x.mode},read:async opt=>{assert.equal(opt.text,false);return x.read(++x.reads,opt)},
      resolveOperation:async({challenge,signal})=>({challenge,...await x.resolve(++x.queries,signal)})}
  }})
  x.drop=x.register();x.call=(raw="verify api jobs",agent=owner,workspace="site")=>senses.command(raw,null,agent,workspace,AbortSignal.timeout(3500))
  x.offer=async()=>{proof.state="settled";proof.changes=null;const reply=await x.call();assert.match(reply,/由谁写入/);return reply.match(/verify adopt [a-f0-9]{12}/)[0]}
  t.after(()=>{senses.revoke(owner);senses.feeds.close();return senses.close()});return x
}

test("a current independent receipt and two matching application reads are required",async t=>{
  const x=rig(t);assert.match(await x.call("verify"),/jobs/);assert.match(await x.call(),/已生效/)
  assert.deepEqual([x.reads,x.queries],[2,1]);x.proof.state="pending";x.proof.changes=null;assert.match(await x.call(),/仍在处理/)
  x.proof.state="unknown";assert.doesNotMatch(await x.call(),/已生效|verify adopt/)
  x.proof.state="refused";x.proof.changes=0;await assert.rejects(x.call(),/拒绝回执/)
  x.row.revision=x.proof.revision=4;x.row.items[0].state=x.proof.observed="old";assert.match(await x.call(),/明确拒绝/)
})

test("wrong operation, stale challenge, changed generation or impossible counts are not receipts",async t=>{
  const x=rig(t)
  for(const delta of [{operation:"a2"},{owner:3},{target:{...x.intent.target,instance:"r2"}},{changes:0},{initialRevision:1},{kind:"increment"},{epoch:4},{binding:{...x.proof.binding,version:"v2"}},{challenge:"12345678-1234-4abc-8def-123456789abc"}]){
    x.resolve=()=>({...x.proof,...delta});await assert.rejects(x.call())
  }
})

test("replacement during lookup, duplicate, partial and changed-back revisions cannot pass",async t=>{
  for(const delta of [{owner:3},{revision:7},{truncated:true},{items:[]},{items:[{key:"item",instance:"r2",role:"row",state:"ready"}]}]){
    const x=rig(t);x.read=n=>n===2?{...x.row,...delta}:x.row;await assert.rejects(x.call())
  }
  const x=rig(t);x.row.items.push(x.row.items[0]);await assert.rejects(x.call());assert.equal(x.queries,0)
})

test("adoption reopens the reader and creates one short-lived comparison, never a receipt",async t=>{
  const x=rig(t),code=await x.offer();assert.match(await x.call(code),/仅供下一次只读比对.*不会继续执行或补发/)
  assert.deepEqual([x.reads,x.queries],[4,2]);assert.match(await x.call(),/基准一致/);assert.match(await x.call(),/verify adopt/)
  await assert.rejects(x.call(code),/已用过/)
  const token=await x.offer();await x.call(token);x.time+=60001;assert.match(await x.call(),/verify adopt/)
})

test("a changed-back value, new reader, changed owner and expired choice all invalidate adoption",async t=>{
  for(const f of [x=>x.time+=30000,x=>x.proof.owner++,x=>x.row.revision=x.proof.revision=7,x=>{x.drop();x.register()},x=>x.intent.operation="another",x=>x.place.workspaceRoot="other"]){
    const x=rig(t),code=await x.offer();f(x);await assert.rejects(x.call(code));await assert.rejects(x.call(code),/已用过/)
  }
})

test("decline, cross-session attempt, cancellation and source switch never preserve a choice",async t=>{
  const x=rig(t),code=await x.offer();await assert.rejects(x.call(code,{id:"owner"}),/已用过/)
  assert.match(await x.call(code.replace("adopt","decline")),/已拒绝/);await assert.rejects(x.call(code))
  const other=await x.offer();x.senses.revoke(x.owner);await assert.rejects(x.call(other))
  const changed=await x.offer();await assert.rejects(x.call("listen api absent"));await assert.rejects(x.call(changed))
})

test("an increment can be verified by a journal, never by adopting a matching value",async t=>{
  const x=rig(t);x.intent.kind=x.proof.kind="increment";assert.match(await x.call(),/已生效/)
  x.proof.state="settled";x.proof.changes=null;assert.match(await x.call(),/累加/);assert.equal(x.senses.describe(x.owner),"")
})

test("missing calibration, incompatible offsets, future samples and stale initial reads fail closed",async t=>{
  const x=rig(t);x.mode="remote";await assert.rejects(x.call())
  function stamp(delta,age=0){const n=performance.now(),r=n+delta;return {remoteMs:r,sampleMs:r-age,sentMs:n,receivedMs:performance.now()}}
  x.read=()=>({...x.row,clock:stamp(0)});x.resolve=()=>({...x.proof,clock:stamp(0)});assert.match(await x.call(),/已生效/)
  x.resolve=()=>({...x.proof,clock:stamp(10000)});await assert.rejects(x.call(),/区间不一致/)
  x.resolve=()=>({...x.proof,clock:stamp(0,-1)});await assert.rejects(x.call())
  x.resolve=()=>({...x.proof,clock:stamp(0)});x.read=()=>({...x.row,clock:stamp(0,351)});await assert.rejects(x.call(),/过期/)
  x.mode="local";x.read=()=>x.row;x.resolve=()=>{x.time+=351;return x.proof};await assert.rejects(x.call(),/过期/)
})

test("stop and detach interrupt a blocked journal; no stale response can surface",async t=>{
  for(const mode of ["stop","detach"]){
    const x=rig(t),started=Promise.withResolvers(),old=Promise.withResolvers()
    x.resolve=()=>{started.resolve();return old.promise}
    const wait=assert.rejects(x.call(),mode==="stop"?/核验已取消.*请勿据此重发/:/来源已撤销.*恢复来源/);await started.promise
    if(mode==="stop")x.senses.revoke(x.owner);else x.drop()
    await wait;old.resolve(x.proof);assert.equal(x.senses.describe(x.owner),"")
  }
})

test("an adapter must opt in; the model cannot issue a verify command",async t=>{
  const x=rig(t);x.drop();x.senses.readers.register({name:"jobs",open:()=>{throw Error("do not expose this message")}})
  assert.doesNotMatch(await x.call("verify"),/api jobs/);await assert.rejects(x.call(),/来源不可用/)
  await assert.rejects(x.senses.invoke({action:"verify",source:"jobs"},x.owner,"site",AbortSignal.timeout(500)),/Invalid/)
  await assert.rejects(x.call("verify dom local:1 i1 row ready"));assert.equal(x.queries,0)
})

test("an expired or mistyped decision cannot destroy a newer offer",async t=>{
  const x=rig(t),old=await x.offer(),fresh=await x.offer()
  assert.match(await x.call("verify"),/网页核验不可用/)
  await assert.rejects(x.call(old),/仍可使用/);await assert.rejects(x.call("verify decline broken"),/仍可使用/)
  assert.match(await x.call(fresh),/基准/)
})

function useWindow(x){
  const events=[]
  x.openWindow=async({signal})=>{
    events.push("open");signal.throwIfAborted()
    return {read:async({text,signal})=>{signal.throwIfAborted();assert.equal(text,false);events.push("read");return x.read(++x.reads)},
      close:async()=>{events.push("close");return x.seal()}}
  }
  x.resolve=()=>{events.push("proof");return x.proof}
  x.seal=()=>({binding:x.row.binding,revision:x.row.revision,owner:x.row.owner,unchanged:true})
  return events
}

test("local window brackets the independent query, closes once and is never reused",async t=>{
  const x=rig(t),events=useWindow(x);assert.match(await x.call(),/已生效/)
  const code=await x.offer();assert.match(await x.call(code),/核对基准/);assert.match(await x.call(),/基准一致/)
  assert.deepEqual(events,Array(4).fill(["open","read","proof","read","close"]).flat())
})

test("a missing, changed or unbound closing proof invalidates both reads",async t=>{
  for(const delta of [{binding:{instance:"other",version:"v1",context:"jobs"}},{owner:9},{revision:8},{unchanged:false},{unchanged:undefined}]){
    const x=rig(t),events=useWindow(x),old=x.seal;x.seal=()=>({...old(),...delta})
    x.proof.state="settled";x.proof.changes=null;await assert.rejects(x.call(),/只读期间/);assert.equal(x.senses.describe(x.owner),"")
    assert.equal(events.filter(t=>t==="close").length,1)
  }
})

test("age covers the opener, final validation and post-close scope check",async t=>{
  for(const phase of ["open","close"]){
    const x=rig(t),events=useWindow(x),start=x.openWindow,close=x.seal
    if(phase==="open")x.openWindow=opts=>{x.time+=350;return start(opts)}
    else x.seal=()=>{x.time+=350;return close()}
    await assert.rejects(x.call(),/过期/);assert.equal(events.filter(e=>e==="close").length,1)
    if(phase==="open")assert.equal(x.reads,0)
  }
  const x=rig(t);useWindow(x);const close=x.seal;x.seal=()=>{x.place.workspaceRoot="different";return close()};await assert.rejects(x.call(),/工作区/)
})

test("the second read is live, and a rejected read still releases the window",async t=>{
  const x=rig(t),events=useWindow(x);x.read=n=>n===1?x.row:{...x.row,revision:x.row.revision+2}
  await assert.rejects(x.call(),/两次读回/);assert.deepEqual(events,["open","read","proof","read","close"])
  x.read=()=>{throw Error("private failure")};await assert.rejects(x.call(),/来源不可用/);assert.deepEqual(events.slice(-3),["open","read","close"])
})

test("a pending opener resolves after cancellation and must still close exactly once",async t=>{
  const x=rig(t),opened=Promise.withResolvers(),release=Promise.withResolvers(),done=Promise.withResolvers();let closes=0
  x.openWindow=async()=>{opened.resolve();await release.promise;return {read:()=>x.row,close:()=>{closes++;done.resolve()}}}
  const result=assert.rejects(x.call(),/取消/);await opened.promise;x.drop();await result;release.resolve();await done.promise
  assert.equal(closes,1);assert.equal(x.queries,0)
})

test("stop during close cannot publish proof; rejected cleanup stays private",async t=>{
  const x=rig(t),events=useWindow(x),inClose=Promise.withResolvers(),closed=Promise.withResolvers()
  x.seal=()=>{inClose.resolve();return closed.promise};const result=assert.rejects(x.call(),/取消/);await inClose.promise
  x.senses.revoke(x.owner);await result;closed.reject(Error("private close"));assert.equal(events.filter(k=>k==="close").length,1)
  x.seal=()=>{throw Error("private close")};await assert.rejects(x.call(),/来源不可用/);assert.equal(x.senses.describe(x.owner),"")
})

test("remote clocks never use a local protected window",async t=>{
  const x=rig(t);x.mode="remote";let opens=0;x.openWindow=()=>{opens++;throw Error("not remote")}
  const time=()=>{const n=performance.now();return {remoteMs:n,sampleMs:n,sentMs:n,receivedMs:n}}
  x.read=()=>({...x.row,clock:time()});x.resolve=()=>({...x.proof,clock:time()})
  assert.match(await x.call(),/已生效/);assert.equal(opens,0);assert.equal(x.reads,2)
})
