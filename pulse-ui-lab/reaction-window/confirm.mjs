import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gzipSync,gunzipSync} from "node:zlib"
import {compile} from "../../dsh-pulse/bridge.js"
import {trial,seal,sha} from "./capture.mjs"

async function current(){
  const snapshot=await seal()
  for(const file of ["CONFIRM.zh.md","confirm.mjs"])snapshot[file]=sha(await readFile(file))
  return snapshot
}
if(process.argv[2]==="seal")await writeFile("check-lock.json",JSON.stringify(await current(),null,2),{flag:"wx"})
const locked=await readFile("check-lock.json");assert.deepEqual(await current(),JSON.parse(locked))
const binary=await compile("--react-trial"),index=[]
try{
  for(const size of [2,3])for(const [i,method]of ["direct","rapid","crop","quickCrop"].entries()){
    const seed=30400+size
    for(const variant of ((size+i)%2?[5,0]:[0,5])){
      const file=`check-${size}-${method}-${variant}.run.gz`;let data,bytes
      try{bytes=await readFile(file);data=JSON.parse(gunzipSync(bytes))}catch(e){
        if(e.code!=="ENOENT")throw e
        const run=await trial(binary.exe,seed,size,method,variant)
        data={seed,method,size,variant,run,lock:sha(locked)};bytes=gzipSync(JSON.stringify(data));await writeFile(file,bytes,{flag:"wx"})
      }
      assert.equal(data.lock,sha(locked));assert.equal(data.seed,seed);assert.equal(data.variant,variant);assert.equal(data.method,method)
      index.push({seed,method,size,variant,file,hash:sha(bytes)})
    }
  }
  assert.deepEqual(await current(),JSON.parse(locked));await writeFile("check-capture.json",JSON.stringify(index,null,1),{flag:"wx"})
}finally{await binary.clear()}
