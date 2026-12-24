import test from "node:test"
import assert from "node:assert/strict"
import {Verification} from "../authoring/sense/verification.js"
import {ReaderRegistry} from "../authoring/sense/structured.js"

function setup(t,n=2){
  const registry=new ReaderRegistry(),owner={id:"session"},x={time:0,workspace:"home",steps:[],log:[]}
  const ctx={workspaceFiles:{scopeOf:async()=>({sessionId:owner.id,workspaceRoot:x.workspace})}}
  const service=new Verification(ctx,registry,()=>x.time)
  t.after(()=>{service.revoke(owner);registry.close()})
  for(let i=0;i<n;i++){
    const name="a"+i,binding={instance:name,version:"v1",context:"daily"}
    const target={key:"private-key",instance:"r1",role:"cell"}
    const intent={operation:"private-op"+i,batch:{id:"private-group",index:i+1,size:n},target,kind:"set",before:"old",wanted:"new",initialRevision:9,epoch:3}
    const step={binding,intent,plan:{...intent,clock:"local"},calls:0,queries:0,seq:0}
    const stamp=(packet,challenge)=>{
      if(!step.plan.streamId)return packet
      const ms=x.time,remoteMs=(step.offset??90000)+ms
      return {...packet,clock:{sentMs:ms,receivedMs:ms,remoteMs,sampleMs:remoteMs},
        evidence:{challenge,sequence:++step.seq,streamId:step.plan.streamId}}
    }
    step.drop=registry.register({name,verification:true,open(){
      x.log.push(name+":open")
      return {binding:step.binding,verification:step.plan,openReadWindow:step.window,
        async read({challenge,text}){
          assert.equal(text,false);step.calls++;x.log.push(name+":read")
          await step.onRead?.(step.calls)
          return stamp({binding:step.binding,owner:3,revision:step.refused?9:10,items:[{...target,state:step.refused?"old":"new"}]},challenge)
        },
        async resolveOperation({challenge}){
          step.queries++;x.log.push(name+":journal");await step.onQuery?.()
          return stamp({...intent,binding:step.binding,challenge,owner:3,revision:10,observed:"new",state:"applied",changes:1,...step.proof},challenge)
        }}
    }})
    x.steps.push(step)
  }
  x.stop=()=>service.revoke(owner)
  x.last=()=>service.lastFailure(owner,"home")
  x.status=()=>service.describe(owner)
  x.call=(raw="verify batch "+registry.names().join(","))=>service.command(raw,owner,"home",AbortSignal.timeout(4000))
  return x
}

const code=expected=>e=>e.code===expected&&!/private|verify adopt|整批已生效/.test(e.message)&&e.message.endsWith("本次核验没有写入或重发操作。")

test("two to four ordered steps share one deadline but independent receipts and clocks",async t=>{
  for(const size of [2,3,4]){
    const x=setup(t,size)
    Object.assign(x.steps[1].plan,{clock:"remote",streamId:"remote"})
    assert.match(await x.call("verify"),/verify batch/)
    const reply=await x.call()
    assert.ok(reply.startsWith(`${size} 项分别取得独立生效回执`));assert.match(reply,/不代表跨应用原子提交/)
    assert.doesNotMatch(reply,/private|verify adopt/);assert.equal(x.steps[1].seq,3)
    for(const s of x.steps){assert.equal(s.calls,2);assert.equal(s.queries,1)}
    assert.equal(x.last(),null);assert.equal(x.status(),"")
  }
})

test("reject incomplete, reordered, mismatched, or repeated work before inspecting records",async t=>{
  for(const alter of [s=>delete s.plan.batch,s=>s.plan.batch.index=1,s=>s.plan.batch.id="other",s=>s.plan.batch.size=3,
    s=>s.plan.operation="private-op0",s=>s.binding.instance="a0"]){
    const x=setup(t);alter(x.steps[1]);await assert.rejects(x.call(),code("binding-mismatch"))
    assert.ok(x.steps.every(s=>!s.calls&&!s.queries))
  }
  const x=setup(t);for(const raw of ["a0","a0,a0","a0,a1,a2,a3,a4","a0, a1","a0,a1 dom"])
    await assert.rejects(x.call("verify batch "+raw),/用法/)
  await assert.rejects(x.call("verify batch a0,absent"),code("verification-unavailable"));assert.deepEqual(x.log,[])
})

