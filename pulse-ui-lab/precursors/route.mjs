import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gzipSync,gunzipSync} from "node:zlib"
import {tasks,fixture,themeLock} from "./theme.mjs"
import {hash,file} from "./inputs.mjs"
import {select,Policy} from "./policy.mjs"

const name=process.argv[2]
assert.match(name,/^[a-z]+[0-9]+$/)
function pick(light){
  if(light.length!==16 || !light.every(n=>Number.isFinite(n)&&n>=0&&n<=1))return "fixed"
  return light.reduce((s,v)=>s+v,0)/16<.5?"VAT":"liquid"
}
function schedule(frames,cues,label){
  const selected=label==="route"?pick(frames[0].light):label
  const p=new Policy(selected),indices=[]
  let j=0,available=-1
  while(p.index<13){
    const f=frames[p.due]
    while(j<cues.length && cues[j].before<=p.due){assert.ok(cues[j].ready<=f.ready);p.cue(cues[j++])}
    const lost=f.issued<available
    indices.push({due:p.due,lost});p.decide(lost?null:select(f),f.ready);available=f.ready
  }
  assert.equal(indices.at(-1).due,60)
  return {selected,indices}
}
const source=await readFile(file(name+".json.gz")),data=JSON.parse(gunzipSync(source))
assert.deepEqual(data.locked,await themeLock());assert.equal(data.generated,hash(await fixture()))
const plan=await tasks(),runs=[];assert.equal(data.logs.length,plan.length)
for(const [i,row] of data.logs.entries()){
  const {idPair,view,flip,hint,condition,pulses,seed}=plan[i]
  for(const kind of ["sound","text"])assert.deepEqual(row.cues.filter(c=>c.kind===kind).map(c=>c.payload),
    condition===3?[]:pulses.flatMap(v=>kind==="text"?[v.line]:v.voice))
  const schedules=Object.fromEntries(["fixed","liquid","VAT","route"].map(k=>[k,schedule(row.frames,row.cues,k)]))
  assert.deepEqual(schedules.route.indices,schedules[schedules.route.selected].indices)
  runs.push({idPair,view,flip,hint,condition,seed,schedules})
}
const result={source:hash(source),runs},output=file(name+"-route.json.gz")
if(process.argv[3]==="record")await writeFile(output,gzipSync(JSON.stringify(result)),{flag:"wx"})
else assert.deepEqual(JSON.parse(gunzipSync(await readFile(output))),result)
console.log("theme-paired schedules verified",runs.length)
