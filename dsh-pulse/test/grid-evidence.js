import assert from "node:assert/strict"
import {spawn} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import {createHash} from "node:crypto"
import {readFileSync, writeFileSync} from "node:fs"
import {resolve} from "node:path"
import {fileURLToPath} from "node:url"
import {compile} from "../bridge.js"
import {makePlanner} from "../planner.js"
import {scoreGrid} from "./grid-score.js"

// The collector runs only the synthetic child. Only ask/cut packets reach the planner.
export async function collectGrid() {
  const {exe, clear}=await compile("--grid-check")
  const events=[], jobs=[], gates=new Map()
  try {
    const proc=spawn(exe,[],{windowsHide:true,timeout:30000})
    const closed=once(proc,"close")
    let errors=""
    proc.stderr.on("data",x=>{errors+=x})
    proc.stdin.on("error",e=>{errors+=e.message})
    const llm={async *stream({messages}) {
      const payload=JSON.parse(messages[0].content[0].text)
      events.push({kind:"payload",payload})
      const ref=payload.controlEvidence.reference
      const invalid=await gates.get(ref).promise
      yield {type:"text-delta",index:0,text:invalid?"fill 1 changed":"review "+ref}
      yield {type:"finish",reason:{kind:"stop"}}
    }}
    const planner=makePlanner({get:name=>name==="llm"?llm:undefined},
      {id:"grid-lab",model:{current:()=>({provider:"mock",model:"offline"})}},reply=>{
        events.push({kind:"answer",reply})
        proc.stdin.write(JSON.stringify(reply)+"\n")
      },5000,"rule")
    try {
      for await(const line of createInterface({input:proc.stdout,crlfDelay:Infinity})){
        const msg=JSON.parse(line)
        if(msg.kind==="ask")gates.set("R"+msg.id,Promise.withResolvers())
        if(msg.kind==="cut" || msg.kind==="ask")jobs.push(planner.receive(msg))
        if(msg.kind==="release")gates.get("R"+msg.id).resolve(msg.invalid)
        if(msg.kind!=="cut" && msg.kind!=="ready")events.push(msg)
      }
    } finally {
      planner.cancel()
      for(const g of gates.values())g.resolve(true)
      proc.stdin.end()
      await Promise.all(jobs)
      await closed
    }
    assert.equal(proc.exitCode,0,errors || JSON.stringify(events.slice(-4)))
    assert.equal(errors,"")
    return events
  } finally {await clear()}
}

const digest=data=>createHash("sha256").update(data).digest("hex")
const sources=()=>Object.fromEntries([
  "../bridge.js","../planner.js","../sensor.js","../sensor-model.json",
  ...["Studio","Window","WarmRead","Vision","Servo","RecordPreview","GridPreview"].map(s=>"../native/"+s+".cs"),
  "WindowCheck.cs","GridCheck.cs","grid-evidence.js","grid-score.js"
].map(p=>[p,digest(readFileSync(new URL(p,import.meta.url)))]))

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [mode,file]=process.argv.slice(2)
  assert.ok(["capture","verify"].includes(mode) && file,"capture <new-file> | verify <file>")
  const hashes=sources()
  if(mode==="capture"){
    const events=await collectGrid()
    const summary=scoreGrid(events)
    assert.deepEqual(sources(),hashes,"source changed during run")
    const log={sources:hashes,node:process.version,eventsHash:digest(JSON.stringify(events)),summary,events}
    writeFileSync(file,JSON.stringify(log)+"\n",{flag:"wx"})
    console.log(JSON.stringify(summary))
  } else {
    const log=JSON.parse(readFileSync(file,"utf8"))
    assert.deepEqual(log.sources,hashes,"source mismatch")
    assert.equal(log.eventsHash,digest(JSON.stringify(log.events)),"event mismatch")
    const replay=scoreGrid(log.events)
    assert.deepEqual(replay,log.summary,"summary mismatch")
    console.log(JSON.stringify(replay))
  }
}
