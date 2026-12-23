import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {makeSightPlanner} from "../visual/host.js"
import {apply} from "../index.js"
import {assess} from "../visual/score.js"

const sight=id=>({kind:"sight",id,text:"定位圆环",jpeg:"/9j/2Q=="})
const end={type:"finish",reason:{kind:"stop"}}
const chunk=text=>({type:"text-delta",index:0,text})
function fake(stream,saveImage=async()=>({attachmentId:"picture"})){
  const sent=[]
  const services={llm:{stream},attachments:{saveImage}}
  const p=makeSightPlanner({get:name=>services[name]},
    {id:"session",model:{current:()=>({model:"test",provider:"offline"})}},m=>sent.push(m))
  return {...p,sent}
}

test("image sharing is one-shot and does not carry UIA rows or history",async()=>{
  let saves=0
  const p=fake(async function*({messages}){
    assert.deepEqual(messages,[{role:"user",content:[{type:"text",text:JSON.stringify({target:"定位圆环"})},
      {type:"image",attachment:{attachmentId:"picture"}}]}])
    yield chunk("box 1 2 ");yield chunk("900 991\n");assert.equal(p.sent.length,0);yield end
  },async()=>{saves++;return {attachmentId:"picture"}})
  await p.receive({kind:"ask",id:1,text:"unrelated"})
  await p.receive({...sight(2),history:"private",controls:["secret"]});await p.receive(sight(2))
  assert.equal(saves,1)
  assert.deepEqual(p.sent,[{kind:"candidate",id:2,left:1,top:2,right:900,bottom:991}])
})

test("actions, ambiguity, bad coordinates and incomplete or revised boxes cannot publish",async()=>{
  for(const stream of [
    ...["press 1","point 10 32","scroll 1 up","pause","box 5 3 5 20","box 12 10 8 17",
      "box -1 2 3 4","box 1 2 300 1000","box 1 2 3 4\nbox 2 3 4 5","box 1 2 3 4\npress 3"].map(s=>[chunk(s),end]),
    [chunk("box 1 2 3 4\n")],[chunk("box 1 2 3 4"),{type:"tool-call-delta"},end],
    [chunk("box 1 2 3 4"),{type:"block-end",index:0,block:{type:"text",text:"pause"}},end]
  ]){
    const p=fake(()=>stream);await p.receive(sight(1));assert.deepEqual(p.sent,[{kind:"pause",id:1}])
  }
})

test("stop during upload and late replies cannot cross generations",async()=>{
  const saved=Promise.withResolvers();let calls=0
  const first=fake(()=>{calls++;return []},()=>saved.promise)
  const pending=first.receive(sight(1));await first.receive({kind:"cut",id:2});saved.resolve({})
  await pending;assert.equal(calls,0);assert.deepEqual(first.sent,[])
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const second=fake(async function*(){started.resolve();await release.promise;yield chunk("box 1 2 3 4");yield end})
  const old=second.receive(sight(4));await started.promise;second.cancel();release.resolve();await old
  assert.deepEqual(second.sent,[])
})

test("visual command opens only the separate panel; a mode switch is explicit",
  {skip:process.platform!=="win32",timeout:30000},async()=>{
  const dispose=[],reg={}
  const register=k=>({register:def=>{reg[k]=def;return ()=>delete reg[k]}})
  apply({on(){},inject(){},commands:register("cmd"),tools:register("tool"),effect:f=>dispose.push(f())})
  const agent={id:"local"}
  const command=rawInput=>reg.cmd.handler({agent,rawInput})
  try {
    const opened=await command("vision")
    assert.equal(opened.kind,"success",opened.text);assert.match(opened.text,/纯视觉/)
    assert.match((await command("open")).text,/pulse close/)
    assert.match((await command("stop")).text,/停止/)
  } finally {while(dispose.length)await dispose.pop()()}
})

test("pixel-only evidence: corrupt positions, stale results, actions or extra control data fail",()=>{
  const events=JSON.parse(readFileSync(new URL("../results/canvas-v3/events.json",import.meta.url)))
  const run=rows=>assess(rows,180)
  const base=run(events)
  assert.deepEqual([base.first,base.moves,base.safeStops,base.unexpectedMarkers,base.notObserved,base.failures.length],
    [180,360,180,0,0,0])
  const altered=(point,change)=>{
    const copy=structuredClone(events), row=copy.find(e=>e.kind==="result"&&e.point===point)
    change(row);assert.equal(run(copy).failures.length,1)
  }
  altered("move",r=>r.x=52);altered("duplicate",r=>r.live=true)
  altered("stale",r=>r.stage="tracking");altered("blank",r=>r.w=2)
  for(const key of ["inputs","children"]){
    const copy=structuredClone(events);copy[1][key]=copy[4][key]=1
    assert.throws(()=>run(copy),assert.AssertionError)
  }
  assert.throws(()=>run(events.slice(0,-2)))
})

test("visual worker is independent of UIA, OCR calls and pointer dispatch",()=>{
  const read=file=>readFileSync(new URL("../visual/"+file,import.meta.url),"utf8")
  for(const f of ["Anchor.cs","Sight.cs","SightWindow.cs","SightFrame.cs","compile.js","track.py"])
    assert.doesNotMatch(read(f),/UIAutomation|Windows[.]Automation|AutomationElement|SendInput|SetCursorPos|mouse_event|SendKeys|[.]Commit[(]/)
  assert.doesNotMatch(read("track.py"),/tesseract|ocr|scene|seed/i)
  assert.doesNotMatch(read("Anchor.cs"),/OcrEngine|[.]Find[(]/)
  assert.ok(JSON.parse(read("../package.json")).files.includes("visual"))
})
