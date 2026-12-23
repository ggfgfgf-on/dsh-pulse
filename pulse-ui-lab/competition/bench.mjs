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
  const scratch=mkdtempSync(join(tmpdir(),"pulse-competition-")),exe=join(scratch,"PulseCompetition.exe")
  try{
    const build=spawnSync(join(fx,"csc.exe"),["/nologo","/utf8output","/codepage:65001","/platform:x64","/optimize+",
      "/out:"+exe,...refs.map(p=>"/r:"+p),...sources.map(f=>resolve(f))],{encoding:"utf8",windowsHide:true,timeout:15000})
    if(build.status!==0)throw build.error||Error(build.stdout+build.stderr)
    const result=spawnSync("python",["-I","-B","observe.py",exe,resolve(folder)],{input:JSON.stringify(plan),
      windowsHide:true,encoding:"utf8",timeout:22000+plan.length*1200})
    if(result.status!==0)throw result.error||Error(result.stderr+result.stdout)
    return JSON.parse(result.stdout)
  }finally{
    if(existsSync(exe))unlinkSync(exe)
    rmdirSync(scratch)
  }
}

export const cases=["idle","flow","wake","zoom","cross","cover","decoy","lag","stop"]
export const policies=["local","global","memory","lease"]
export function plan(repeats){
  let x=repeats===30?283447:1398
  const draw=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return x>>>0}
  function shuffle(a){
    for(let i=a.length-1;i>0;i--){const j=draw()%(i+1);[a[i],a[j]]=[a[j],a[i]]}
    return a
  }
  const pairs=[]
  for(const scene of cases)for(let n=0;n<repeats;n++){
    const seed=3*(draw()%10000000)+n%3, left=Boolean(draw()&1)
    const pair={scene,seed,direction:left?"left":"right",selection:[left?256:56,84,40,40],
                injection:["stop","lag"].includes(scene)?scene:null}
    pairs.push(shuffle([...policies]).map(policy=>({...pair,policy})))
  }
  assert.equal(pairs.length,new Set(pairs.map(p=>p[0].seed)).size)
  return shuffle(pairs).flat()
}

function inputs(){
  return hashes([...sources,"../scheduling/live.py","observe.py","bench.mjs","PROTOCOL.zh.md",
    ...["track.py","motion.py","pacing.py","freshness.py","competition.py"].map(s=>visual+"/"+s)])
}
export function digest(name){return createHash("sha256").update(readFileSync(name)).digest("hex")}
const hashes=names=>Object.fromEntries(names.map(n=>[n,digest(n)]))
function main(){
  const [mode,dir]=process.argv.slice(2)
  assert.ok(["pilot","capture","verify"].includes(mode) && dir,"node bench.mjs pilot|capture|verify <folder>")
  const manifest=join(dir,"manifest.json"),snapshot=inputs()
  const logs=()=>Object.fromEntries(["app.jsonl","trace.jsonl","raw.gz"].map(n=>[n,digest(join(dir,n))]))
  if(mode!=="verify"){
    const repeats=mode==="pilot"?1:30
    const meta=capture(dir,plan(repeats))
    assert.deepEqual(snapshot,inputs())
    const evidence={repeats,meta,node:process.version,sources:snapshot,files:logs()}
    writeFileSync(manifest,JSON.stringify(evidence,null,2)+"\n",{flag:"wx"})
  }
  const info=JSON.parse(readFileSync(manifest))
  assert.deepEqual(info.sources,snapshot);assert.deepEqual(info.files,logs())
  assert.ok([1,30].includes(info.repeats));assert.equal(plan(info.repeats).length,info.meta.trials)
  console.log(JSON.stringify(info.meta))
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))main()
