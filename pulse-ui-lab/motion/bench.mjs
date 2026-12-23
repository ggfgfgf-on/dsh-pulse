import {spawnSync} from "node:child_process"
import {mkdtempSync,readFileSync,existsSync,rmdirSync,unlinkSync,mkdirSync,writeFileSync,readdirSync} from "node:fs"
import {tmpdir} from "node:os"
import {join,resolve} from "node:path"
import {fileURLToPath} from "node:url"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"

process.chdir(fileURLToPath(new URL(".",import.meta.url)))
const visual="../../dsh-pulse/visual"
const sources=["MotionLab.cs", visual+"/SightFrame.cs",visual+"/SightWindow.cs"]
function capture(folder,plan){
  mkdirSync(folder)
  const win=process.env.WINDIR || "C:/Windows", fx=join(win,"Microsoft.NET/Framework64/v4.0.30319")
  const refs=["System.Drawing.dll","System.Windows.Forms.dll","System.Web.Extensions.dll",join(fx,"System.Runtime.WindowsRuntime.dll"),
    ...["Foundation","Media","Graphics","Storage","Globalization"].map(n=>join(win,"System32/WinMetadata/Windows."+n+".winmd"))]
  for(const name of ["System.Runtime","System.Runtime.InteropServices.WindowsRuntime"]){
    const gac=join(win,"Microsoft.NET/assembly/GAC_MSIL",name)
    const version=readdirSync(gac).find(n=>n.startsWith("v4.0_4.0.0.0__"))
    refs.push(join(gac,version,name+".dll"))
  }
  const scratch=mkdtempSync(join(tmpdir(),"pulse-motion-")),exe=join(scratch,"MotionLab.exe")
  try{
    const build=spawnSync(join(fx,"csc.exe"),["/nologo","/utf8output","/codepage:65001","/platform:x64","/optimize+",
      "/out:"+exe,...refs.map(p=>"/r:"+p),...sources.map(f=>resolve(f))],{encoding:"utf8",windowsHide:true,timeout:15000})
    if(build.status!==0)throw build.error||Error(build.stdout+build.stderr)
    const input=plan.map(({kind,seed,direction},i)=>[i,kind,seed,direction].join(" ")).join("\n")+"\n"
    const result=spawnSync(exe,[resolve(folder)],{input,encoding:"utf8",windowsHide:true,timeout:20000+plan.length*1800})
    if(result.status!==0)throw result.error||Error(result.stderr+result.stdout)
    return JSON.parse(result.stdout)
  }finally{
    if(existsSync(exe))unlinkSync(exe)
    rmdirSync(scratch)
  }
}

const kinds=["flow","zoom","cross","cover","impostor"]
function schedule(repetitions){
  // Selection instructions are fixed before capture, independent of the application log.
  let x=repetitions===30?46339:221;
  const draw=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return x>>>0}
  const tasks=[]
  for(const kind of kinds) for(let j=0;j<repetitions;j++){
    const seed=3*(draw()%10000000)+(j%3)
    const left=Boolean(draw()&1)
    const selections={0:[left?282:30,84,40,40]}
    if(kind==="cover")selections[11]=[left?84:228,84,40,40]
    tasks.push({seed,kind,direction:left?"left":"right",selections})
  }
  for(let i=tasks.length-1;i>0;i--){
    const j=draw()%(i+1);[tasks[i],tasks[j]]=[tasks[j],tasks[i]]
  }
  assert.equal(new Set(tasks.map(t=>t.seed)).size,tasks.length)
  return tasks
}

const sha=file=>createHash("sha256").update(readFileSync(file)).digest("hex")
const hashes=paths=>Object.fromEntries(paths.map(p=>[p,sha(p)]))
const [mode,folder]=process.argv.slice(2)
assert.ok(["pilot","capture","verify"].includes(mode) && folder,"node bench.mjs pilot|capture|verify <folder>")
const path=file=>join(folder,file)
const lines=file=>readFileSync(path(file),"utf8").trim().split(/\r?\n/).map(s=>JSON.parse(s))
const save=(file,data)=>writeFileSync(path(file),JSON.stringify(data,null,2)+"\n",{flag:"wx"})
const files=["app.jsonl","clock.jsonl","pixels.gz","selection.json"]
const logs=()=>Object.fromEntries(files.map(f=>[f,sha(path(f))]))
const inputs=[...sources,"bench.mjs","PROTOCOL.zh.md","replay.py",visual+"/track.py",visual+"/motion.py"]
const config=hashes(inputs)
let manifest
if(mode==="verify"){
  manifest=JSON.parse(readFileSync(path("capture.json")))
  assert.deepEqual(manifest.sources,config,"capture sources changed")
  assert.deepEqual(manifest.files,logs(),"capture evidence changed")
}else{
  const repetitions=mode==="pilot"?3:30
  const plan=schedule(repetitions)
  const meta=capture(folder,plan)
  save("selection.json",plan.map(t=>t.selections))
  assert.deepEqual(hashes(inputs),config)
  manifest={repetitions,node:process.version,sources:config,files:logs(),meta}
  save("capture.json",manifest)
}
const plan=schedule(manifest.repetitions)
assert.deepEqual(JSON.parse(readFileSync(path("selection.json"))),plan.map(t=>t.selections))
const app=lines("app.jsonl"),times=lines("clock.jsonl")
assert.equal(manifest.meta.seq,plan.length*15);assert.equal(app.length,times.length);assert.equal(times.length,manifest.meta.seq)
const bad=[]
for(const [i,a] of app.entries()){
  const t=times[i],trial=Math.floor(i/15)
  assert.equal(t.seq,i);assert.equal(a.trial,trial);assert.equal(a.i,i%15)
  assert.equal(a.kind,plan[trial].kind);assert.equal(a.seed,plan[trial].seed)
  assert.equal(a.inputs,0);assert.equal(a.children,0)
  assert.ok(a.at<=t.start && t.start<=t.end && (!i || (a.at>app[i-1].at && t.start>=times[i-1].end)))
  if(a.revision!==t.revision)bad.push(i)
}
console.log(JSON.stringify({trials:plan.length,...manifest.meta,unmatched:bad.length,examples:bad.slice(0,15)}))
// No matching on oracle data. Keep every frame; the scorer charges unmatched frames as failures.
