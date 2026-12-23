import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
const read=async n=>JSON.parse(await readFile(n+".json"))
const windows=[],cancellations=[]
for(const batch of ["first","second","guard","check"]){
  for(const rec of await read(batch+"-capture")){
    const raw=await readFile(rec.file);assert.equal(createHash("sha256").update(raw).digest("hex"),rec.hash)
    const {run:r}=JSON.parse(gunzipSync(raw))
    if(r.revoke){
      assert.ok(r.notices.every(m=>m.at<r.revoke));assert.equal(r.after,"inactive")
      cancellations.push({batch,variant:r.variant,notices:r.notices.length,commitMs:r.truth.receipts.map(x=>+(r.origin+x.done-r.revoke).toFixed(4))});continue
    }
    if(r.unavailable||r.method==="plain"||batch==="guard")continue
    const app=new Map(r.truth.paints.map(q=>[q.serial,q])),samples=new Map(r.samples.map(p=>[p.acquired,p]))
    const runs=[]
    for(const method of ["detail","review","recover"]){
      const rule=structuredClone(r.rule);delete rule.pattern.review
      if(method!=="detail")rule.pattern.review={withinMs:52,recover:method==="recover"}
      const gate=new LocalReaction(rule),ordinals=[],hits=[],noise=[],unknown=[],frames=[];let skip=0
      for(const e of r.events.slice(0,r.final.frames)){
        const p=samples.get(e.acquired),q=app.get(p.serial),gap=skip!==e.skip;skip=e.skip
        const fired=gate.step(e.state,e.acquired-r.origin,e.received-Math.min(e.stamp,e.acquired),undefined,e.quality,gap,e.stamp-r.origin,e.rejectedBy)
        if(r.variant===10)frames.push({n:e.ordinal,token:p.valid?q?.mark:null,display:p.valid?q?.display:null,ms:+(e.stamp-r.origin).toFixed(4),state:e.state,reason:e.rejectedBy??null,quality:e.quality,gap,fired,outcome:gate.outcome})
        if(!fired)continue;ordinals.push(e.ordinal)
        if(!p.valid||!q?.mark||!q.display){unknown.push(e.ordinal);continue}
        if(q.display===1)hits.push(q.mark);else noise.push(q.display)
      }
      if(method===r.method)assert.deepEqual(ordinals,r.notices.map(n=>n.ordinal))
      const tracks=[]
      if(r.variant===10)for(const q of r.truth.truth.filter(t=>t.mode===1)){
        const rows=frames.filter(f=>f.ms>=q.start-q.partialMs-15&&f.ms<q.end+12).map(f=>({...f,ms:+(f.ms-q.start).toFixed(3)}))
        tracks.push({token:q.token,prelude:q.prelude,partialMs:+q.partialMs.toFixed(3),rows})
      }
      runs.push({method,hits,noise,unknown,tracks,recovered:gate.recovered,interrupted:gate.interrupted})
    }
    windows.push({batch,method:r.method,seed:r.seed,size:r.size,variant:r.variant,runs})
  }
}
const transition=windows.filter(w=>w.variant===10);assert.equal(transition.length,6);assert.equal(cancellations.length,6)
const replay=transition[0].runs.map(({method},k)=>{const series=transition.map(r=>r.runs[k]);const sum=f=>series.reduce((n,v)=>n+f(v),0);return {method,hits:sum(v=>v.hits.length),noise:sum(v=>v.noise.length),unknown:sum(v=>v.unknown.length),recovered:sum(v=>v.recovered)}})
const out={windows,cancellations,replay}
if(process.argv[2]==="record")await writeFile("timing.json",JSON.stringify(out,null,1),{flag:"wx"});else assert.deepEqual(out,await read("timing"))
console.log(transition.length,"windows; source-frame replays:",replay,"cancelled:",cancellations)
