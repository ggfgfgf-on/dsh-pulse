import assert from "node:assert/strict"
import {spawn} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {compile} from "../bridge.js"
import {windowSession,verifiedTap} from "dsh-pulse/sdk"

// Opt-in integration check, never part of unattended Node tests.
if(process.argv[2]!=="--fixture")throw Error("Use --fixture to operate only the new test window")
const owner=new AbortController(),signal=AbortSignal.any([owner.signal,AbortSignal.timeout(35000)])
const {exe,clear}=await compile("--window-session-check")
const receiver=spawn(exe,[],{stdio:["pipe","pipe","inherit"]})
const closed=once(receiver,"close"),output=createInterface({input:receiver.stdout}),events=[]
receiver.stdin.on("error",()=>{})
let session
try{
  const first=once(output,"line",{signal})
  output.on("line",v=>{if(v.includes(":"))events.push(v)})
  const hwnd=Number((await first)[0]);assert.ok(hwnd>0)
  console.log("fixture ready",receiver.pid,hwnd)
  assert.equal((await once(output,"line",{signal}))[0],"focused")
  const region=[90,150,490,650],effects=[{action:"move",region},{action:"tap",region,hold:60}]
  const basic=[{action:"tap",region,hold:60}]
  const opts={pid:receiver.pid,hwnd,width:360,height:210,leaseMs:26000,signal,limit:3,
    check:()=>receiver.exitCode===null&&!receiver.killed,
    approve:p=>p.stages.length===1&&p.limit===p.stages[0].effects.length&&[1,2].includes(p.limit)&&
      p.stages[0].effects.every((e,i)=>e.action===(p.limit===1?basic:effects)[i].action&&e.hold===((p.limit===1?basic:effects)[i].hold??0)&&e.region.join()===region.join())}
  session=await windowSession(opts)
  await assert.rejects(windowSession(opts),/already in use/)
  const completed=({pixels,width})=>pixels[4*(width*80+260)+1]>240
  const steps=verifiedTap({hold:60,idleMs:2000,locate:()=>({x:80,y:75}),
    ready:({pixels,width})=>pixels[4*(width*70+86)+1]>195,confirm:completed})
  const r=await session.runStage({name:"Window receipt",steps,effects,verifyOutcome:completed,ms:6000,tick:12,maxAgeMs:230,reserveMs:22})
  console.log(JSON.stringify({level:r.level,reason:r.reason,feedback:r.seen,applied:r.applied,timing:r.timing,events,tail:r.tail}))
  assert.equal(r.level,"effect-confirmed");assert.equal(r.businessConfirmed,false)
  assert.deepEqual(events,["down:1:0","up:1:1"])
  const direct=await session.runStage({name:"direct",steps:[{locate:()=>({action:"tap",x:90,y:70,hold:60}),
    confirm:()=>events.includes("up:2:2"),idleMs:1500}],effects:basic,ms:3000,maxAgeMs:220})
  console.log(JSON.stringify({direct:direct.level,events}))
  assert.equal(direct.level,"steps-confirmed");assert.equal(direct.effectConfirmed,false)
  assert.deepEqual(events.slice(2),["down:2:1","up:2:2"])
  const again=await session.runStage({name:"exhausted",steps,effects,ms:1500})
  assert.equal(again.reason,"declined");assert.equal(events.length,4)
}finally{
  owner.abort();await session?.close();receiver.stdin.end("close\n")
  const timeout=setTimeout(()=>receiver.kill(),2000);await closed;clearTimeout(timeout);await clear()
}
