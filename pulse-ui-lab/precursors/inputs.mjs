import {readFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
export const file=path=>new URL(path,import.meta.url)
export const hash=bytes=>createHash("sha256").update(bytes).digest("hex")
export const load=async path=>JSON.parse(await readFile(file(path),"utf8"))
export async function sync(split){
  const meta=await load("../../pulse-sync/data/splits.json")
  const bytes=await readFile(file(`../../pulse-sync/data/${split}.json.gz`))
  assert.equal(hash(bytes),meta[split].sha)
  const batches=JSON.parse(gunzipSync(bytes))
  assert.equal(batches.length,meta[split].groups)
  return batches
}
const sources=["PROTOCOL.zh.md","DESIGN.zh.md","Signals.cs","policy.mjs","inputs.mjs","capture.mjs","archive.mjs",
  "../p0/FrameProbe.cs","../../pulse-sync/data/splits.json",
  ...["servo.js","servo-model.json","native/Window.cs","native/Servo.cs","native/Vision.cs",
    "authoring/sense/native.js","authoring/sense/duplex.js","authoring/sense/dual1.json","authoring/sense/dual1.f32"].map(n=>"../../dsh-pulse/"+n)]
export const fingerprints=async()=>Object.fromEntries(await Promise.all(sources.map(async p=>[p,hash(await readFile(file(p)))])))
export function prefix(row){
  let value=""
  for(const [at,chunk] of row.chunks){
    value+=chunk
    if(/^[a-z]+ [0-9]$/.test(value.trim()))return {at,value:value.trim()+"\n"}
  }
  throw Error("Incomplete text prefix")
}
export async function makePlan(mode){
  const input=mode==="repeat"?"validation":"train"
  const raw=(await sync(input)).flatMap(b=>b.rows)
  const voices=raw.map(row=>{
    const i=row.voice.findIndex(v=>v[7]>.018)
    assert.ok(i>=0);return row.voice.slice(i,i+8)
  })
  let rng={pilot:89021,main:5239081,repeat:7835107}[mode]
  if(!rng)throw Error("Unknown trial phase")
  const draw=n=>{rng=(Math.imul(1664525,rng)+1013904223)>>>0;return (rng>>>3)%n}
  const span=mode==="repeat"?32:8
  const rows=Array.from({length:mode==="pilot"?16:128},(_,i)=>({
    seed:-1-draw(100000000),view:i%2,hint:((i>>1)%2)*2,condition:(i>>2)%4,first:draw(8),
    jitter:[draw(2*span+1)-span,draw(2*span+1)-span],shift:[160+draw(49),160+draw(49)],
    pulses:Array.from({length:2},()=>({line:prefix(raw[draw(raw.length)]).value,voice:voices[draw(voices.length)]}))
  }))
  for(let i=rows.length-1;i>0;i--){const j=draw(i+1);[rows[i],rows[j]]=[rows[j],rows[i]]}
  return rows
}
