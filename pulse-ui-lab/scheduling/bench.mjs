import {spawnSync} from "node:child_process"
import {mkdtempSync,readFileSync,existsSync,rmdirSync,unlinkSync,mkdirSync,writeFileSync,readdirSync} from "node:fs"
import {tmpdir} from "node:os"
import {join,resolve} from "node:path"
import {fileURLToPath} from "node:url"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"

process.chdir(fileURLToPath(new URL(".",import.meta.url)))
const visual="../../dsh-pulse/visual"
const sources=["Live.cs", visual+"/SightFrame.cs",visual+"/SightWindow.cs"]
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
  const scratch=mkdtempSync(join(tmpdir(),"pulse-pacing-")),exe=join(scratch,"PacingLive.exe")
  try{
    const build=spawnSync(join(fx,"csc.exe"),["/nologo","/utf8output","/codepage:65001","/platform:x64","/optimize+",
      "/out:"+exe,...refs.map(p=>"/r:"+p),...sources.map(f=>resolve(f))],{encoding:"utf8",windowsHide:true,timeout:15000})
    if(build.status!==0)throw build.error||Error(build.stdout+build.stderr)
    const result=spawnSync("python",["-I","-B","live.py",exe,resolve(folder)],{input:JSON.stringify(plan),
      windowsHide:true,encoding:"utf8",timeout:22000+plan.length*1200})
    if(result.status!==0)throw result.error||Error(result.stderr+result.stdout)
    return JSON.parse(result.stdout)
  }finally{
    if(existsSync(exe))unlinkSync(exe)
    rmdirSync(scratch)
  }
}

export const cases=["idle","flow","wake","zoom","cross","cover","decoy","lag","stop"]
export const policies=["panel","fast","adaptive"]
export function plan(repeats){
  let x=repeats===30?82937:138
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

function main(){
  const [mode,dir]=process.argv.slice(2)
  assert.ok(["pilot","capture","verify"].includes(mode) && dir,"node bench.mjs pilot|capture|verify <folder>")
  const sha=n=>createHash("sha256").update(readFileSync(n)).digest("hex")
  const archived=new Map([[visual+"/pacing.py","pacing.py"],["live.py","live.py"],["bench.mjs","bench.mjs"]])
  const hashes=(names,legacy)=>Object.fromEntries(names.map(n=>{
    const source=legacy && archived.has(n)?join("frozen","online01",archived.get(n)+".txt"):n
    return [n,sha(source)]
  }))
  const inputs=(legacy=false)=>hashes([...sources, "live.py", "bench.mjs", "PROTOCOL.zh.md",
    ...["pacing.py","motion.py","track.py"].map(n=>visual+"/"+n)],legacy)
  const files=()=>Object.fromEntries(["app.jsonl","trace.jsonl","raw.gz"].map(n=>[n,sha(join(dir,n))]))
  const manifest=join(dir,"manifest.json")
  const prior=mode==="verify"?JSON.parse(readFileSync(manifest)):null
  const snapshot=inputs(prior!==null && !Object.hasOwn(prior,"version"))
  if(mode!=="verify"){
    const repeats=mode==="pilot"?1:30
    const meta=capture(dir,plan(repeats))
    assert.deepEqual(snapshot,inputs())
    writeFileSync(manifest,JSON.stringify({version:2,repeats,meta,node:process.version,sources:snapshot,files:files()},null,2)+"\n",{flag:"wx"})
  }
  const info=prior??JSON.parse(readFileSync(manifest))
  assert.ok(!Object.hasOwn(info,"version") || info.version===2,"unknown capture format")
  assert.deepEqual(info.sources,snapshot);assert.deepEqual(info.files,files())
  assert.equal(plan(info.repeats).length,info.meta.trials)
  console.log(JSON.stringify(info.meta))
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url))main()
