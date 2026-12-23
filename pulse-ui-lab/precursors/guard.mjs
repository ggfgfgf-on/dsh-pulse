import {withStreamWorker} from "../../dsh-pulse/authoring/isolate.js"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync,gzipSync} from "node:zlib"
import {file,load,hash} from "./inputs.mjs"
import {guardPlan,locks} from "./guard-collect.mjs"
import {Policy,select} from "./policy.mjs"
import assert from "node:assert/strict"

const name=process.argv[2],record=process.argv[3]==="record"
assert.match(name,/^[a-z]+[0-9]+$/)
const blob=await readFile(file(name+".json.gz")),capture=JSON.parse(gunzipSync(blob))
assert.deepEqual(capture.locked,await locks())
const rows=await guardPlan(),guest=await load("guest.json"),branches=["fixed","liquid","VAT","paired","guard"]
assert.equal(capture.logs.length,128)
const output=file(name+"-paths.json.gz")
const prev=record?null:JSON.parse(gunzipSync(await readFile(output)))
if(prev)assert.equal(prev.data,hash(blob))
const logs=[]
await withStreamWorker([guest.source],AbortSignal.timeout(90000),async evaluate=>{
  for(const sample of guest.checks){const x=await evaluate(sample.input);assert.deepEqual(x.value,sample.actual)}
  for(const [i,row] of capture.logs.entries()){
    const ref=rows[i]
    for(const k of ["seed","view","hint","condition"])assert.equal(ref[k],row[k])
    assert.equal(row.truth.id,i+1);assert.equal(row.id,i+1);assert.equal(row.frames.length,61)
    for(const kind of ["sound","text"]){
      const expected=ref.condition===3?[]:ref.pulses.flatMap(v=>kind==="text"?[v.line]:v.voice)
      assert.deepEqual(row.cues.filter(c=>c.kind===kind).map(c=>c.payload),expected)
    }
    const paths={}
    for(const branch of branches){
      const programmed=branch==="paired"||branch==="guard"
      const engine=new Policy(programmed?"liquid":branch)
      let cue=0,audio=null,lastLoud=-Infinity,text=null,lastVisible=null,finish=-1
      const steps=paths[branch]=[]
      for(const frame of row.frames){
        const {index,issued,ready}=frame
        if(engine.due!==index)continue
        const begin=performance.now()
        while(cue<row.cues.length && row.cues[cue].before<=index){
          const c=row.cues[cue++]
          assert.ok(c.ready<=ready && c.ready>=c.at-1)
          engine.cue(c)
          if(c.kind==="sound" && c.payload[7]>.018){
            if(c.ready-lastLoud>=72)audio=c.ready
            lastLoud=c.ready
          }
          if(c.kind==="text")text=c.ready
        }
        const lost=finish>issued,action=engine.decide(lost?null:select(frame),ready)
        let choice="base",target=null
        if(!lost && programmed && steps.length<12){
          const visible=frame.px.some(v=>[82,119,159,201].some(n=>Math.abs(v-n)<=9))
          if(visible)lastVisible=ready
          const result=await evaluate({now:ready,previousMs:index*16,nextMs:index*16+action.base,
            channels:{audio,text},lastVisible:branch==="guard"?lastVisible:null})
          assert.ok(result.value,result.error);choice=result.value.choice
          if(choice!=="base")text=null
          if(choice==="reserve"){
            target=result.value.at
            const remaining=11-steps.length
            engine.due=Math.min(60-remaining*2,index+10,Math.max(60-remaining*10,index+2,Math.round(target/16)))
          }
        }
        const cpu=prev?prev.logs[i][branch][steps.length].cpu:performance.now()-begin
        finish=ready+cpu
        steps.push({due:index,next:Number.isFinite(engine.due)?engine.due:null,baseNext:action.next,choice,target,cpu,lost})
      }
      assert.equal(steps.length,13);assert.equal(steps.at(-1).due,60)
    }
    logs.push(paths)
  }
})
const result={data:hash(blob),branches,logs}
if(record)await writeFile(output,gzipSync(JSON.stringify(result)),{flag:"wx"})
else assert.deepEqual(result,prev)
console.log("Guard and isolated method checks",logs.length,logs.length*branches.length*13)
