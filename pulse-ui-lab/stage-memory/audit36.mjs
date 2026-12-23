import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
const hash=b=>createHash("sha256").update(b).digest("hex")
const dir="../context-policy/",manifest=await readFile(dir+"release.json"),ref=JSON.parse(manifest)
async function get(n){const b=await readFile(dir+n);assert.equal(hash(b),ref.evidence[n]);return b}
const score=JSON.parse(await get("results.json")),summary={},misses=[]
for(const group of ["first","second","drift"]){
  for(const item of JSON.parse(await get(group+"-capture.json"))){
    const b=await get(item.file);assert.equal(hash(b),item.hash);const r=JSON.parse(gunzipSync(b)).run
    const row=score[group].find(x=>x.method===r.method&&x.seed===r.seed)
    const gate=new LocalReaction(r.rule),trace=[],triggers=[];let prev=0
    const px=new Map(r.samples.map(t=>[t.acquired,t])),paints=new Map(r.truth.paints.map(t=>[t.serial,t]))
    for(const e of r.events.slice(0,r.final.frames)){
      const a=px.get(e.acquired),d=a.valid?paints.get(a.serial):null,zero=Math.min(e.acquired,e.stamp),gap=e.skip!==prev;prev=e.skip
      const fired=gate.step(e.state,e.acquired-r.origin,e.received-zero,undefined,e.quality,gap,e.stamp-r.origin,e.rejectedBy,e.grade,e.sent-zero)
      if(fired)triggers.push(e.ordinal)
      trace.push({n:e.ordinal,ms:e.stamp-r.origin,token:d?.mark??null,phase:d?.display??null,state:e.state,quality:e.quality,grade:e.grade,reason:e.rejectedBy??null,gap,outcome:gate.outcome,decision:gate.budget.decision?.reason??null,fired})
    }
    assert.deepEqual(triggers,r.notices.map(n=>n.ordinal))
    for(const e of row.details.filter(t=>t.issue==="noNotice")){
      const q=r.truth.truth.find(t=>t.token===e.token),visible=trace.filter(t=>t.token===q.token&&t.phase===1)
      assert.ok(visible.length);assert.ok(visible.every(t=>!t.fired))
      const first=visible[0].n,last=visible.at(-1).n,rows=trace.slice(Math.max(0,first-9),last+2).map(t=>({...t,ms:+(t.ms-q.start).toFixed(4)}))
      const inView=rows.filter(t=>t.token===q.token),valid=visible.filter(t=>t.state==="present"&&t.quality==="ok")
      const unknownFire=rows.some(t=>t.token===null&&t.fired&&t.ms>=-2&&t.ms<=e.actual+2)
      const type=unknownFire?"unattributed":inView.some(t=>t.gap)?"gap":inView.some(t=>t.outcome==="uncertainLimit")?"cap":inView.some(t=>t.outcome==="reviewTimeout")?"time":
        inView.some(t=>t.quality!=="ok"||t.reason)?"veto":!valid.length?"unmatched":valid.some(t=>t.outcome==="reviewing")&&valid.at(-1).ms-valid[0].ms<4?"single":
        valid.every(t=>t.outcome==="waiting")?"unarmed":"other"
      summary[type]=(summary[type]??0)+1
      misses.push({seed:r.seed,method:r.method,size:r.size,token:e.token,span:e.span,prelude:e.prelude,actual:e.actual,visible:visible.length,valid:valid.length,type,rows})
    }
  }
}
assert.equal(misses.length,38)
const out={source:hash(manifest),summary,misses}
if(process.argv[2]==="record")await writeFile("audit36.json",JSON.stringify(out,null,1)+"\n",{flag:"wx"});else assert.deepEqual(out,JSON.parse(await readFile("audit36.json")))
console.log(summary,misses.reduce((s,e)=>({...s,[e.span]:(s[e.span]??0)+1}),{}))
