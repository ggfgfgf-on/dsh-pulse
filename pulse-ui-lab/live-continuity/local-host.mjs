import {open} from "../authoring/host.mjs"
import {mkdtemp,readFile,rm} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
// The input is the fixed, locally generated test word from onsets.py.
const clip=await new Promise((ok,bad)=>{const a=[];process.stdin.on("data",d=>a.push(d));process.stdin.on("end",()=>ok(Buffer.concat(a)));process.stdin.on("error",bad)})
assert.equal(clip.length,96000)
const expected=JSON.parse(await readFile("localized.json")).rows.find(r=>r.word===0&&r.rate===3&&r.snr===6)
const temp=await mkdtemp(join(tmpdir(),"pulse-clip23-"))
const host=await open(temp,"fixture:synthetic-voice"),{ctx,agent}=host
const run=input=>ctx.tools.get("pulse_sense",agent).execute({action:"replay",input,tags:true},{agent,signal:AbortSignal.timeout(13000)})
const frames=Array.from({length:3},(_,i)=>({atMs:i*1000,origin:"app",pcm16:clip.subarray(i*32000,(i+1)*32000).toString("base64")}))
try{
  const plain=await run({frames}),rich=await run({frames,voiceHint:true})
  const {voiceHint,...original}=rich.tags;assert.deepEqual(plain.tags,original)
  const both=await run({frames,voiceHint:true,enhance:true}),{enhanced,comparison,...rest}=both.tags.voiceHint
  assert.deepEqual(rest,voiceHint);assert.equal(enhanced.command,false);assert.equal(enhanced.verified,false)
  const a=voiceHint.activity;assert.ok(!a.command&&!a.verified)
  const annotated=await run({frames,voiceHint:true,enhance:true,vad:true})
  const {vad,...other}=annotated.tags.voiceHint;assert.deepEqual(other,both.tags.voiceHint)
  assert.ok(vad.available&&!vad.verified&&!vad.command);assert.deepEqual(vad.segments,expected.segments);assert.deepEqual(vad.localized,expected.short)
  assert.deepEqual(enhanced.refined.length?enhanced.refined:enhanced.segments,expected.filtered)
  assert.deepEqual(a.segments,expected.coarse);assert.deepEqual(a.refined,expected.intervals)
  assert.ok(!JSON.stringify(rich).includes(frames[0].pcm16.slice(256,384)))
  const filtered=await run({frames,voiceHint:true,enhance:true,vad:true,steady:true})
  const {steady,...prior}=filtered.tags.voiceHint;assert.deepEqual(prior,annotated.tags.voiceHint)
  assert.deepEqual(steady.segments,expected.steady);assert.deepEqual(steady.localized,expected.limited)
  assert.ok(steady.available&&!steady.verified&&!steady.command);assert.ok(!JSON.stringify(filtered).includes(frames[0].pcm16.slice(256,384)))
  await assert.rejects(run({frames,voiceHint:true,steady:true}),/vad/)
  console.log(JSON.stringify({vad:vad.segments,localized:vad.localized,steady:steady.segments,limited:steady.localized,originalPreserved:true,command:false}))
}finally{clip.fill(0);frames.length=0;await host.close();await rm(temp,{recursive:true,force:true,maxRetries:3})}
