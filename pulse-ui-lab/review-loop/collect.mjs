import assert from "node:assert/strict"
import {readFile,writeFile,rm,access} from "node:fs/promises"
import {gzipSync} from "node:zlib"
import {spawn} from "node:child_process"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {createInterface} from "node:readline"
import {createHash} from "node:crypto"
import {buildDir,compile} from "../../dsh-pulse/authoring/sense/native.js"

const split=process.argv[2], local=n=>fileURLToPath(new URL(n,import.meta.url))
const plan=JSON.parse(await readFile(local("plan.json")))
assert.ok(Object.hasOwn(plan.seed,split))
const out=local(`${split}.json.gz`)
await assert.rejects(access(out),e=>e.code==="ENOENT")
const files=["ReviewBoard.cs","../../dsh-pulse/native/Window.cs"]
const sha=async n=>createHash("sha256").update(await readFile(local(n))).digest("hex")
const digest=async()=>Object.fromEntries(await Promise.all([...files,"plan.json","PROTOCOL.zh.md","collect.mjs","../../dsh-pulse/authoring/sense/native.js"].map(async n=>[n,await sha(n)])))
const hashes=await digest()
let seal=null
if(["first","second"].includes(split)){
  const frozen=JSON.parse(await readFile(local("seal.json")))
  for(const [n,h] of Object.entries(frozen.files))assert.equal(await sha(n),h,n)
  seal=await sha("seal.json")
}
const dir=await buildDir()
const desktop=join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/WPF")
const refs=["System.Drawing.dll","System.Windows.Forms.dll","System.Web.Extensions.dll",
  ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(desktop,n+".dll"))]
let child
try{
  const exe=await compile(dir,"ReviewBoard",files.map(local),refs)
  child=spawn(exe,[split,String(plan.seed[split]),String(plan.groups[split])],{windowsHide:true,timeout:230000,stdio:["ignore","pipe","inherit"]})
  const done=new Promise((ok,bad)=>{child.once("close",ok);child.once("error",bad)})
  const rows=[];let timing
  const lines=createInterface({input:child.stdout})
  for await(const line of lines){
    const record=JSON.parse(line)
    if(record.count){timing=record;continue}
    assert.equal(record.seed,plan.seed[split]+plan.stride*rows.length);rows.push(record)
  }
  assert.equal(await done,0);assert.equal(rows.length,plan.groups[split]);assert.equal(timing.count,rows.length)
  assert.deepEqual(hashes,await digest())
  await writeFile(out,gzipSync(JSON.stringify({split,hashes,seal,timing,rows})),{flag:"wx"})
  console.log({split,groups:rows.length,frames:timing.costs.length,ms:timing.elapsed,peak:timing.peak})
}finally{
  if(child && child.exitCode===null && !child.killed)child.kill()
  await rm(dir,{recursive:true,force:true,maxRetries:4})
}
