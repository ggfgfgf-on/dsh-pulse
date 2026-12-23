// The renderer is the test panel itself. No microphone or system mix is opened.
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {setTimeout as wait} from "node:timers/promises"
import {promisify} from "node:util"
import {execFile} from "node:child_process"
import {compile} from "../../dsh-pulse/bridge.js"
import {Native,capture} from "../../dsh-pulse/authoring/sense/native.js"
import {AudioTrack} from "../../dsh-pulse/authoring/sense/acoustics.js"
import {PanelBus} from "../../dsh-pulse/authoring/sense/live.js"
import assert from "node:assert/strict"

const panel=await compile(),native=new Native(),bus=new PanelBus(),track=new AudioTrack()
const child=spawn(panel.exe,["--dsh"],{windowsHide:true,timeout:12000})
const ready=Promise.withResolvers(),closed=Promise.withResolvers(),stopped=Promise.withResolvers()
const markers=[],lines=createInterface({input:child.stdout})
child.stderr.resume();child.stdin.on("error",()=>{})
child.on("close",()=>{closed.resolve();lines.close()})
const send=m=>child.stdin.write(JSON.stringify(m)+"\n")
lines.on("line",line=>{
  const m=JSON.parse(line);bus.event(m)
  if(m.kind==="ready")ready.resolve()
  if(m.kind==="state"){assert.equal(m.mic,false);markers.push(m.stage);if(m.stage==="stopped"&&markers.includes("speaking"))stopped.resolve()}
  if(m.kind==="ask")throw Error("Self-triggered model request")
})
const deadline=AbortSignal.timeout(9500)
const expire=new Promise((_,reject)=>deadline.addEventListener("abort",()=>reject(Error("timeout"))))
let captureJob
try {
  await Promise.race([ready.promise,expire])
  const exe=await native.build()
  const stamp=await promisify(execFile)("powershell.exe",["-NoProfile","-NonInteractive","-Command",
    `(Get-Process -Id ${child.pid}).StartTime.ToUniversalTime().Ticks`],{windowsHide:true,timeout:3000})
  const device={kind:"app",pid:child.pid,birth:stamp.stdout.trim()}
  const error=Promise.withResolvers()
  captureJob=capture(exe,device,packet=>track.packet(packet),error.reject)
  await Promise.race([captureJob.ready,error.promise,expire])
  await bus.speak({app:{send}},"语音测试，语音测试，语音测试。",deadline)
  await Promise.race([wait(650),error.promise,expire])
  send({kind:"stop"});await Promise.race([stopped.promise,error.promise,expire])
  assert.ok(track.events.length>0);assert.ok(!markers.includes("speech-error"))
  console.log({speech:markers.includes("speaking"),events:track.events.length,stopped:true,mic:false})
}finally{
  await captureJob?.stop();track.close();child.kill();await closed.promise;await native.close();await panel.clear()
}
