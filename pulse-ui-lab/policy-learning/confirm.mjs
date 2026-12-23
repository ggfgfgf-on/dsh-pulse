import {writeFile,readFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {gzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {compile} from "../../dsh-pulse/bridge.js"
import {train,trial,seal,sha} from "./capture.mjs"
async function current(){
  const s=await seal();for(const f of ["CHECK.zh.md","confirm.mjs"])s[f]=sha(await readFile(f));return s
}
if(process.argv[2]==="seal")await writeFile("check-lock.json",JSON.stringify(await current(),null,2),{flag:"wx"})
const locked=await readFile("check-lock.json");assert.deepEqual(await current(),JSON.parse(locked))
const binary=await compile("--policy-trial"),root=await mkdtemp(join(tmpdir(),"pulse35-check-")),rows=[]
const cfg=JSON.parse(await readFile("plan.json"))
const file=async (n,b)=>writeFile(n,b,{flag:"wx"})
const cases=[...[10,11].flatMap(v=>[0,1,2].flatMap(i=>[0,1,2].map(j=>[i,v,["fast","careful","speed"][(i+j+v)%3]]))),
  [0,4,"speed"],[0,5,"speed"],[0,1,"speed"],[0,2,"speed"],[0,3,"speed"]]
try{
  const training=await train(binary.exe,root);await file("check-training.json",JSON.stringify(training,null,1))
  for(const [size,variant,method]of cases){
    const seed=cfg.seeds.check+size
    const run=await trial(binary.exe,root,training.keys,seed,size,method,variant)
    const n=`check-${size}-${method}-${variant}.run.gz`,b=gzipSync(JSON.stringify({seed,size,method,variant,run,lock:sha(locked)}))
    await file(n,b);rows.push({seed,size,method,variant,file:n,hash:sha(b)})
  }
  assert.deepEqual(await current(),JSON.parse(locked));await file("check-capture.json",JSON.stringify(rows,null,1))
}finally{await binary.clear();await rm(root,{recursive:true,force:true,maxRetries:4})}
