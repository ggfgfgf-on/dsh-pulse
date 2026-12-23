import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {estimate} from "./simple.mjs"

const load=async name=>JSON.parse(await readFile(name+".json"))
const model=await load("model"),domain=model.domain
const run=q=>estimate({model,domain,cases:[q]}).results[0]
const summaries={}
for(const name of ["first","second"]){
  const all=await load(name+"-inputs"),events=await load(name+"-events")
  const data={prefixes:0,crossedKeys:0,conflicts:0,visualChangeWithoutAck:0,unknownAfterSilence:0}
  for(let i=0;i<all.length;i++){
    for(const [k,q] of all[i].entries()){
      const output=run(q),full=events[i].entries[k%4]
      assert.deepEqual(output,run({...q,frames:full.frames,receipt:full.receipt}))
      data.prefixes++
      if(q.atMs!==200 || q.action==="coast")continue
      const forged={key:q.key+"-old",value:"applied",receivedMs:162}
      const mixed=run({...q,receipt:forged});assert.equal(mixed.status,"abstain")
      assert.equal(mixed.reason,"receipt-binding");assert.ok(!Object.hasOwn(mixed,"estimateX"));data.crossedKeys++
      const visual=run({...q,receipt:null})
      assert.ok(!visual.receipt);assert.ok(!visual.status.startsWith("reported-"))
      if(visual.status==="motion-change"){
        data.visualChangeWithoutAck++
        const conflict=run({...q,receipt:{key:q.key,value:"refused",receivedMs:165}})
        assert.equal(conflict.status,"abstain");assert.equal(conflict.reason,"conflict")
        assert.ok(!Object.hasOwn(conflict,"estimateX"));data.conflicts++
      }
      const silent=run({...q,receipt:null,frames:[]})
      assert.equal(silent.status,"pending");assert.equal(silent.receipt,null);data.unknownAfterSilence++
    }
  }
  summaries[name]=data
}
if(process.argv[2]==="record")await writeFile("stress.json",JSON.stringify(summaries,null,2),{flag:"wx"})
else assert.deepEqual(summaries,await load("stress"))
console.log(JSON.stringify(summaries))
