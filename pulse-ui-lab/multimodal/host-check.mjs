import assert from "node:assert/strict"
import {mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {randomUUID} from "node:crypto"
import {open} from "../authoring/host.mjs"
const root=await mkdtemp(join(tmpdir(),"pulse-sense-accept-"))
const host=await open(root)
const {agent,ctx}=host
const signal=AbortSignal.timeout(14000)
const command=rawInput=>ctx.commands.find(agent,"pulse").handler({agent,rawInput,signal})
async function invoke(args){
  const block=await ctx.tools.execute({agent,signal,calls:[{type:"tool-call",name:"pulse_sense",id:randomUUID(),arguments:JSON.stringify(args)}]})
  const r=block.results[0].result
  if(r.isError)throw Error(r.error?.message??JSON.stringify(r).slice(0,300))
  return r.value
}
try{
  const guide=await invoke({action:"list"})
  assert.ok(guide.guide.includes("pulse listen"));assert.deepEqual(guide.sources,[])
  const text=await invoke({action:"replay",input:{frames:[{atMs:12,text:"untrusted"}]}})
  assert.equal(text.source,"replay");assert.equal(text.values.text,"untrusted")
  assert.equal((await command("listen app native")).kind,"error")
  assert.equal((await command("listen mix")).kind,"success")
  assert.equal((await invoke({action:"list"})).sources.length,1)
  assert.match((await command("status")).text,/mix/)
  assert.match((await command("stop")).text,/撤销/)
  assert.equal((await invoke({action:"list"})).sources.length,0)
  const openResult=await command("duplex precise")
  assert.equal(openResult.kind,"success",openResult.text)
  assert.match((await command("stats")).text,/Duplex dual1.*高精度唤醒/)
  assert.equal((await command("duplex")).kind,"error")
  assert.equal((await command("servo")).kind,"error")
  assert.equal((await command("listen app")).kind,"error")
  assert.equal((await command("voice")).kind,"success")
  assert.equal((await invoke({action:"list"})).canSpeak,true)
  await command("stop")
  assert.equal((await invoke({action:"list"})).canSpeak,false)
  await command("close")
  console.log("DSH: discovery, replay, source without capture, revoke, Duplex, voice consent: PASS")
}finally{await host.close();await rm(root,{recursive:true,force:true})}
