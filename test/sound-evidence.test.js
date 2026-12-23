import test from "node:test"
import assert from "node:assert/strict"
import {Senses} from "../authoring/sense/hub.js"
import {Observations} from "../authoring/streams.js"

function fixture(t){
  const f=new Observations(),s=new Senses(f);t.after(async()=>{await s.close();f.close()})
  return frames=>s.invoke({action:"replay",input:{frames}},{id:"fixture"},"local",AbortSignal.timeout(5000))
}
const pcm=Buffer.alloc(1024).toString("base64")
test("only aligned mono reference replay is supported; no raw data is published",async t=>{
  const replay=fixture(t),clip={origin:"mic",atMs:0,pcm16:pcm,reference16:pcm}
  for(const bad of [{origin:"app"},{origin:"mix"},{stereo:true},{reference16:"AAAA"},{pcm16:undefined}])await assert.rejects(replay([{...clip,...bad}]))
  const sample=await replay([clip])
  assert.equal(sample.echo.overlapCandidate,null);assert.equal(sample.echo.command,false)
  assert.equal(sample.audioHistory.quality.signal,"weak");assert.equal(sample.audioHistory.direction,null)
  assert.ok(!JSON.stringify(sample).includes(pcm.slice(0,50)))
})
test("two onsets near one label cannot be treated as one unique audio event",async t=>{
  const replay=fixture(t),sound=Buffer.alloc(6400)
  for(let i=0;i<3200;i++)if(i<600||i>2300)sound.writeInt16LE(Math.round(5000*Math.sin(i*.4)),i*2)
  const r=await replay([{atMs:0,origin:"app",pcm16:sound.toString("base64")},{atMs:107,text:"changed"}])
  assert.deepEqual(r.pairs,[]);assert.deepEqual(r.ambiguous,[{channel:"text",candidates:2}])
})
