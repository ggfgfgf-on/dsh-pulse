import {writeFile,readFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {gzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {compile} from "../../dsh-pulse/bridge.js"
import {train,trial,seal,sha} from "./capture.mjs"
async function current(){
  const s=await seal();for(const f of ["FINAL.zh.md","final.mjs"])s[f]=sha(await readFile(f));return s
}
if(process.argv[2]==="seal")await writeFile("final-lock.json",JSON.stringify(await current(),null,2),{flag:"wx"})
const locked=await readFile("final-lock.json");assert.deepEqual(await current(),JSON.parse(locked))
const binary=await compile("--stage-trial"),root=await mkdtemp(join(tmpdir(),"pulse37-final-")),rows=[]
const cfg=JSON.parse(await readFile("plan.json"))
const file=async (n,b)=>writeFile(n,b,{flag:"wx"})
const cases=[0,1,2].flatMap(i=>[0,1].map(j=>[i,13,["variants","memory"][(i+j)%2]]))
try{
  const training=await train(binary.exe,root);await file("final-training.json",JSON.stringify(training,null,1))
  for(const [size,variant,method]of cases){
    const seed=37600+size
    const run=await trial(binary.exe,root,training.keys,seed,size,method,variant)
    const n=`final-${size}-${method}-${variant}.run.gz`,b=gzipSync(JSON.stringify({seed,size,method,variant,run,lock:sha(locked)}))
    await file(n,b);rows.push({seed,size,method,variant,file:n,hash:sha(b)})
  }
  assert.deepEqual(await current(),JSON.parse(locked));await file("final-capture.json",JSON.stringify(rows,null,1))
}finally{await binary.clear();await rm(root,{recursive:true,force:true,maxRetries:4})}
