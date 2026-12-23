import test from "node:test"
import assert from "node:assert/strict"
import {apply} from "../index.js"
import {makePlanner, decode, isAction} from "../planner.js"
import {launch, bench} from "../bridge.js"

const delta = text=>({type:"text-delta",index:0,text})
const finish = {type:"finish",reason:{kind:"stop"}}
const parse = async parts=>Array.fromAsync(decode(parts,new AbortController().signal))
const agent = {id:"fixture",model:{current:()=>({model:"mock", provider:"offline"})}}
function fixture(stream, attachments) {
  const sent=[]
  const planner=makePlanner({get:key=>key==="llm"?{stream}:attachments},agent,e=>sent.push(e))
  return {...planner,sent}
}
const ask=(id,args={})=>({kind:"ask",mode:"lab",id,text:"测试",...args})

test("action grammar rejects scripts, hidden newlines and arbitrary keys",()=>{
  for(const s of ["press 0","press 100","key ENTER","type hello","point 1000 9","fill 1 a\nb","exec dir","scroll 1 left"]) assert.equal(isAction(s),false,s)
  for(const s of ["press 1","point 0 999","scroll 45 down","fill 1 蓝色","speed 1","track orange"]) assert.equal(isAction(s),true,s)
})
test("fragmented lines emit early; final block does not duplicate commands",async()=>{
  const parts=[delta("tr"),delta("ack green\r\nsay 你"),delta("好"),{type:"block-end",index:0,block:{type:"text",text:"track green\r\nsay 你好"}},finish]
  assert.deepEqual(await parse(parts),["track green","say 你好"])
  await assert.rejects(parse([delta("press 1")]),/disconnected/)
  await assert.rejects(parse([delta("speed 3\n".repeat(7)),finish]),/invalid/)
  await assert.rejects(parse([delta("spe"),{type:"block-end",index:0,block:{type:"text",text:"speed 1"}}]),/revised/)
})
test("barge-in before EOS aborts even if provider keeps yielding",async()=>{
  const gate=Promise.withResolvers(), started=Promise.withResolvers()
  let sig, i=0
  const p=fixture(async function*({signal}) {
    if (++i===1) { sig=signal; yield delta("track green\n");started.resolve();await gate.promise; yield delta("speed 1\n") }
    else yield delta("track orange\n")
    yield finish
  })
  const first=p.receive(ask(2));await started.promise
  assert.deepEqual(p.sent.filter(x=>x.line).map(x=>x.line),["track green"])
  await p.receive({kind:"cut",id:3}); assert.equal(sig.aborted,true)
  await p.receive(ask(4)); gate.resolve();await first;await p.receive(ask(2))
  assert.deepEqual(p.sent.filter(x=>x.line).map(x=>x.line),["track green","track orange","done"])
  assert.equal(i,2)
})
test("single desktop mutation per snapshot; image only when provided",async()=>{
  let calls=0;const payloads=[]
  const p=fixture(async function*(o){payloads.push(o.messages[0].content);yield delta("fill 1 hello\npress 2\n");yield finish},
      {async saveImage(e){calls++;assert.equal(e.mediaType,"image/jpeg");return {attachmentId:"fixture"}}})
  await p.receive(ask(1,{mode:"window"}));await p.receive(ask(3,{mode:"window",jpeg:"/9j/"}))
  assert.deepEqual(p.sent.filter(x=>x.line).map(x=>x.line),["fill 1 hello","fill 1 hello"])
  assert.equal(calls,1); assert.equal(payloads[0].length,1); assert.equal(payloads[1][1].attachment.attachmentId,"fixture")
})
test("cancel during attachment admission does not send a stale model request",async()=>{
  const gate=Promise.withResolvers();let requested=false
  const p=fixture(()=>{requested=true},{saveImage:()=>gate.promise})
  const pending=p.receive(ask(1,{jpeg:"/9j/"}));p.cancel();gate.resolve({});await pending
  assert.equal(requested,false);assert.equal(p.sent.length,0)
})
test("command / tool contract; no capture on load; dispose registrations",async()=>{
  const disposers=[],reg={} ;const group=k=>({register(x){reg[k]=x;return ()=>delete reg[k]}})
  apply({on(){},inject(){},commands:group("cmd"),tools:group("tool"),effect(f){disposers.push(f())}})
  assert.equal(reg.cmd.name,"pulse");assert.equal(reg.tool.name,"pulse_control")
  const state=await reg.cmd.handler({agent,rawInput:"status"})
  assert.equal(state.text,await reg.tool.execute({action:"status"},{agent}))
  assert.equal((await reg.cmd.handler({agent,rawInput:"arm"})).kind,"error")
  await assert.rejects(reg.tool.execute({action:"approve"},{agent}))
  while(disposers.length)await disposers.pop()();assert.deepEqual(reg,{})
})
test("Windows native form handshake, stop and child teardown",{skip:process.platform!=="win32",timeout:33000},async()=>{
  let asked=false;const seen=Promise.withResolvers(), controller=new AbortController()
  const app=await launch("--offline",e=>{ if(asked && e.kind==="state" && e.stage==="stopped") seen.resolve(e) },controller.signal)
  try {
    asked=true;app.send({kind:"stop"})
    const wait=AbortSignal.timeout(3500);wait.addEventListener("abort",()=>seen.reject(Error("no stop receipt")))
    assert.equal((await seen.promise).mic,false)
  } finally {controller.abort();await app.finished}
})

test("ordinary panel gives a recovery path instead of silently accepting sampling",
  {skip:process.platform!=="win32",timeout:33000},async()=>{
    const disposers=[],reg={}
    const register=k=>({register(x){reg[k]=x;return ()=>delete reg[k]}})
    apply({on(){},inject(){},commands:register("cmd"),tools:register("tool"),effect:f=>disposers.push(f())})
    const command=rawInput=>reg.cmd.handler({agent,rawInput})
    try {
      const before=await command("observe")
      assert.equal(before.kind,"error");assert.match(before.text,/pulse servo/)
      const panel=await command("open")
      assert.equal(panel.kind,"success",panel.text)
      for(const name of ["observe","servo","uniform","liquid"]) {
        const result=await command(name)
        assert.equal(result.kind,"error",name)
        assert.match(result.text,/pulse close.*pulse servo.*pulse observe/)
      }
    } finally {while(disposers.length) await disposers.pop()()}
  })
