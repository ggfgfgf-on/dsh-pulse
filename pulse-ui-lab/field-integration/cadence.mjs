import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {learnedClock as fit} from "../../pulse-servo-fit/trained.js"
import {learnedClock as loop} from "../../pulse-loop-opt/trained.js"
import {tape,evaluate} from "../../pulse-servo-fit/test/run-servo.js"

const file=n=>new URL(n,import.meta.url)
const load=async n=>JSON.parse(await readFile(file(n+".json")))
const legacy=await load("../../pulse-servo-fit/servo-model")
const policies={fixed80:null,adaptive:null}
for(const variant of ["constant","liquid"]){
  const f=await load("../../pulse-servo-fit/"+variant+"-candidate")
  const l=await load("../../pulse-loop-opt/"+variant+"-selected")
  policies["ct-"+variant]=()=>fit(f);policies["loop-"+variant]=()=>loop(l)
}
const rows={}
for(const [j,scene] of ["standard","shifted","unannounced"].entries()){
  const traces=Array.from({length:128},(_,i)=>tape(15257100+j*256+i,scene))
  const batch={}
  for(const [name,factory] of Object.entries(policies)){
    const result=evaluate(traces,name,legacy,factory)
    assert.equal(result.falseAlarms,0);assert.ok(result.captures<=traces.length*193)
    if(factory){
      const clock=factory(),read=ms=>clock.observe({ms,delta:.18,workMs:5,pending:false})
      const first=read(10);read(50);assert.equal(read(30),125);assert.equal(read(100),first)
    }
    batch[name]=result
  }
  assert.equal(new Set(Object.values(batch).map(b=>b.events)).size,1);rows[scene]=batch
}
const out={ids:["N05","N06"],count:384,rows}
if(process.argv[2]==="record")await writeFile(file("cadence-score.json"),JSON.stringify(out,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(await load("cadence-score"),out)
console.log(Object.values(rows).map(r=>Object.values(r).map(s=>[s.mode,s.missed,s.loss])))
