import {Senses} from "../../dsh-pulse/authoring/sense/hub.js"
import {Observations} from "../../dsh-pulse/authoring/streams.js"
import {AudioTrack} from "../../dsh-pulse/authoring/sense/acoustics.js"
import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"

const feeds=new Observations(),senses=new Senses(feeds),agent={id:"sound-offline"}
const replay=(frames,options={})=>senses.invoke({action:"replay",input:{frames,...options}},agent,"synthetic",AbortSignal.timeout(5000))
function pcm(size,sample,channels=1){
  const dst=Buffer.alloc(size*channels*2)
  for(let i=0;i<size;i++)for(let k=0;k<channels;k++)dst.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(sample(i,k)*32768))),2*(i*channels+k))
  return dst.toString("base64")
}
const info={echo:[],stereo:[],pitch:[],overlap:0,falseOverlap:0,ambiguous:0,single:0,expired:0}
function noise(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2147483648-1}}
const mic=(pcm16,fields={})=>({atMs:0,origin:"mic",pcm16,...fields})
const tone=(i,hz)=>Math.sin(i*2*Math.PI*hz/16000)
const verify=x=>assert.ok(!JSON.stringify(x).match(/pcm16|reference16|rawSamples/))
try{
  const repeat=24
  for(let n=0;n<repeat;n++){
    const rng=noise(150031+n*103),delay=13+n*6
    const ref=Float64Array.from({length:15520},()=>rng()*.22)
    const reference16=pcm(ref.length,i=>ref[i])
    const echo=i=>.61*(ref[i-delay]??0)+.17*(ref[i-delay-24]??0)
    for(const overlap of [false,true]){
      const record=pcm(ref.length,i=>echo(i)+rng()*.0004+(overlap&&i>8000&&i<12500?.11*tone(i,150+n*4):0))
      const result=await replay([mic(record,{reference16})]);verify(result);assert.equal(result.echo.command,false)
      if(overlap)info.overlap+=Number(result.echo.overlapCandidate===true)
      else{info.echo.push(result.echo.residualReductionDb);info.falseOverlap+=Number(result.echo.overlapCandidate===true)}
    }
    const lag=(n%7)-3,raw=Float64Array.from({length:4100},()=>rng()*.15)
    const stereo=pcm(4096,(i,k)=>raw[i+2-(k?lag:0)]??0,2)
    const bearing=await replay([mic(stereo,{stereo:true})],{spacingMm:100})
    const predicted=bearing.audioHistory.direction.degrees
    info.stereo.push(predicted===null?null:Math.abs(predicted+Math.asin(lag*343/1600)*180/Math.PI))
    const hz=[125,160,200,250,320][n%5]
    const phrase=pcm(6400,i=>i>=2048&&i<3328?0:.12*tone(i,hz))
    const p=await replay([mic(phrase)]);const summary=p.audioHistory.prosody
    assert.equal(p.audioHistory.direction,null);assert.equal(summary.pausesMs.length,1);assert.equal(summary.pausesMs[0],80)
    info.pitch.push(Math.abs(hz-summary.pitchMedianHz))
    const timing=120+n,vision=Array(16).fill(.5)
    for(const paired of [false,true]){
      const clip=pcm(4096,i=>i<600 || (paired && i>=2048&&i<2600)?.14*tone(i,1000):0)
      const r=await replay([{atMs:0,origin:"app",pcm16:clip},{atMs:timing,vision,text:"hint"}])
      if(paired){assert.equal(r.pairs.length,0);assert.equal(r.ambiguous.length,2);info.ambiguous++}
      else{assert.equal(r.pairs.length,2);assert.ok(r.pairs.every(s=>s.verified===false&&s.scope==="same-process-tree"));info.single++}
    }
    const stale=await replay([{atMs:0,pcm16:pcm(512,i=>.14*tone(i,1000)),origin:"mix"},{atMs:timing+200,vision}])
    assert.equal(stale.status,"incomplete");assert.equal(stale.pairs.length,0);info.expired++
  }
  for(const [amp,signal] of [[.00025,"weak"],[.2,"usable"],[1.4,"clipped"]]){
    const r=await replay([mic(pcm(1024,i=>amp*tone(i,1000)))]);assert.equal(r.audioHistory.quality.signal,signal)
  }
  const track=new AudioTrack()
  try{
    for(let j=1;j<=49000;j++)track.input(.2,.2,j/16)
    assert.equal(track.pcm().length,96000);assert.equal(track.summary(0).quality.overwrittenSamples,1000)
  }finally{track.close()}
  assert.equal(track.count,0);assert.ok(track.raw.every(v=>v===0));assert.equal(track.pcm().length,0)
  const out={...info,perCase:repeat,echoDb:[Math.min(...info.echo),Math.max(...info.echo)],
    pitchMaxHz:Math.max(...info.pitch),stereoValid:info.stereo.filter(v=>v!==null).length,
    stereoMaxDegrees:Math.max(...info.stereo),qualityCases:3,overflowCleared:true}
  console.log({...out,stereo:undefined,pitch:undefined,echo:undefined})
  if(process.argv[2]==="record")await writeFile("audio-score.json",JSON.stringify(out,null,2),{flag:"wx"})
  else if(process.argv[2]==="verify")assert.deepEqual(JSON.parse(await readFile("audio-score.json")),out)
}finally{await senses.close();feeds.close()}
