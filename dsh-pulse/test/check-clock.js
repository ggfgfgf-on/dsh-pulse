import {compile} from "../bridge.js"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {readFileSync} from "node:fs"
import {clockLink} from "../servo.js"
import assert from "node:assert/strict"
const model=JSON.parse(readFileSync(new URL("../servo-model.json",import.meta.url),"utf8"))
const {exe,clear}=await compile("--clock-check")
async function run(mode){
  const p=spawn(exe,[],{windowsHide:true,stdio:["pipe","pipe","inherit"]}),done=new Promise(res=>p.once("close",res))
  const timer=setTimeout(()=>p.kill(),9000)
  let frames=0, replies=0, applied=[],time=[],requests=[]
  const link=clockLink(mode,model[mode],m=>{
    replies++;requests.push(m.interval);p.stdin.write(JSON.stringify(m)+"\n")
  })
  const reader=createInterface({input:p.stdout})
  try{
    for await(const line of reader){
      const m=JSON.parse(line.replace(/^\uFEFF/,""));
      if(m.kind==="observe"){frames++;time.push(m.ms)}
      if(m.kind==="applied-period")applied.push(m.interval)
      if(m.kind==="ask"||m.mic)throw Error("unexpected data source")
      link.receive(m)
    }
    assert.equal(await done,0);assert.ok(frames>=10);assert.equal(frames,replies);assert.ok(applied.length>=10)
    if(mode!=="fixed80")assert.ok(new Set(applied).size>1)
    return {mode,frames,replies,applied:applied.length,minRequest:Math.min(...applied),maxRequest:Math.max(...applied),meanActualMs:+((time.at(-1)-time[0])/(frames-1)).toFixed(2)}
  }finally{clearTimeout(timer);if(p.exitCode===null)p.kill();await done}
}
try {const results=[];for(const name of ["fixed80","adaptive","liquid"]) results.push(await run(name));console.log(JSON.stringify(results,null,2))}
finally{await clear()}
