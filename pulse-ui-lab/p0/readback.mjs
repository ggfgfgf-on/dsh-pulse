import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {fileURLToPath} from "node:url"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {createHash} from "node:crypto"
import {gzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {compile,now} from "../../dsh-pulse/authoring/sense/native.js"
import {Cadence} from "../../dsh-pulse/servo.js"
import {DuplexClock} from "../../dsh-pulse/authoring/sense/duplex.js"

const local=path=>new URL(path,import.meta.url)
const src=["readback.mjs","FrameProbe.cs","PROTOCOL.zh.md","wide.md","timer.md",
  ...["servo.js","servo-model.json","native/Window.cs","native/Servo.cs","native/Vision.cs",
      "authoring/sense/duplex.js","authoring/sense/dual1.f32","authoring/sense/dual1.json"].map(s=>"../../dsh-pulse/"+s)]
const hashes=async()=>Object.fromEntries(await Promise.all(src.map(async p=>[p,createHash("sha256").update(await readFile(local(p))).digest("hex")])))
const [mode,name]=process.argv.slice(2)
assert.ok(["pilot","run","wide","precise"].includes(mode)&&/^[a-z]+[0-9]+$/.test(name))
const locked=await hashes(),weights=JSON.parse(await readFile(local("../../dsh-pulse/servo-model.json"))).liquid
const n=mode==="pilot"?8:104,seed=["wide","precise"].includes(mode)?51090491:mode==="run"?719431:32031
let state=seed
function rnd(max){state=(Math.imul(1664525,state)+1013904223)>>>0;return (state>>>4)%max}
const plan=Array.from({length:n},(_,i)=>({seed:["wide","precise"].includes(mode)?-1-rnd(100000000):rnd(100000000),view:i%2,hint:Math.floor(i/2)%4,first:rnd(3)}))
for(let i=n-1;i>0;i--){const j=rnd(i+1);[plan[j],plan[i]]=[plan[i],plan[j]]}
const dir=await mkdtemp(join(tmpdir(),"pulse-window-pair-"))
const boot=now(),usage=process.cpuUsage(),logs=[]
let child,lines,closed
function send(...args){child.stdin.write(args.join(" ")+"\n")}
const decode=value=>[82,119,159,201].findIndex(v=>Math.abs(value-v)<=9)+1
function machines(){return [new Cadence("fixed80"),new Cadence("liquid",weights),new DuplexClock()]}
function feed(arm,packet,trial){
  const {px,light,rgb,index,issued,sent,due}=packet
  const observed=px.map(decode),ready=now()-trial.start
  assert.ok(ready+1>=sent&&sent>=issued&&issued+.1>=due)
  const bytes=Buffer.from(rgb,"base64"),workMs=sent-issued
  assert.equal(bytes.length,64*36*3)
  let count=0
  if(arm.last)for(let k=0;k<bytes.length;k+=3){
    const delta=Math.abs(bytes[k]-arm.last[k])+Math.abs(bytes[k+1]-arm.last[k+1])+Math.abs(bytes[k+2]-arm.last[k+2])
    if(delta>65)count++
  }
  arm.last=bytes
  const delta=count/2304,t=performance.now()
  const interval=arm.id===2?arm.machine.observe(light,workMs,sent).interval:arm.machine.observe({ms:sent,delta,pending:false,workMs})
  const compute=performance.now()-t
  arm.frames.push({index,due,issued,sent,ready,px,observed,delta,light,interval,compute})
  if(index===12)return
  const left=11-index
  const next=Math.min(960-left*32,Math.max(960-left*160,due+interval))
  send("read",trial.id,arm.id,index+1,next)
}
async function main(){
  const fx=join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/WPF")
  const files=["FrameProbe.cs",...["Window","Servo","Vision"].map(n=>"../../dsh-pulse/native/"+n+".cs")]
  const exe=await compile(dir,"FrameProbe",files.map(p=>fileURLToPath(local(p))),
    ["System.Drawing.dll","System.Windows.Forms.dll","System.Web.Extensions.dll",...["WindowsBase","UIAutomationClient","UIAutomationTypes"].map(n=>join(fx,n+".dll"))])
  const compiled=now()-boot
  child=spawn(exe,mode==="precise"?["precise"]:[],{windowsHide:true,timeout:n*1450+14000})
  closed=new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve)})
  child.stderr.resume();child.stdin.on("error",()=>{})
  lines=createInterface({input:child.stdout})
  const first=machines()
  let trial,arms,bootMs,wall,truth
  function launch(){const p=plan[logs.length];send("go",logs.length+1,p.seed,p.view,p.hint)}
  for await(const line of lines){
    const m=JSON.parse(line)
    if(m.kind==="error")throw Error(m.message)
    if(m.kind==="ready"){bootMs=now()-boot;wall=now();launch();continue}
    if(m.kind==="go"){
      const p=plan[logs.length]
      assert.equal(m.id,logs.length+1);truth=null
      trial={id:m.id,start:m.start,...p}
      arms=(logs.length?machines():first).map((machine,id)=>({machine,id,frames:[]}))
      for(let i=0;i<3;i++)send("read",m.id,(p.first+i)%3,0,0)
      continue
    }
    assert.equal(m.id,trial.id)
    if(m.kind==="truth")truth=m
    else {assert.equal(m.kind,"frame");assert.equal(arms[m.arm].frames.length,m.index);feed(arms[m.arm],m,trial)}
    if(truth && arms.every(a=>a.frames.length===13)){
      logs.push({...trial,truth,arms:arms.map(a=>a.frames)})
      if(logs.length===n){child.stdin.end();continue}
      if(logs.length%26===0)console.log("paired rounds",logs.length)
      launch()
    }
  }
  assert.equal(await closed,0);assert.equal(logs.length,n);assert.deepEqual(await hashes(),locked)
  const cpu=process.cpuUsage(usage),elapsedMs=now()-wall
  const report={mode,seed,locked,compiled,bootMs,elapsedMs,nodeCpuMs:(cpu.user+cpu.system)/1000,
    nodePeakKiB:process.resourceUsage().maxRSS,version:process.version,logs}
  await writeFile(local(name+".json.gz"),gzipSync(JSON.stringify(report)),{flag:"wx"})
  console.log({rounds:n,ms:elapsedMs,first:logs[0].arms.map(s=>s[0].ready),
    seen:logs.reduce((n,row)=>n+row.arms.flat().filter(f=>f.observed.some(Boolean)).length,0)})
}
process.once("SIGINT",()=>child?.kill())
try{await main()}finally{
  if(child){if(child.exitCode===null)child.kill();await closed.catch(()=>{})}
  lines?.close();await rm(dir,{recursive:true,force:true,maxRetries:3})
}
