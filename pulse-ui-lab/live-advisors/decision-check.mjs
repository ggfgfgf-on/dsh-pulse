import {readFile,writeFile,mkdtemp,mkdir,cp,rm} from "node:fs/promises"
import {fileURLToPath,pathToFileURL} from "node:url"
import {join} from "node:path"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {previewAdvisor} from "../../dsh-pulse/authoring/sense/advisors.js"

const plugin=fileURLToPath(new URL("../../dsh-pulse",import.meta.url))
const missing=await mkdtemp(join(plugin,".clock-guard-"));const out={missing:0,stopped:0,checked:0,decisions:{}}
const signal=(seq,grid,at=0)=>({kind:"observe",grid,id:1,acquired:at-5,sent:at-3,seq,workMs:5})
const blank=Array(16).fill(.122)
try{
  const suite="authoring/sense"
  await mkdir(join(missing,suite),{recursive:true})
  for(const file of ["duplex.js","periodic.js","advisors.js","native.js"]){
    await cp(join(plugin,suite,file),join(missing,suite,file))
  }
  const cold=await import(pathToFileURL(join(missing,suite,"advisors.js")))
  for(const policy of ["periodic","event"]){
    const got=[],m=cold.previewAdvisor(policy,v=>got.push(v),()=>5)
    assert.equal(m.receive(signal(1,blank,5)).reason,"missing");assert.equal(got[0].interval,80);out.missing++
    assert.equal(cold.samplingCatalog().find(r=>r.policy===policy).available,false)
  }
}finally{await rm(missing,{recursive:true,force:true,maxRetries:3})}
for(const name of ["first","second"]){
  const raw=JSON.parse(gunzipSync(await readFile(name+"-panel.json.gz")))
  let count=0
  for(const trial of raw.trials){
    const policy=trial.arm;if(!["periodic","event"].includes(policy))continue
    let now=0;const received=[];const ctrl=previewAdvisor(policy,x=>received.push(x),()=>now)
    for(const r of trial.ledger){
      now=r.received;const input={...signal(r.seq,r.grid,now),sent:r.ready,workMs:r.work,acquired:r.t}
      const step=ctrl.receive(input);assert.equal(step.interval,r.next);assert.equal(step.reason,r.reason);count++
      assert.deepEqual(Object.keys(received.at(-1)).sort(),["id","interval","kind","seq"])
    }
    ctrl.receive({id:2,kind:"cut"});ctrl.receive(signal(10000,blank,now))
    assert.equal(received.length,trial.ledger.length);out.stopped++
  }
  out.decisions[name]=count;out.checked+=count
}
console.log(out)
if(process.argv[2]==="record")await writeFile("replayed.json",JSON.stringify(out,null,2),{flag:"wx"})
else assert.deepEqual(JSON.parse(await readFile("replayed.json")),out)
