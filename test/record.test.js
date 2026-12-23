import test from "node:test"
import assert from "node:assert/strict"
import {spawn} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {compile} from "../bridge.js"
import {makePlanner} from "../planner.js"

const delta = text => ({type:"text-delta", index:0, text})
const finish = {type:"finish", reason:{kind:"stop"}}
const mock = (stream, send) => makePlanner({get:name=>name==="llm" ? {stream} : undefined},
  {id:"fixture",model:{current:()=>({provider:"mock",model:"local"})}}, send, 4000, "rule")
const ask = id => ({kind:"ask", id, mode:"record-preview", identityPolicy:"preview-only-unique",
  text:"核对所选记录", identityEvidence:{state:"unique",reference:"R"+id,operation:"press"}})

test("read-only planner sends only the allowed projection and waits for a complete reply", async()=>{
  const sent=[], payloads=[]
  const p=mock(async function*(options){
    payloads.push(options.messages[0].content)
    yield delta("review "); yield delta("R18\n")
    assert.deepEqual(sent,[])
    yield finish
  },m=>sent.push(m))
  await p.receive({kind:"cut",id:17}); await p.receive(ask(17))
  const msg=ask(18)
  await p.receive({...msg,controls:["private"],jpeg:"secret",history:"private",
                   identityEvidence:{...msg.identityEvidence,recordKey:"private"}})
  assert.deepEqual(sent,[{kind:"identity-review", id:18, reference:"R18"}])
  assert.equal(payloads.length,1); assert.equal(payloads[0].length,1)
  assert.deepEqual(JSON.parse(payloads[0][0].text),
    {goal:msg.text,mode:msg.mode,controlEvidence:msg.identityEvidence})
})

test("missing or inconsistent evidence cannot fall through to the ordinary planner",async()=>{
  const sent=[];let calls=0
  const p=mock(()=>{calls++;return [delta("press 1"),finish]},m=>sent.push(m))
  const inputs=[{mode:"window"},{identityPolicy:"normal"},{identityEvidence:null},
    ...[{state:"ambiguous"},{state:"missing"},{state:"incomplete"},{state:"stale"},
        {operation:"scroll"},{reference:"R0"}].map(change=>({change}))]
  for (const [i,{change,...args}] of inputs.entries()){
    const msg=ask(i+1);Object.assign(msg.identityEvidence,change)
    await p.receive({...msg,...args})
    assert.deepEqual(sent.at(-1),{kind:"identity-pause",id:i+1})
  }
  assert.equal(calls,0);assert.equal(sent.length,inputs.length)
})

test("model actions, mixed replies, stale references and interrupted streams only pause",async()=>{
  const invalid=[...["pause","review R2","press 1","fill 1 X","scroll 1 up","point 3 5",
    "refresh","done","review R1\npress 1","review R1\nreview R1"].map(text=>[delta(text),finish]),
    [delta("review R1\n")],[delta("review R1"),{type:"tool-call-delta"},finish],
    [delta("review R1"),{type:"block-end",index:0,block:{type:"text",text:"pause"}},finish]]
  for(const chunks of invalid){
    const sent=[];await mock(()=>chunks,m=>sent.push(m)).receive(ask(1))
    assert.deepEqual(sent,[{kind:"identity-pause",id:1}])
  }
})

test("stop suppresses late identity review",async()=>{
  const ready=Promise.withResolvers(), gate=Promise.withResolvers(), sent=[]
  const planner=mock(async function*(){ready.resolve();await gate.promise;yield delta("review R1");yield finish},
    m=>sent.push(m))
  const pending=planner.receive(ask(1)); await ready.promise
  await planner.receive({kind:"cut",id:2});gate.resolve();await pending
  assert.deepEqual(sent,[])
})

test("Windows UIA: panel → mock planner → fresh record check, never an approval",
  {skip:process.platform!=="win32",timeout:45000}, async()=>{
  const {exe,clear}=await compile("--record-check")
  try {
    const child=spawn(exe,[],{windowsHide:true,timeout:22000})
    let errors="", result
    child.stderr.on("data",chunk=>{errors+=chunk})
    child.stdin.on("error",e=>{errors+=e.message})
    const closed=once(child,"close")
    const packets=[], requests=[], answers=[], gates=new Map(), jobs=[]
    const planner=mock(async function*({messages}) {
      const evidence=JSON.parse(messages[0].content[0].text).controlEvidence
      const unsafeReply=await gates.get(evidence.reference).promise
      yield delta(unsafeReply?"press 1":"review "+evidence.reference);yield finish
    },answer=>{
      answers.push(answer)
      child.stdin.write(JSON.stringify(answer)+"\n")
    })
    try {
      for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
        const msg=JSON.parse(line);packets.push(msg)
        if(msg.kind==="ask"){
          requests.push(msg); gates.set("R"+msg.id,Promise.withResolvers())
        } else if(msg.kind==="release") gates.get("R"+msg.id).resolve(msg.unsafeReply)
        else if(msg.kind==="record-check") result=msg
        if(msg.kind==="ask" || msg.kind==="cut") jobs.push(planner.receive(msg))
      }
    } finally {
      planner.cancel();for(const gate of gates.values())gate.resolve()
      if(child.exitCode===null && !child.killed)child.stdin.end()
      await Promise.all(jobs)
    }
    const [code]=await closed
    assert.equal(code,0,errors || JSON.stringify(packets.slice(-6)))
    assert.ok(result);assert.equal(requests.length,12)
    assert.equal(answers.filter(m=>m.kind==="identity-review").length,8)
    assert.equal(answers.filter(m=>m.kind==="identity-pause").length,1)
    assert.equal(answers.length,9)
    assert.ok(!packets.some(m=>["review","applying","applied"].includes(m.stage)))
    assert.doesNotMatch(JSON.stringify(requests),/private|jpeg|controls|history|dsh[.]record/i)
    assert.deepEqual(result.blocked,["header","missing","invalid","duplicate","truncated","oversized",
      "countMismatch","expired","reply-reuse","reply-version","reply-replace","reply-duplicate",
      "reply-truncated","reply-missing","reply-expired","reply-unsafe"])
  } finally {await clear()}
})
