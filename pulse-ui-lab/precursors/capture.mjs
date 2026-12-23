import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {fileURLToPath} from "node:url"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {gzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {compile,now} from "../../dsh-pulse/authoring/sense/native.js"
import {arms,Policy,select} from "./policy.mjs"
import {file,hash,fingerprints,makePlan} from "./inputs.mjs"

const [mode,name]=process.argv.slice(2)
assert.match(name,/^[a-z]+[0-9]+$/)
const started=now(),locked=await fingerprints(),plan=await makePlan(mode)
const output=file(name+".json.gz")
const dir=await mkdtemp(join(tmpdir(),"pulse-hints-"))
const decode=v=>[82,119,159,201].findIndex(x=>Math.abs(v-x)<=9)+1
let child,closed,reader

async function build(){
  // Reuse the exact P0 drawing/capture code. Add only the reference clock and
  // independently timed hints in a private temporary build, never patch the source.
  const original=await readFile(file("../p0/FrameProbe.cs"),"utf8")
  const anchor='Emit(new{kind="go",id,start});'
  assert.equal(original.split(anchor).length,2)
  const generated=original.replace("sealed class FrameProbe : Form", "sealed partial class FrameProbe : Form")
    .replace(anchor,anchor+"var streamTask=StartStreams(id,anchors,start);")
    .replace("Wait(start+1020);proc.Refresh();","Wait(start+1020);streamTask.Wait();proc.Refresh();")
  const temp=join(dir,"Board.cs")
  await writeFile(temp,generated,{flag:"wx"})
  await writeFile(join(dir,"hints.json"),JSON.stringify(plan.map(({condition,jitter,shift,pulses})=>({condition,jitter,shift,pulses}))),{flag:"wx"})
  const fx=join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/WPF")
  const files=["Signals.cs",...["Window","Servo","Vision"].map(n=>"../../dsh-pulse/native/"+n+".cs")]
  const exe=await compile(dir,"FrameProbe",[temp,...files.map(p=>fileURLToPath(file(p)))],
    ["System.Drawing.dll","System.Windows.Forms.dll","System.Web.Extensions.dll",...["WindowsBase","UIAutomationClient","UIAutomationTypes"].map(n=>join(fx,n+".dll"))])
  return {exe,generated:hash(generated)}
}

async function run(){
  const {exe,generated}=await build()
  const logs=[],cpu=process.cpuUsage()
  child=spawn(exe,["precise"],{cwd:dir,windowsHide:true,timeout:plan.length*1530+16000})
  reader=createInterface({input:child.stdout});child.stderr.resume();child.stdin.on("error",()=>{})
  closed=new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve)})
  let trial,policies,bootMs,wall
  function next(){
    const p=plan[logs.length]
    child.stdin.write(["go",logs.length+1,p.seed,p.view,p.hint].join(" ")+"\n")
  }
  for await(const line of reader){
    const m=JSON.parse(line)
    if(m.kind==="error")throw Error(m.message)
    if(m.kind==="ready"){wall=now();bootMs=wall-started;next();continue}
    if(m.kind==="go"){
      assert.equal(m.id,logs.length+1)
      const {seed,view,hint,first,condition}=plan[logs.length]
      trial={id:m.id,seed,view,hint,first,condition,start:m.start,frames:[],cues:[],paths:Object.fromEntries(arms.map(n=>[n,[]]))}
      policies=arms.map(n=>new Policy(n))
      continue
    }
    assert.equal(m.id,trial.id)
    if(m.kind==="text"||m.kind==="sound"){
      const event={kind:m.kind,at:m.at,payload:m.payload,ready:now()-trial.start,before:trial.frames.length}
      assert.ok(event.ready>=event.at-1)
      trial.cues.push(event)
      for(const p of policies)p.cue(event)
    }else if(m.kind==="frame"){
      const {index,issued,sent,px,light,rgb}=m
      assert.equal(index,trial.frames.length);assert.equal(m.due,index*16)
      const decoded=px.map(decode),ready=now()-trial.start
      assert.ok(issued>=m.due-.1 && sent>=issued && ready>=sent-1)
      trial.frames.push({index,issued,sent,ready,px,decoded,light,rgb})
      for(let turn=0;turn<arms.length;turn++){
        const p=policies[(turn+trial.first+index)%arms.length]
        if(p.due!==index)continue
        const prev=trial.paths[p.name].at(-1)
        const lost=!!prev && prev.finish>issued
        const begin=now()-trial.start
        const step=p.decide(lost?null:select(m),ready)
        const finish=now()-trial.start
        trial.paths[p.name].push({...step,begin,finish,lost})
      }
    }else{assert.equal(m.kind,"truth");trial.truth=m}
    if(trial.truth && trial.frames.length===61){
      for(const p of policies)assert.equal(trial.paths[p.name].length,13)
      logs.push(trial);if(logs.length%32===0)console.log("verified rounds",logs.length)
      if(logs.length===plan.length)child.stdin.end();else next()
    }
  }
  assert.equal(await closed,0);assert.equal(logs.length,plan.length)
  const ms=now()-wall,load=process.cpuUsage(cpu)
  assert.deepEqual(await fingerprints(),locked)
  const meta={mode,locked,generated,bootMs,ms,version:process.version,cpuMs:(load.user+load.system)/1000,peakKiB:process.resourceUsage().maxRSS}
  await writeFile(output,gzipSync(JSON.stringify({meta,logs})),{flag:"wx"})
  console.log({trials:logs.length,frames:logs.length*61,ms,cues:logs.reduce((n,t)=>n+t.cues.length,0)})
}
process.once("SIGINT",()=>child?.kill())
try{await run()}finally{
  if(child){if(child.exitCode===null)child.kill();await closed.catch(()=>{})}
  reader?.close();await rm(dir,{recursive:true,force:true,maxRetries:4})
}
