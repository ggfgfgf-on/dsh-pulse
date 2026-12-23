import assert from "node:assert/strict"
import {readFile,writeFile,mkdtemp,cp,mkdir,rm} from "node:fs/promises"
import {join} from "node:path"
import {fileURLToPath,pathToFileURL} from "node:url"
import {createHash} from "node:crypto"
import {open} from "../authoring/host.mjs"
import {tmpdir} from "node:os"

const dir=fileURLToPath(new URL(".",import.meta.url)),files=join(dir,"../../dsh-pulse")
const read=async p=>JSON.parse(await readFile(join(dir,p)))
const hash=async p=>createHash("sha256").update(await readFile(p)).digest("hex")
const locked=await read("../review-loop/release.json"),snap=await read("before15.json")
const product=Object.keys(locked).concat(["authoring/sense/echo.js","authoring/sense/alignment.js","authoring/sense/structured.js","authoring/sense/history.js","authoring/sense/candidate.js","authoring/sense/ct01.json","authoring/sense/loop02.json","authoring/sense/dual2.json","authoring/sense/dual2.f32","test/candidates.test.js","test/structured.test.js","test/sound-evidence.test.js","test/review.test.js"])
const results={}
for(const name of new Set(product)){
  results[name]=await hash(join(files,name))
  if(name in locked && results[name]!==locked[name]){
    // Earlier manifests hash logical lines; this release records raw bytes.
    const previous=snap[name]?snap[name].join("\n"):(await readFile(join(files,name),"utf8")).replaceAll("\r\n","\n").replace(/\n$/,"")
    assert.equal(createHash("sha256").update(previous).digest("hex"),locked[name],name)
  }
}
const trial=await mkdtemp(join(files,".missing-clock-"))
const root=await mkdtemp(join(tmpdir(),"pulse-clock-"))
let host
try{
  // A separate module graph with no weight files exercises a real missing dependency.
  await mkdir(join(trial,"authoring","sense"),{recursive:true})
  for(const name of ["timeline","candidate","duplex","echo","acoustics"]){
    const path="authoring/sense/"+name+".js";await cp(join(files,path),join(trial,path))
  }
  await cp(join(files,"servo.js"),join(trial,"servo.js"))
  const poor=await import(pathToFileURL(join(trial,"authoring/sense/timeline.js")))
  const sample={frames:[{atMs:0,vision:Array(16).fill(.22)}]}
  const signal=AbortSignal.timeout(9000);const evidence={}
  host=await open(root,"fixture:clocks")
  const tool=host.ctx.tools.get("pulse_sense",host.agent)
  for(const policy of ["duplex","dual2","ct01","loop02"]){
    const request={action:"replay",policy,input:sample}
    const fallback=await poor.replay(request,signal)
    assert.equal(fallback.sampling.interval,80);assert.equal(fallback.sampling.reason,"weights-unavailable")
    const current=await tool.execute(request,{agent:host.agent,signal})
    assert.equal(current.sampling.fallback,false);evidence[policy]=[current.sampling.interval,fallback.sampling.interval]
  }
  const seal={version:15,files:results,clockAndFallbackMs:evidence}
  if(process.argv[2]==="record")await writeFile(join(dir,"release.json"),JSON.stringify(seal,null,2)+"\n",{flag:"wx"})
  else assert.deepEqual(await read("release.json"),seal)
  console.log(Object.keys(results).length,evidence)
}finally{
  if(host)await host.close()
  for(const folder of [root,trial])await rm(folder,{recursive:true,force:true,maxRetries:4})
}
