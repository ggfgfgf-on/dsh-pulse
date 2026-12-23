import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gzipSync,gunzipSync} from "node:zlib"
import {compile} from "../../dsh-pulse/bridge.js"
import {trial,seal,sha} from "./capture.mjs"

async function current(){
  const snapshot=await seal()
  for(const file of ["CHECK.zh.md","confirm.mjs"])snapshot[file]=sha(await readFile(file))
  return snapshot
}
if(process.argv[2]==="seal")await writeFile("check-lock.json",JSON.stringify(await current(),null,2),{flag:"wx"})
const locked=await readFile("check-lock.json");assert.deepEqual(await current(),JSON.parse(locked))
const binary=await compile("--integrity-trial"),index=[]
try{
  for(const [size,method,variant] of [[0,"both",10],[0,"then",5],[1,"then",5],[2,"then",5],[2,"both",0],[0,"both",1],[0,"both",2],[0,"anchor",8],[0,"anchor",9]]){
    const seed=31400+size
    const file=`check-${size}-${method}-${variant}.run.gz`;let data,bytes
    try{bytes=await readFile(file);data=JSON.parse(gunzipSync(bytes))}catch(e){
      if(e.code!=="ENOENT")throw e
      const run=await trial(binary.exe,seed,size,method,variant)
      data={seed,method,size,variant,run,lock:sha(locked)};bytes=gzipSync(JSON.stringify(data));await writeFile(file,bytes,{flag:"wx"})
    }
    assert.equal(data.lock,sha(locked));assert.equal(data.seed,seed);assert.equal(data.variant,variant);assert.equal(data.method,method)
    index.push({seed,method,size,variant,file,hash:sha(bytes)})
  }
  assert.deepEqual(await current(),JSON.parse(locked));await writeFile("check-capture.json",JSON.stringify(index,null,1),{flag:"wx"})
}finally{await binary.clear()}
