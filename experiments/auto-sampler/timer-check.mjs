import {compile} from "../../bridge.js"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {once} from "node:events"
import assert from "node:assert/strict"

const {exe,clear}=await compile("--clock-check")
const p=spawn(exe,["model-fallback"],{windowsHide:true,stdio:["pipe","pipe","inherit"]})
const done=once(p,"close"),timer=setTimeout(()=>p.kill(),10000)
const input=createInterface({input:p.stdout})
try{
  let frames=0,fallback=0,confirmed=0
  for await(const line of input){
    const m=JSON.parse(line.trim())
    assert.ok(m.kind!=="ask"&&!m.mic&&!m.modelRgb)
    if(m.kind==="state"&&m.stage==="timer-fallback")fallback++
    if(m.kind==="applied-period"){assert.equal(m.interval,80);confirmed++}
    if(m.kind!=="observe")continue
    assert.equal(m.precise,false);frames++
    p.stdin.write(JSON.stringify({kind:"period",id:m.id,seq:m.seq,interval:80})+"\n")
  }
  assert.equal((await done)[0],0);assert.equal(fallback,1);assert.ok(confirmed>=12&&confirmed<=frames)
  console.log(JSON.stringify({fallback,frames,confirmed}))
}finally{
  clearTimeout(timer);input.close();if(p.exitCode===null)p.kill();await done;await clear()
}
