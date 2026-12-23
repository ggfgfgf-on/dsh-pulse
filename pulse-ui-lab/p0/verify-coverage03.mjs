// Verify the previous sweep against its own source bytes, not a changed live plugin.
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {mkdtemp,readFile,writeFile,mkdir,rm} from "node:fs/promises"
import {dirname,join} from "node:path"
import {tmpdir} from "node:os"
import {spawnSync} from "node:child_process"

const ref=new URL("../multimodal/coverage/",import.meta.url)
const old=JSON.parse(await readFile(new URL("before04.json",import.meta.url)))
const record=JSON.parse(await readFile(new URL("details.json",ref)))
const dir=await mkdtemp(join(tmpdir(),"pulse-coverage03-"))
const cwd=join(dir,"pulse-ui-lab","multimodal","coverage")
const names=["sweep.mjs","PROTOCOL.zh.md","sweep.json","details.json","../../../dsh-pulse/servo.js",
  ...["duplex.js","dual1.f32","dual1.json","acoustics.js"].map(n=>"../../../dsh-pulse/authoring/sense/"+n)]
assert.deepEqual(Object.keys(record.frozen).sort(),names.filter(n=>!["sweep.json","details.json"].includes(n)).sort())
assert.ok(!process.argv[2])
const run=async()=>{
  for(const file of names){
    const dest=join(cwd,file)
    const data=file.endsWith("/acoustics.js")?Buffer.from(old["authoring/sense/acoustics.js"].join("\n")+"\n"):await readFile(new URL(file,ref))
    if(record.frozen[file])assert.equal(createHash("sha256").update(data).digest("hex"),record.frozen[file],file)
    await mkdir(dirname(dest),{recursive:true})
    await writeFile(dest,data,{flag:"wx"})
  }
  await writeFile(join(dir,"package.json"),JSON.stringify({type:"module"}),{flag:"wx"})
  const processResult=spawnSync(process.execPath,["sweep.mjs"],{cwd,stdio:"inherit",timeout:85000})
  if(processResult.error)throw processResult.error
  assert.equal(processResult.status,0)
}
try{await run()}finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
