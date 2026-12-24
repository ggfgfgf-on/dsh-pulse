import test from "node:test"
import assert from "node:assert/strict"
import {Senses} from "../authoring/sense/hub.js"
import {Observations} from "../authoring/streams.js"
import {Verification} from "../authoring/sense/verification.js"

function rig(t,clock=()=>performance.now()){
  const owner={id:"owner"},place={sessionId:"owner",workspaceRoot:"site"},ctx={workspaceFiles:{scopeOf:async()=>({...place})}}
  const senses=new Senses(new Observations(),ctx),binding={instance:"source",version:"v1",context:"jobs"}
  const target={key:"item",instance:"r1",role:"row"},intent={operation:"a1",target,kind:"set",before:"old",wanted:"ready",initialRevision:4,epoch:2}
  const proof={...intent,binding,owner:2,revision:5,observed:"ready",state:"applied",changes:1}
  const row={binding,owner:2,revision:5,items:[{...target,state:"ready"}]}
  const x={owner,place,senses,row,intent,proof,read:()=>row,mode:"local",time:0,resolve:()=>proof,reads:0,queries:0}
  senses.verification=new Verification(ctx,senses.readers,()=>clock()+x.time)
  x.register=()=>senses.readers.register({name:"jobs",verification:true,open:async({purpose})=>{
    assert.equal(purpose,"verify")
    return {binding,openReadWindow:x.openWindow,verification:{...intent,clock:x.mode},read:async opt=>{assert.equal(opt.text,false);return x.read(++x.reads,opt)},
      resolveOperation:async({challenge,signal})=>({challenge,...await x.resolve(++x.queries,signal,challenge)})}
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
    const wait=assert.rejects(x.call(),mode==="stop"?/\[verify:cancelled\].*核验已取消.*请勿据此重发/:/\[verify:source-revoked\].*来源已撤销.*恢复来源/);await started.promise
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

function ordered(t,patch=()=>{}){
  // A zero-length real bracket can split a constant offset by one ULP. Use binary-exact ticks.
  const x=rig(t,()=>0),requests=[];x.mode="remote";x.intent.streamId="source-A"
  x.counter=0;x.sent=requests
  function observe(obj,challenge){
    const sentMs=x.time,sampleMs=sentMs+17000
    const evidence={streamId:x.intent.streamId,sequence:++x.counter,challenge}
    x.time+=0.125
    const clock={sentMs,receivedMs:x.time,remoteMs:sampleMs,sampleMs}
    requests.push(challenge)
    const value={...obj,evidence,clock};patch(requests.length,value,requests);return value
  }
  x.read=(_,opt)=>observe(x.row,opt.challenge);x.resolve=(_,signal,challenge)=>observe(x.proof,challenge)
  return x
}

test("a verified sequence allows gaps and one independent challenge per response",async t=>{
  const x=ordered(t,(n,v)=>{v.evidence.sequence=n*7})
  assert.match(await x.call(),/已生效.*三次响应顺序已核对/);assert.equal(new Set(x.sent).size,3)
  assert.ok(x.sent.every(q=>typeof q==="string"&&q.length===36))
})

test("replaying either read or the journal cannot substitute for a fresh reply",async t=>{
  for(const n of [1,2,3]){
    const x=ordered(t,(i,v)=>{if(i===n)v.evidence.challenge="12345678-1234-4abc-8def-123456789abc"})
    await assert.rejects(x.call(),/不属于本次查询/);assert.equal(x.sent.length,n)
  }
})

test("the next response must advance in one clock generation",async t=>{
  for(const [delta,reason] of [[{streamId:"source-B"},/服务已重启/],[{sequence:1},/序号重复/],[{sequence:0},/序号重复/]]){
    const x=ordered(t,(i,v)=>{if(i===2)Object.assign(v.evidence,delta)})
    await assert.rejects(x.call(),reason);assert.equal(x.reads,1)
  }
})

test("omitted evidence, a pre-query sample and a cross-source time jump never confirm",async t=>{
  for(const [change,rejection]of [[v=>delete v.evidence,/本次查询/],[v=>v.clock.sampleMs-=20,/较早的快照|区间不一致/],
    [v=>{v.clock.remoteMs+=50;v.clock.sampleMs+=50},/区间不一致/]]){
    const x=ordered(t,(i,v)=>{if(i===2)change(v)});await assert.rejects(x.call(),rejection)
  }
})

test("a local adapter cannot silently claim remote ordering",async t=>{
  const x=ordered(t,(_,v)=>{v.evidence.streamId="undeclared";v.evidence.challenge="12345678-1234-4abc-8def-123456789abc"});x.mode="local";await assert.rejects(x.call(),/只适用于远端/);assert.equal(x.reads,0)
  x.mode="remote";delete x.intent.streamId;await assert.rejects(x.call(),/未声明远端/)
})

test("one-use adoption and subsequent comparison require newer observations",async t=>{
  const x=ordered(t);const first=await x.offer();x.counter=0;await assert.rejects(x.call(first),/序号重复/);await assert.rejects(x.call(first),/已用过/)
  const next=await x.offer();assert.match(await x.call(next),/已采用/);x.counter-=1;await assert.rejects(x.call(),/序号重复/)
  const fresh=await x.offer();assert.match(await x.call(fresh),/已采用/);assert.match(await x.call(),/基准一致/)
})

test("restarting the source invalidates adoption even when the row has not changed",async t=>{
  const x=ordered(t);const code=await x.offer();x.intent.streamId="source-B"
  await assert.rejects(x.call(code),/现场已变/);assert.equal(x.sent.length,3);assert.equal(x.senses.describe(x.owner),"")
})

test("fresh remote evidence never overrides receipt ownership or an in-flight state",async t=>{
  const x=ordered(t);x.proof.owner++;await assert.rejects(x.call(),/持有代次/)
  x.proof.owner--;x.proof.state="pending";x.proof.changes=null;assert.match(await x.call(),/仍在处理/)
  assert.equal(x.senses.describe(x.owner),"")
})

test("an invalid verify command leaves the valid selection and its baseline intact",async t=>{
  const x=rig(t),code=await x.offer()
  for(const raw of ["verify api","verify api jobs extra","verify dom local:1 x row x","verify dom k x row ???"])
    await assert.rejects(x.call(raw),/核验参数不正确.*有效选择/)
  assert.match(await x.call(code),/已采用/);await assert.rejects(x.call("verify dom"),/核验参数/)
  assert.match(await x.call(),/基准一致/)
})

test("a missing DOM binding is explained before requesting a browser read",async t=>{
  const x=rig(t);x.senses.verification.ctx.tools={get:()=>true,execute:()=>assert.fail("unexpected page request")}
  assert.match(await x.call("verify"),/已配置网页地址/)
  await assert.rejects(x.call("verify api jobs dom"),/没有配置网页来源.*去掉 dom/)
  assert.equal(x.reads+x.queries,0)
})

test("requiring ordered responses never falls back to plain or local reads",async t=>{
  for(const mode of ["local","remote"]){
    const x=rig(t);x.mode=mode;assert.match(await x.call("verify"),/追加 ordered/)
    await assert.rejects(x.call("verify api jobs ordered"),/不支持远端顺序核验/);assert.equal(x.reads+x.queries,0)
  }
  const x=ordered(t);assert.match(await x.call("verify api jobs ordered"),/已生效.*三次响应顺序已核对/)
})

test("a strict selection must recheck the same capability on adoption",async t=>{
  const x=ordered(t);x.proof.state="settled";x.proof.changes=null
  const code=(await x.call("verify api jobs ordered")).match(/verify adopt [a-f0-9]{12}/)[0]
  delete x.intent.streamId;await assert.rejects(x.call(code),/不支持远端顺序核验/);assert.equal(x.sent.length,3)
})

test("verification failures expose stable redacted reason codes",async t=>{
  const owner=ordered(t);owner.proof.owner++
  await assert.rejects(owner.call(),/\[verify:receipt-mismatch\]/)
  const orderedEvidence=ordered(t,(n,value)=>{if(n===2)value.evidence.sequence=1})
  await assert.rejects(orderedEvidence.call(),/\[verify:ordered-evidence\]/)
  const stale=ordered(t,(n,value)=>{if(n===1)value.clock.sampleMs=value.clock.remoteMs+1})
  await assert.rejects(stale.call(),/\[verify:clock-stale\]/)
  const deadline=rig(t);deadline.resolve=()=>new Promise(()=>{})
  await assert.rejects(deadline.call(),/\[verify:deadline\]/)
})

const failureList=(x,site="site",who=x.owner)=>x.senses.invoke({action:"list"},who,site,AbortSignal.timeout(500)).then(q=>q.lastVerificationFailure)
const isCode=code=>err=>err.code===code&&err.message.startsWith(`[verify:${code}] `)&&err.message.endsWith("本次核验没有写入或重发操作。")

test("codes identify the failed check, never words supplied by an adapter",async t=>{
  for(const fault of [Error("privateMarker 读回序号 时钟 challenge 来源"),{toString(){throw Error("privateMarker")}},null]){
    const x=ordered(t);x.resolve=()=>{throw fault}
    await assert.rejects(x.call(),e=>isCode("verification-unavailable")(e)&&!e.message.includes("privateMarker"))
    assert.deepEqual(await failureList(x),{code:"verification-unavailable",stage:"receipt"})
  }
})

test("restart, invalid sequence, wrong receipt and changed binding have distinct diagnostics",async t=>{
  for(const [edit,code] of [
    [v=>{v.evidence.streamId="restarted"},"ordered-evidence"],
    [v=>{v.evidence.sequence=-1},"ordered-evidence"],
    [v=>{v.challenge="12345678-1234-4abc-8def-123456789abc"},"ordered-evidence"],
    [v=>{v.binding={...v.binding,version:"other"}},"binding-mismatch"],
    [v=>{v.operation="other"},"receipt-mismatch"],
    [v=>{v.changes=0},"receipt-mismatch"],
    [v=>{delete v.clock},"clock-stale"]
  ]){
    const x=ordered(t,(n,v)=>{if(n===2)edit(v)})
    await assert.rejects(x.call(),isCode(code));assert.deepEqual(await failureList(x),{code,stage:"receipt"})
  }
})

test("a failure summary is short-lived, copied, and scoped to the caller",async t=>{
  const x=ordered(t);x.proof.owner++
  await assert.rejects(x.call(),isCode("receipt-mismatch"))
  const first=await failureList(x);assert.deepEqual(first,{code:"receipt-mismatch",stage:"receipt"})
  first.code="modified";assert.equal(await failureList(x,"site",{id:"owner"}),null)
  assert.equal((await failureList(x)).code,"receipt-mismatch");x.time+=60001;assert.equal(await failureList(x),null)
  await assert.rejects(x.call());assert.equal(await failureList(x,"elsewhere"),null);assert.equal(await failureList(x),null)
  await assert.rejects(x.call());x.senses.revoke(x.owner);assert.equal(await failureList(x),null)
  await assert.rejects(x.call());x.proof.owner--;await x.call();assert.equal(await failureList(x),null)
})

test("a cancelled journal cannot overwrite a later check or survive stop",async t=>{
  const x=rig(t),entered=Promise.withResolvers(),release=Promise.withResolvers()
  x.resolve=()=>{entered.resolve();return release.promise}
  const old=assert.rejects(x.call(),isCode("cancelled"));await entered.promise
  x.resolve=()=>({...x.proof,owner:4});await assert.rejects(x.call(),isCode("receipt-mismatch"))
  release.resolve(x.proof);await old;assert.equal((await failureList(x)).code,"receipt-mismatch")
  x.senses.revoke(x.owner);assert.equal(await failureList(x),null)
})

test("revocation during adapter open is not a transport error",async t=>{
  const x=rig(t),entered=Promise.withResolvers();x.drop()
  const detach=x.senses.readers.register({name:"jobs",verification:true,open(){entered.resolve();return new Promise(()=>{})}})
  const reading=assert.rejects(x.call(),isCode("source-revoked"));await entered.promise;detach();await reading
  assert.deepEqual(await failureList(x),{code:"source-revoked",stage:"bind"})
})

test("a forward clock jump between ordered checks cannot validate an adoption or baseline",async t=>{
  for(const start of [4,7]){
    const x=ordered(t,(n,v)=>{if(n>=start){v.clock.remoteMs+=900;v.clock.sampleMs+=900}})
    const offer=await x.offer();if(start===7)await x.call(offer)
    await assert.rejects(x.call(start===4?offer:undefined),isCode("clock-stale"))
    assert.equal(x.sent.length,start);assert.equal((await failureList(x)).stage,"first-read")
    await assert.rejects(x.call(offer),/已用过/);assert.match(await x.call(),/由谁写入/)
  }
})

test("cross-check clock tolerance admits small drift, not an intermediate offset reset",async t=>{
  const x=ordered(t,(n,v)=>{const d=n<=3?0:n<=6?1:20;v.clock.remoteMs+=d;v.clock.sampleMs+=d})
  const offer=await x.offer();x.time+=20000;assert.match(await x.call(offer),/已采用/)
  x.time+=42000;await assert.rejects(x.call(),isCode("clock-stale"))
})

test("20 seconds of calibration slack accepts 4 ms but not 4.25 ms with a 0.125 ms bracket",async t=>{
  for(const drift of [4,4.25]){
    const x=ordered(t,(n,v)=>{if(n>=4){v.clock.remoteMs+=drift;v.clock.sampleMs+=drift}})
    const offer=await x.offer();x.time+=20000
    if(drift===4)assert.match(await x.call(offer),/已采用/)
    else{
      await assert.rejects(x.call(offer),isCode("clock-stale"))
      assert.equal(x.sent.length,4)
    }
  }
})

test("DOM disagreement is not a failed receipt before a journal is queried",async t=>{
  for(const combined of [false,true]){
    const x=rig(t);let reads=0
    x.intent.origin="https://example.invalid"
    const meta={document:10,route:"page",source:"source",version:"v1",context:"jobs",origin:x.intent.origin}
    x.senses.verification.ctx.tools={get:()=>true,execute:async()=>{
      const result=reads++===0?meta:{revision:combined?4:reads+2,items:x.row.items}
      return {results:[{result:{value:{result}}}]}
    }}
    await assert.rejects(x.call(combined?"verify api jobs dom":"verify dom item r1 row ready"),isCode("binding-mismatch"))
    assert.equal(x.queries,0);assert.equal(reads,combined?2:3)
    assert.deepEqual(await failureList(x),{code:"binding-mismatch",stage:combined?"web-before":"second-read"})
  }
})

test("valid business outcomes and typos do not become interrupted checks",async t=>{
  const x=ordered(t);x.proof.state="pending";x.proof.changes=null
  assert.match(await x.call(),/仍在处理/);assert.equal(await failureList(x),null)
  await assert.rejects(x.call("verify api jobs bogus"),/核验参数/);assert.equal(await failureList(x),null)
  const choice=await x.offer();await assert.rejects(x.call("verify adopt bogus"),/当前有效选择/)
  assert.match(await x.call(choice),/已采用/);assert.equal(await failureList(x),null)
})

test("slash command and list tool redact first-scope failures and pre-aborted requests",async t=>{
  const {installPulse}=await import("../index.js")
  const disposers=[],commands=[],agent={id:"test"};let mode="throw",opened=0,sense
  const ctx={commands:{register(def){commands.push(def);return ()=>{}}},tools:{register(def){if(def.name==="pulse_sense")sense=def;return ()=>{}}},
    effect(fn){disposers.push(fn())},on(){},inject(keys,callback){if(keys.includes("workspaceFiles")&&keys.includes("storageDomain")&&keys.includes("tools"))callback(ctx)},
    provide(name,value){if(name==="pulseObservations")ctx.api=value},
    workspaceFiles:{async scopeOf(){if(mode==="throw")throw Error("privateScopeMarker challenge");return {sessionId:"other",workspaceRoot:"privateRoot"}}}}
  installPulse(ctx,()=>assert.fail("no panel"));t.after(async()=>{while(disposers.length)await disposers.pop()?.()})
  ctx.api.registerReader({name:"jobs",verification:true,open(){opened++;throw Error("privateAdapterMarker")}})
  const send=signal=>commands.find(v=>v.name==="pulse").handler({agent,rawInput:"verify api jobs",signal})
  for(const [fault,code] of [["throw","verification-unavailable"],["missing","binding-mismatch"],["abort","cancelled"]]){
    mode=fault;const signal=mode==="abort"?AbortSignal.abort(Error("privateAbortMarker")):AbortSignal.timeout(500)
    const answer=await send(signal);assert.equal(answer.kind,"error");assert.doesNotMatch(answer.text,/private/)
    assert.ok(answer.text.startsWith(`[verify:${code}] `),answer.text);assert.match(answer.text,/没有写入或重发/)
    await assert.rejects(sense.execute({action:"list"},{agent,signal}),e=>isCode(code)(e)&&!e.message.includes("private"))
  }
  const x=rig(t);await assert.rejects(x.senses.command("verify api jobs",null,x.owner,"site",AbortSignal.abort(Error("privateMarker"))),isCode("cancelled"))
  assert.equal(opened+x.reads+x.queries,0)
})

test("late first workspace lookup cannot displace a newer verification",async t=>{
  const x=rig(t),deferred=Promise.withResolvers(),entered=Promise.withResolvers()
  let first=true
  x.senses.verification.ctx.workspaceFiles.scopeOf=()=>{
    if(!first)return {...x.place}
    first=false;entered.resolve();return deferred.promise
  }
  const old=assert.rejects(x.senses.command("verify api jobs",null,x.owner,undefined,AbortSignal.timeout(3000)),isCode("cancelled"))
  await entered.promise;assert.match(await x.call(),/已生效/)
  deferred.resolve(x.place);await old;assert.equal(x.queries,1);assert.equal(await failureList(x),null)
})
