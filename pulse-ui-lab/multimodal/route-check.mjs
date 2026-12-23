import assert from "node:assert/strict"
import {mkdtemp,rm} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {open} from "../authoring/host.mjs"
import {registerChatAudio} from "../../dsh-pulse/authoring/sense/chat-audio.js"
import {AudioRoutes} from "../../dsh-pulse/authoring/sense/classify.js"
const root=await mkdtemp(join(tmpdir(),"pulse03-audio-route-"))
const host=await open(root)
const config={provider:"fixture",model:"local-audio"}
const agent=host.agent;agent.model={current:()=>config}
let sent=0
const client={chat:{completions:{async create(body,{signal}){
  signal.throwIfAborted();assert.equal(body.model,config.model)
  const input=body.messages[1].content[0]
  assert.equal(input.type,"input_audio")
  const wav=Buffer.from(input.input_audio.data,"base64")
  assert.equal(wav.toString("ascii",0,4),"RIFF");assert.equal(wav.readUInt32LE(24),16000)
  assert.equal(wav.readUInt32LE(40),32000);assert.equal(wav.readInt16LE(44),2048);sent++
  return {choices:[{message:{content:"fixture only"}}]}
}}}}
try{
  const def=host.ctx.tools.get("pulse_sense",agent)
  const list=()=>def.execute({action:"list"},{agent,signal:AbortSignal.timeout(1500)})
  assert.equal((await list()).nativeAudio,false)
  const remove=registerChatAudio(host.ctx,{...config,client})
  assert.equal((await list()).nativeAudio,true)
  remove();assert.equal((await list()).nativeAudio,false)
  const routes=new AudioRoutes(),ctx={get:()=>({registerAudio:o=>routes.register(o)})}
  registerChatAudio(ctx,{...config,client})
  const track={pcm(){const b=Buffer.alloc(32000);b.writeInt16LE(2048);return b}}
  const answer=await routes.run(routes.current(agent),agent,track,AbortSignal.timeout(1500))
  assert.deepEqual(answer,{role:"evidence",text:"fixture only"});assert.equal(sent,1)
  console.log("Host registration, model routing, 16 kHz WAV request and unregistration: PASS (mock SDK)")
}finally{await host.close();await rm(root,{recursive:true,force:true})}
