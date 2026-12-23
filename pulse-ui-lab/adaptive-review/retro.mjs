import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
const previous="../visual-recovery/",cases=[]
const load=async n=>JSON.parse(await readFile(previous+n+".json"))
const config=JSON.parse(await readFile("plan.json"))
for(const item of await load("check-capture")){
  if(item.variant!==10)continue
  const bytes=await readFile(previous+item.file);assert.equal(createHash("sha256").update(bytes).digest("hex"),item.hash)
  const {run:r}=JSON.parse(gunzipSync(bytes)),byCode=new Map(r.truth.paints.map(e=>[e.serial,e])),pix=new Map(r.samples.map(e=>[e.acquired,e]))
  const compare=[]
  for(const count of [0,1,2,3,4]){
    const rule=structuredClone(r.rule);delete rule.pattern.review
    rule.pattern.adaptive={budgetMs:22,withinMs:config.adaptiveWindow,maxUncertain:count}
    const g=new LocalReaction(rule),hits=new Set(),other=[],unknown=[];let skip=0
    for(const e of r.events.slice(0,r.final.frames)){
      // Historical records do not include the stronger grade; never grant a direct onset.
      const grade=e.state==="present"?"normal":e.state==="ambiguous"&&!e.rejectedBy?"partial":"other"
      const fire=g.step(e.state,e.acquired-r.origin,e.received-Math.min(e.acquired,e.stamp),undefined,e.quality,e.skip!==skip,e.stamp-r.origin,e.rejectedBy,grade,e.sent-Math.min(e.acquired,e.stamp));skip=e.skip
      if(!fire)continue;const p=pix.get(e.acquired),t=byCode.get(p.serial)
      if(!p.valid||!t?.mark)unknown.push(e.ordinal);else if(t.display===1)hits.add(t.mark);else other.push(t.display)
    }
    assert.equal(g.report().single,0);compare.push({count,hits:hits.size,other:other.length,unknown:unknown.length,multi:g.report().multiRecovered})
  }
  cases.push({file:item.file,compare})
}
assert.equal(cases.length,6)
const totals=cases[0].compare.map((q,k)=>Object.fromEntries(Object.keys(q).map(f=>[f,f==="count"?k:cases.reduce((s,r)=>s+r.compare[k][f],0)])))
const out={cases,totals,scope:"timing-only; all non-vetoed ambiguous frames assumed coherent; all clear frames forced to review"}
if(process.argv[2]==="record")await writeFile("retro.json",JSON.stringify(out,null,1),{flag:"wx"});else assert.deepEqual(JSON.parse(await readFile("retro.json")),out)
console.log(totals)