test("remote steps must provide ordering, even in a mixed local and remote batch",async t=>{
  const x=setup(t);x.steps[1].plan.clock="remote"
  await assert.rejects(x.call(),code("ordered-evidence"));assert.ok(x.steps.every(s=>!s.calls))
})

test("a shared remote clock requires sequence and calibration continuity between steps",async t=>{
  for(const scenario of ["pass","jump","replay","separate"]){
    const x=setup(t);for(const s of x.steps)Object.assign(s.plan,{clock:"remote",streamId:"same"})
    const second=x.steps[1]
    if(scenario!=="replay")second.seq=3
    if(scenario==="jump"||scenario==="separate")second.offset=95000
    if(scenario==="separate")second.plan.streamId="other"
    if(scenario==="pass"||scenario==="separate")assert.match(await x.call(),/2 项分别取得独立生效回执/)
    else{
      await assert.rejects(x.call(),code(scenario==="jump"?"clock-stale":"ordered-evidence"))
      assert.equal(second.calls,1);assert.equal(second.queries,0)
    }
  }
})

test("no later reads or adoption when a linked journal is unresolved",async t=>{
  for(const state of ["pending","unknown","settled"]){
    const x=setup(t,3);x.steps[1].proof={state,changes:null}
    const reply=await x.call();assert.match(reply,/第 2 项.*整批未确认.*不要重复提交/)
    assert.doesNotMatch(reply,/private|verify adopt/);assert.equal(x.status(),"");assert.equal(x.steps[2].calls,0)
  }
})

test("a receipt has to echo the batch and step, including in a single-source check",async t=>{
  const x=setup(t);x.steps[0].proof={batch:undefined}
  for(const raw of [undefined,"verify api a0"])await assert.rejects(x.call(raw),code("receipt-mismatch"))
  assert.equal(x.steps[1].calls,0)
})

test("aging out an earlier source prevents reporting the batch, not just that member",async t=>{
  const x=setup(t);x.steps[0].onQuery=()=>{x.time+=170};x.steps[1].onQuery=()=>{x.time+=180}
  await assert.rejects(x.call(),code("clock-stale"));assert.deepEqual(x.last(),{code:"clock-stale",stage:"decision"})
})

test("revocation of an earlier reader and stop both interrupt a later blocked receipt",async t=>{
  for(const stop of [false,true]){
    const x=setup(t),started=Promise.withResolvers()
    x.steps[1].onQuery=()=>{started.resolve();return new Promise(()=>{})}
    const wait=assert.rejects(x.call(),code(stop?"cancelled":"source-revoked"))
    await started.promise;if(stop)x.stop();else x.steps[0].drop()
    await wait;assert.equal(x.steps[1].calls,1)
    assert.deepEqual(x.last(),stop?null:{code:"source-revoked",stage:"receipt"})
  }
})

test("batch cleanup and workspace changes never surface application details",async t=>{
  const x=setup(t);let closed=0
  x.steps[0].window=()=>({read(){throw Error("private raw")},close(){closed++;throw Error("private cleanup")}})
  await assert.rejects(x.call(),code("verification-unavailable"));assert.equal(closed,1);assert.equal(x.steps[1].calls,0)
  const y=setup(t);y.steps[1].onRead=i=>{if(i===2)y.workspace="other"}
  await assert.rejects(y.call(),code("binding-mismatch"))
})

test("an explicit refusal stops a batch; it is not surfaced as a verification failure",async t=>{
  const x=setup(t);x.steps[0].refused=true
  x.steps[0].proof={state:"refused",revision:9,observed:"old",changes:0}
  const result=await x.call()
  assert.match(result,/第 1 项.*明确拒绝.*整批未确认/);assert.doesNotMatch(result,/private|verify:/)
  assert.equal(x.steps[1].calls,0);assert.equal(x.last(),null)
})

test("lost member, mismatched receipt and cancelled first scope do not publish a batch",async t=>{
  const x=setup(t);x.steps[1].proof={batch:{id:"private-displaced",index:2,size:2}}
  await assert.rejects(x.call(),code("receipt-mismatch"))
  const y=setup(t);y.steps[0].onQuery=()=>{y.steps[1].drop()}
  await assert.rejects(y.call(),code("source-revoked"));assert.equal(y.steps[1].calls,0)
  const r=setup(t);r.steps[0].onRead=()=>{r.stop()}
  await assert.rejects(r.call(),code("cancelled"));assert.equal(r.last(),null);assert.equal(r.steps[1].calls,0)
})
