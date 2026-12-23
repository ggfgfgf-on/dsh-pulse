import {spawnSync} from "node:child_process"
import {mkdtempSync,readFileSync,existsSync,rmdirSync,unlinkSync,mkdirSync,writeFileSync,readdirSync} from "node:fs"
import {tmpdir} from "node:os"
import {join,resolve} from "node:path"
import {fileURLToPath} from "node:url"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"

process.chdir(fileURLToPath(new URL(".",import.meta.url)))
const visual="../../dsh-pulse/visual"
const sources=["../scheduling/Live.cs", visual+"/SightFrame.cs",visual+"/SightWindow.cs"]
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
  const scratch=mkdtempSync(join(tmpdir(),"pulse-zoom-")),exe=join(scratch,"PulseZoom.exe")
  try{
    const build=spawnSync(join(fx,"csc.exe"),["/nologo","/utf8output","/codepage:65001","/platform:x64","/optimize+",
      "/out:"+exe,...refs.map(p=>"/r:"+p),...sources.map(f=>resolve(f))],{encoding:"utf8",windowsHide:true,timeout:15000})
    if(build.status!==0)throw build.error||Error(build.stdout+build.stderr)
    const result=spawnSync("python",["-I","-B","zoom.py",exe,resolve(folder)],{input:JSON.stringify(plan),
      windowsHide:true,encoding:"utf8",timeout:22000+plan.length*1200})
    if(result.status!==0)throw result.error||Error(result.stderr+result.stdout)
    return JSON.parse(result.stdout)
  }finally{
    if(existsSync(exe))unlinkSync(exe)
    rmdirSync(scratch)
  }
}

// Fresh seeds are paired in random order. All frames use the same refresh gate.
export function schedule(){
  let state=969953
  const rand=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return state>>>0}
  const pairs=[]
  for(let j=0;j<30;j++){
    const seed=3*(rand()%10000000)+j%3, left=Boolean(rand()&1)
    const pair={scene:"zoom",seed,direction:left?"left":"right",selection:[left?256:56,84,40,40],injection:null}
    pairs.push((rand()&1?["distinct","refresh"]:["refresh","distinct"]).map(policy=>({...pair,policy})))
  }
  const previous=new Set(readFileSync("fresh01/trace.jsonl","utf8").trim().split(/\r?\n/).map(s=>JSON.parse(s).seed))
  assert.equal(new Set(pairs.map(p=>p[0].seed)).size,30)
  assert.ok(pairs.every(p=>!previous.has(p[0].seed)))
  return pairs.flat()
}

export const digest=n=>createHash("sha256").update(readFileSync(n)).digest("hex")
const hashList=ns=>Object.fromEntries(ns.map(n=>[n,digest(n)]))
function main(){
  const [mode,dir]=process.argv.slice(2)
  assert.ok(["run","verify"].includes(mode)&&dir,"node zoom.mjs run|verify <folder>")
  const plan=schedule()
  const inputs=()=>hashList([...sources,"zoom.py","zoom.mjs","observe.py","../scheduling/live.py",
    ...["track.py","motion.py","pacing.py","freshness.py","distinct.py"].map(f=>visual+"/"+f)])
  const snapshot=inputs()
  const files=()=>Object.fromEntries(["trace.jsonl","app.jsonl","raw.gz"].map(n=>[n,digest(join(dir,n))]))
  const path=join(dir,"manifest.json")
  if(mode==="run"){
    const meta=capture(dir,plan)
    assert.deepEqual(inputs(),snapshot)
    writeFileSync(path,JSON.stringify({meta,sources:snapshot,files:files()},null,2)+"\n",{flag:"wx"})
  }
  const record=JSON.parse(readFileSync(path))
  assert.equal(record.meta.trials,plan.length);assert.deepEqual(record.sources,snapshot);assert.deepEqual(record.files,files())
  console.log(JSON.stringify(record.meta))
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url))main()
