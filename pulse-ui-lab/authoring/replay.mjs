import assert from "node:assert/strict"
import {readFile, mkdtemp, rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {spawnSync} from "node:child_process"
import {createHash} from "node:crypto"
import {join,basename,dirname} from "node:path"
import {fileURLToPath} from "node:url"
import {open} from "./host.mjs"
import {holdout} from "./fixture.mjs"

const here=fileURLToPath(import.meta.url)
const read=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),"utf8"))
const frozen=await read("./frozen.json"),trial=await read("./trial.json")
async function verifyCore() {
  // Keep the original authoring manifest; replay against the current plugin,
  // including the observation modules loaded by the entry point.
  assert.deepEqual(trial.core,frozen)
  const original=await read("./release.json")
  assert.deepEqual(Object.keys(original),Object.keys(frozen))
  const release=await read("../review-loop/release.json")
  for (const file of Object.keys(original)) assert.ok(Object.hasOwn(release,file))
  for (const [path,hash] of Object.entries(release)) {
    const bytes=await readFile(new URL("../../dsh-pulse/"+path,import.meta.url))
    const body=path.endsWith(".f32")?bytes:bytes.toString("utf8").replaceAll("\r\n","\n").replace(/\n$/,"")
    assert.equal(createHash("sha256").update(body).digest("hex"),hash,path)
  }
}

async function play(root,phase) {
  const host=await open(root)
  const tags=new Map()
  let held=0, positives=0, calls=0
  try {
    if(phase==="resume"){
      const listing=await host.call({action:"list"})
      assert.equal(listing.total,2)
      for(const item of listing.items) {
        const found=await host.call({action:"read",id:item.id,rev:item.active})
        tags.set(found.id,found.tag)
        const saved=trial.attempts.filter(s=>s.request.action==="draft"&&s.request.id===item.id)
        assert.equal(found.version.source,saved.at(-1).request.source)
      }
    }
    const pivot=trial.attempts.findIndex(s=>s.phase.startsWith("heldout:"))
    const work=phase==="create" ? trial.attempts.slice(0,pivot) : trial.attempts.slice(pivot)
    for(const {request,expected,phase:name} of work) {
      const args={...request}
      if(!["list","read"].includes(args.action))args.base=tags.get(args.id)??"new"
      if(name.startsWith("heldout:")){
        const sample=holdout(trial.seed+held++)
        assert.equal(name,"heldout:"+sample.name)
        assert.deepEqual(expected.value,sample.expected)
        if(sample.expected!==null) positives++
        args.input=sample.input
      }
      calls++
      if(name==="block-dependency-drift"){
        const blocked=await host.call({action:"read",id:args.id})
        assert.equal(blocked.runnable,false)
        assert.equal(blocked.dependency.current,3)
        assert.equal(blocked.dependency.pinned,1)
        await assert.rejects(host.call(args),/Driver is inactive or changed/)
        continue
      }
      const result=await host.call(args)
      if(result.tag)tags.set(result.id,result.tag)
      for(const [key,value] of Object.entries(expected)) assert.deepEqual(result[key],value,name+"/"+key)
    }
    if(phase==="resume"){
      assert.equal(held,trial.heldOut)
      assert.equal(positives,12)
    }
    console.log(phase, {calls,held,positives,paused:held-positives})
  } finally {await host.close()}
}

await verifyCore()
if(process.argv.length===2){
  const root=await mkdtemp(join(tmpdir(),"pulse-authoring-"))
  try {
    for(const stage of ["create","resume","other"]){
      const child=spawnSync(process.execPath,[here,stage,root],{stdio:"inherit",timeout:30000})
      if(child.error)throw child.error
      assert.equal(child.status,0,stage)
    }
    await verifyCore()
    console.log("OK: unchanged core; fresh process + workspace isolation + rollback")
  } finally {
    assert.equal(dirname(root),tmpdir())
    assert.match(basename(root),/^pulse-authoring-[A-Za-z0-9]{6}$/)
    await rm(root,{recursive:true,force:true})
  }
}else{
  const [, ,stage,root]=process.argv
  assert.equal(dirname(root),tmpdir())
  assert.match(basename(root),/^pulse-authoring-[A-Za-z0-9]{6}$/)
  if(stage==="other"){
    const other=await open(root,"different")
    try{assert.equal((await other.call({action:"list"})).total,0)}finally{await other.close()}
  }else{
    assert.ok(["create","resume"].includes(stage))
    await play(root,stage)
  }
}
