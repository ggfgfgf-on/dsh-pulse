import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
const base="../stage-memory/",hash=b=>createHash("sha256").update(b).digest("hex")
const release=await readFile(base+"release.json"),manifest=JSON.parse(release)
async function checked(n){const b=await readFile(base+n);assert.equal(hash(b),manifest.evidence[n]);return b}
const examples=[]
for(const group of ["first","second","covered"]){
  for(const item of JSON.parse(await checked(group+"-capture.json"))){
    if(item.method!=="memory")continue
    const b=await checked(item.file);assert.equal(hash(b),item.hash)
    const r=JSON.parse(gunzipSync(b)).run,gate=new LocalReaction(r.rule),ordinals=[],rows=[];let prev=0
    const px=new Map(r.samples.map(v=>[v.acquired,v])),paint=new Map(r.truth.paints.map(t=>[t.serial,t]))
    const test=r.truth.truth.find(t=>t.mode===9)
    for(const e of r.events.slice(0,r.final.frames)){
      const gap=prev!==e.skip;prev=e.skip
      const fired=gate.step(e.state,e.acquired-r.origin,e.received-Math.min(e.acquired,e.stamp),undefined,e.quality,gap,e.stamp-r.origin,e.rejectedBy,undefined,undefined,e.stage)
      if(fired)ordinals.push(e.ordinal)
      const sample=px.get(e.acquired),frame=sample.valid&&paint.get(sample.serial)
      if(frame?.mark===test.token)rows.push({ordinal:e.ordinal,ms:+(e.stamp-r.origin-test.start).toFixed(3),stage:e.stage,state:e.state,quality:e.quality,gap,fire:fired})
    }
    assert.deepEqual(ordinals,r.notices.map(v=>v.ordinal));const hit=rows.filter(t=>t.fire);assert.equal(hit.length,1)
    const notice=r.notices.find(n=>n.ordinal===hit[0].ordinal),reply=r.truth.receipts.find(v=>v.seq===notice.seq)
    assert.equal(reply.current,test.token);assert.equal(reply.result,"rejected");assert.equal(notice.route,"primary")
    assert.ok(rows.every(v=>v.quality==="ok"&&!v.gap));assert.deepEqual([...new Set(rows.map(v=>v.stage))],[1,2,3])
    examples.push({group,seed:r.seed,size:r.size,token:test.token,rows,reply:reply.result,identity:"unknown"})
  }
}
assert.equal(examples.length,9);const result={source:hash(release),examples}
if(process.argv[2]==="record")await writeFile("previous-cases.json",JSON.stringify(result,null,1)+"\n",{flag:"wx"});else assert.deepEqual(result,JSON.parse(await readFile("previous-cases.json")))
console.log(examples.length,"complete visual paths; application rejected",examples.filter(t=>t.reply==="rejected").length)
