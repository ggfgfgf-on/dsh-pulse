// Deterministic quiet-input and electronic beep controls. Neither is field audio.
import {AudioTrack} from "../../dsh-pulse/authoring/sense/acoustics.js"
import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const here=p=>new URL(p,import.meta.url)
const sha=async path=>createHash("sha256").update(await readFile(here(path))).digest("hex")
const source="../../dsh-pulse/authoring/sense/acoustics.js"
const sampleRate=16000,runs=1200,frames=3*sampleRate
let state=31077
function draw(){state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296}
const noise=()=> (draw()*2-1)/32768
const inputHash=await sha(source)
let falseQuiet=0
for(let j=0;j<runs;j++){
  const t=new AudioTrack()
  for(let i=0;i<frames;i++){const v=noise();t.input(v,v,(i+1)/16)}
  t.flush();falseQuiet+=t.events.length;t.close()
}
const trials=[]
for(const db of [-40,-54,-66])for(let j=0;j<100;j++){
  const hz=350+Math.floor(draw()*1900),t=new AudioTrack()
  const start=50+Math.floor(draw()*110),width=32+Math.floor(draw()*155)
  const amp=10**(db/20)*Math.SQRT2
  for(let i=0;i<6400;i++){
    const v=noise()+(i>=start*16 && i<(start+width)*16?amp*Math.sin(i*2*Math.PI*hz/sampleRate):0)
    t.input(v,v,(i+1)/16)
  }
  const event=t.events.find(e=>Math.abs(e.peakHz-hz)<=62.5 && e.end>start && e.start<start+width)
  trials.push({hz,start,width,db,match:!!event,onsetError:event?event.start-start:null});t.close()
}
assert.equal(inputHash,await sha(source))
const byLevel=Object.fromEntries([-40,-54,-66].map(d=>[d,trials.filter(row=>row.db===d&&row.match).length]))
const report={inputHash,algorithm:await sha("quiet.mjs"),hours:runs*frames/sampleRate/3600,
  analysedMs:runs*frames/16,falseQuiet,byLevel,trials}
const file=here("quiet03.json")
if(process.argv[2]==="record")await writeFile(file,JSON.stringify(report,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(report,JSON.parse(await readFile(file)))
console.log({hours:report.hours,falseQuiet,byLevel})
