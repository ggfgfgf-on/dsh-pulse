import test from "node:test"
import assert from "node:assert/strict"
import {installPulse} from "../index.js"
import {deliverySession} from "../authoring/delivery-session.js"
import {launch} from "../bridge.js"

test("delivery is session-owned, cannot accept a path or approve a row over IPC",async t=>{
  const app=Promise.withResolvers(),dispose=[],sent=[],owner={},other={};let on,command,control,starts=0
  const ctx={effect(fn){dispose.push(fn())},on(){},inject(){},commands:{register(def){command=def;return ()=>{}}},
    tools:{register(tool){if(tool.name==="pulse_control")control=tool;return ()=>{}}}}
  installPulse(ctx,async(flag,receive)=>{
    assert.equal(flag,"--dsh-handoff");on=receive;starts++
    return {finished:app.promise,send:m=>{sent.push(m);app.resolve(0)},close:()=>app.resolve(0)}
  })
  t.after(async()=>{app.resolve(0);while(dispose.length)await dispose.pop()?.()})
  const input=(rawInput,agent=owner)=>command.handler({rawInput,agent})
  for(const req of ["handoff approve","handoff source.xlsx","handoff save x.docx"])assert.equal((await input(req)).kind,"error")
  assert.equal(starts,0);assert.match((await input("handoff")).text,/工作簿|xlsx/)
  assert.equal((await input("handoff",other)).kind,"error");assert.equal((await input("open")).kind,"error")
  assert.equal((await input("handoff")).kind,"success");assert.equal(starts,1)
  on({kind:"delivery",stage:"review",chosen:1,rows:2,path:"secret",contents:"private"})
  const message=(await input("status")).text;assert.match(message,/已选 1/);assert.doesNotMatch(message,/secret|private/)
  on({kind:"delivery",stage:"verified"});assert.match((await input("status")).text,/已选 1 项，尚未保存.*相符/)
  on({kind:"delivery",stage:"forget"});assert.match((await input("status")).text,/尚未保存.*删除/)
  on({kind:"delivery",stage:"source-changed",path:"private.xlsx",chosen:1,rows:2})
  const changed=(await input("status")).text;assert.match(changed,/选择已清空/);assert.doesNotMatch(changed,/已选|private|尚未保存/)
  on({kind:"delivery",stage:"idle"});assert.doesNotMatch((await input("status")).text,/已选 1/)
  on({kind:"delivery",stage:"selecting"});assert.match((await input("status")).text,/另一份/)
  on({kind:"delivery",stage:"sources"});assert.match((await input("status")).text,/比较/)
  on({kind:"delivery",stage:"review",rows:2,chosen:1})
  assert.equal(await control.execute({action:"status"},{agent:owner}),message)
  await assert.rejects(control.execute({action:"approve"},{agent:owner}))
  assert.doesNotMatch((await input("stop",other)).text,/退出交接/);assert.deepEqual(sent,[])
  await control.execute({action:"stop"},{agent:owner});assert.deepEqual(sent,[{kind:"stop"}])
  assert.match((await input("status")).text,/没有面板/)
})

test("unloading while delivery compiles prevents a late window",async()=>{
  let signal;const owner={},deferred=Promise.withResolvers()
  const x=deliverySession(async(mode,_,life)=>{signal=life;await deferred.promise;life.throwIfAborted()})
  const started=x.open(owner);assert.equal(x.busy,true);const cleanup=x.dispose()
  assert.equal(signal.aborted,true);deferred.resolve();await assert.rejects(started);await cleanup;assert.equal(x.busy,false)
})

test("real native delivery starts idle and stops without selecting or writing",{skip:process.platform!=="win32",timeout:26000},async()=>{
  const events=[];const app=await launch("--dsh-handoff",m=>events.push(m),AbortSignal.timeout(16000))
  try{
    assert.equal(events[0].kind,"ready");app.send({kind:"save",path:"ignored.docx"});app.send({kind:"stop"})
    assert.equal(await app.finished,0);assert.deepEqual(events.map(x=>x.kind),["ready"])
  }finally{app.close();await app.finished}
})
