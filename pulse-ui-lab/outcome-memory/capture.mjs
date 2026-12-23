import assert from "node:assert/strict"
import {readFile,writeFile,rm,access} from "node:fs/promises"
import {gzipSync} from "node:zlib"
import {spawn} from "node:child_process"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {createInterface} from "node:readline"
import {createHash} from "node:crypto"
import {buildDir,compile} from "../../dsh-pulse/authoring/sense/native.js"

const local=n=>fileURLToPath(new URL(n,import.meta.url)),plan=JSON.parse(await readFile("plan.json"))
const sha=async n=>createHash("sha256").update(await readFile(local(n))).digest("hex")
const sources=["ReceiptPanel.cs","../../dsh-pulse/native/Window.cs"]
const fx=join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/WPF")
const refs=["System.Drawing.dll","System.Windows.Forms.dll","System.Web.Extensions.dll",
    ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(n=>join(fx,n+".dll"))]

async function capture(exe,name){
  assert.ok(Object.hasOwn(plan.seed,name))
  const target=local(name+"-views.json.gz")
  await assert.rejects(access(target),e=>e.code==="ENOENT")
  const batch=JSON.parse(await readFile(name+"-visible.json"))
  if(["first","second"].includes(name))assert.equal(batch.seal,await sha("seal.json"))
  assert.equal(batch.split,name);assert.equal(batch.records.length,plan.groups[name])
  const inputs=[]
  for(const group of batch.records)for(const tick of group){
    const text=tick.map(o=>String(o.symbol)+[null,"refused","applied"].indexOf(o.ack)).join("")
    assert.match(text,/^(?:[0123][012]){8}$/);inputs.push((name==="second"?"1":"0")+text)
  }
  const child=spawn(exe,[],{windowsHide:true,timeout:70000,stdio:["pipe","pipe","inherit"]})
  const closed=new Promise((ok,bad)=>{child.once("close",ok);child.once("error",bad)})
  const reader=createInterface({input:child.stdout});const output=[]
  try{
    child.stdin.on("error",()=>{});child.stdin.end(inputs.join("\n")+"\n")
    for await(const line of reader){const frame=JSON.parse(line);assert.equal(frame.seq,output.length+1);output.push(frame)}
    assert.equal(await closed,0);assert.equal(output.length,inputs.length)
    const hashes=Object.fromEntries(await Promise.all([...sources,"capture.mjs",name+"-visible.json"].map(async f=>[f,await sha(f)])))
    await writeFile(target,gzipSync(JSON.stringify({split:name,hashes,output})),{flag:"wx"})
    console.log(name,output.length,"captured",output.reduce((n,f)=>n+f.attempt,0),"stale paints skipped")
  }finally{if(child.exitCode===null)child.kill();await closed;reader.close()}
}
const dir=await buildDir()
try{
  const exe=await compile(dir,"ReceiptPanel",sources.map(local),refs)
  for(const split of process.argv.slice(2))await capture(exe,split)
}finally{await rm(dir,{recursive:true,force:true,maxRetries:4})}
