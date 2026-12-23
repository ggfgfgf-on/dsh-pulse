import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join,resolve} from "node:path"
import {execFile} from "node:child_process"
import {promisify} from "node:util"
import assert from "node:assert/strict"
const run=promisify(execFile),dir=await mkdtemp(join(tmpdir(),"pulse37-anchor-"))
const output={}
const primary="../../dsh-pulse/native/Exemplar.cs"
const before=JSON.parse(await readFile("capture-version.json"))[primary].join("\n")
const after=await readFile(primary,"utf8")
const csc=join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/csc.exe")
async function check(kind,source){
  const file=join(dir,kind+".cs"),exe=join(dir,kind+".exe"),body=source.slice(0,source.indexOf("sealed partial class Studio"))
  assert.ok(body.endsWith("\n"));await writeFile(file,body,{flag:"wx"})
  await run(csc,["/nologo","/optimize+","/codepage:65001","/out:"+exe,"/r:System.Web.Extensions.dll",file,resolve("StageCheck.cs")],{timeout:12000})
  const r=await run(exe,[],{timeout:4000}).catch(err=>({stdout:"",stderr:err.stderr}))
  if(kind==="prior"){assert.match(r.stderr,/54[.,]167: 0 ambiguous wanted 1 ambiguous/);output.prior="cross-round rejection reproduced"}
  else {assert.ok(r.stdout.startsWith("passed:"),r.stderr);output.final=r.stdout.trim()}
}
async function previous(){
  const source=before.slice(0,before.indexOf("sealed partial class Studio"))
  assert.ok(source.includes("internal sealed class Exemplar"))
  await check("prior",before);await check("fixed",after)
}
try{await previous();if(process.argv[2]==="record")await writeFile("anchor.json",JSON.stringify(output,null,1)+"\n",{flag:"wx"});else assert.deepEqual(output,JSON.parse(await readFile("anchor.json")));console.log(output)}
finally{await rm(dir,{recursive:true,force:true,maxRetries:4})}
