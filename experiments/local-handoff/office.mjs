import {compile} from "../../bridge.js"
import {execFile} from "node:child_process"
import {promisify} from "node:util"
import {dirname,join} from "node:path"
import {createHash} from "node:crypto"
import {readFile,mkdir,copyFile,writeFile,readdir} from "node:fs/promises"
import {constants} from "node:fs"
import assert from "node:assert/strict"

assert.equal(process.argv[2],"--isolated-office")
const {exe,clear}=await compile("--delivery-check"),dir=dirname(exe),run=promisify(execFile)
const out=new URL("../../results/field-64/",import.meta.url),stats={}
const hashes=()=>Promise.all(["original","new"].map(async n=>createHash("sha256").update(await readFile(join(dir,n+".xlsx"))).digest("hex")))
async function check(action,expected=0){
  try{
    const {stdout}=await run(exe,[action],{cwd:dir,timeout:36000,windowsHide:true})
    assert.equal(expected,0);const lines=stdout.trim().split(/\r?\n/)
    const owned=lines.find(x=>/^owned:[0-9]+$/.test(x))
    if(owned)await run(exe,[owned.replace("owned:","wait:")],{cwd:dir,timeout:16000,windowsHide:true})
    stats[action]=JSON.parse(lines.filter(l=>l.startsWith("{")).at(-1))
    console.log(action,JSON.stringify(stats[action]))
  }catch(e){
    if(!expected||e.code!==expected)throw e
    stats[action]={exit:e.code};console.log(action,e.code)
  }
}
try{
  await check("create");const before=await hashes()
  await check("preview");await check("exercise");await check("before",71);await check("after",72)
  await check("reopen");await check("word")
  assert.deepEqual(await hashes(),before);stats.inputsUnchanged=true
  const pins=await readdir(join(dir,"receipts"))
  assert.equal(pins.filter(f=>f.endsWith(".ok")).length,1)
  assert.equal(pins.filter(f=>f.endsWith(".intent")).length,4)
  for(const name of pins)assert.match(await readFile(join(dir,"receipts",name),"ascii"),/^[a-f0-9]{40}:[A-F0-9]{64}$/)
  stats.receipts={intents:4,completed:1,metadataOnly:true}
  await check("history")
  await check("ui-cancel")
  await check("sources");assert.deepEqual(await hashes(),before)
  if(process.argv.includes("--review-evidence")){
    const root=new URL("../../../pulse-research-release/dev64/review-final/",import.meta.url);await mkdir(root,{recursive:true})
    for(const n of ["review.png","changed.png"])await copyFile(join(dir,n),new URL(n,root),constants.COPYFILE_EXCL)
  }
  if(process.argv.includes("--record")){
    await mkdir(out,{recursive:true});await writeFile(new URL("delivery-review.json",out),JSON.stringify(stats,null,2)+"\n",{flag:"wx"})
  }
  if(process.argv.includes("--samples")){
    const root=new URL("../../../pulse-research-release/dev64/delivery/",import.meta.url);await mkdir(root,{recursive:true})
    for(const n of ["original.xlsx","new.xlsx","preview.png","result.docx"])await copyFile(join(dir,n),new URL(n,root),constants.COPYFILE_EXCL)
  }
}finally{await clear()}
