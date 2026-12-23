import {compileSight} from "./compile.js"
import {makeSightPlanner} from "./host.js"
import {spawn} from "node:child_process"
import {once} from "node:events"
import {createInterface} from "node:readline"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {mkdirSync,readFileSync,writeFileSync} from "node:fs"
import {join} from "node:path"
import {fileURLToPath} from "node:url"

process.chdir(fileURLToPath(new URL(".",import.meta.url)))
async function run(n,folder){
  const {exe,clear}=await compileSight(true)
  try {
    const child=spawn(exe,[String(n),...(folder?["save"]:[])],{cwd:folder||".",timeout:90000,windowsHide:true})
    const closed=once(child,"close"), events=[], jobs=[]
    let errors="",gate,images=0
    child.stderr.setEncoding("utf8");child.stderr.on("data",s=>{errors+=s})
    child.stdin.on("error",e=>{errors+=e.message})
    const mock={
      attachments:{async saveImage({data}){
        assert.equal(data.readUInt16BE(0),0xffd8);images++;return {attachmentId:"synthetic"}
      }},
      llm:{async *stream({messages}){
        assert.equal(messages[0].content[1].attachment.attachmentId,"synthetic")
        const scenario=await gate.promise
        const text=scenario==="unsafe"?"press 1":"box 82 189 167 343"
        yield {type:"text-delta",index:0,text};yield {type:"finish",reason:{kind:"stop"}}
      }}
    }
    const planner=makeSightPlanner({get:k=>mock[k]},{id:"test",model:{current:()=>({provider:"test",model:"local"})}},msg=>{
      child.stdin.write(JSON.stringify(msg)+"\n")
    })
    try {
      for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
        const row=JSON.parse(line)
        if(row.kind==="sight")gate=Promise.withResolvers()
        if(row.kind==="cut"||row.kind==="sight")jobs.push(planner.receive(row))
        if(row.kind==="release")gate.resolve(row.scenario)
        if(["truth","result","complete","suite","capture"].includes(row.kind))events.push(row)
      }
    }finally{
      planner.cancel();gate?.resolve("stop");child.stdin.end();await Promise.all(jobs);await closed
    }
    assert.equal(child.exitCode,0,errors||JSON.stringify(events.slice(-5)))
    assert.equal(images,4)
    return events
  } finally {await clear()}
}

import {assess} from "./score.js"

const [mode,folder]=process.argv.slice(2)
assert.ok(mode==="sample" || (["run","verify"].includes(mode) && folder), "node bench.js sample | run <fresh dir> | verify <dir>")
const digest=bytes=>createHash("sha256").update(bytes).digest("hex")
const sources=()=>Object.fromEntries(["../test/CanvasCheck.cs","../planner.js","../index.js","../package.json","bench.js","compile.js","host.js",
  "Sight.cs","SightWindow.cs","SightFrame.cs","Anchor.cs","track.py","score.js"].map(name=>[name,digest(readFileSync(name))]))
const rounds=mode==="sample"?6:180
const config={rounds,sources:sources()}
const save=(name,data)=>writeFileSync(join(folder,name),JSON.stringify(data,null,2)+"\n",{flag:"wx"})
const load=name=>JSON.parse(readFileSync(join(folder,name),"utf8"))
const samples=()=>Object.fromEntries(["seed","move"].flatMap(p=>[0,1,2].map(i=>{
  const name=p+"-"+i+".png";return [name,digest(readFileSync(join(folder,name)))]
})))
let events
if(mode==="verify"){
  const log=load("manifest.json")
  assert.deepEqual(log.config,config,"source mismatch")
  assert.deepEqual(log.samples,samples(),"sample mismatch")
  events=load("events.json")
  assert.equal(log.events,digest(JSON.stringify(events)),"event mismatch")
} else {
  if(mode==="run")mkdirSync(folder)
  events=await run(rounds,mode==="run"?folder:null)
  assert.deepEqual(sources(),config.sources)
  if(mode==="run"){
    save("events.json",events)
    save("manifest.json",{config,node:process.version,samples:samples(),events:digest(JSON.stringify(events))})
  }
}
const report=assess(events,rounds)
if(mode==="verify")assert.deepEqual(report,load("summary.json"))
if(mode==="run")save("summary.json",report)
console.log(JSON.stringify(report))
if(report.failures.length)process.exitCode=1
