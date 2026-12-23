import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
const load=async name=>JSON.parse(await readFile(name+".json"))
const result=[]
for(const batch of ["first","second"])for(const entry of await load(batch+"-capture")){
  const raw=await readFile(entry.file);assert.equal(createHash("sha256").update(raw).digest("hex"),entry.hash)
  const {run:r}=JSON.parse(gunzipSync(raw)),p=new Map(r.truth.paints.map(t=>[t.serial,t])),s=new Map(r.samples.map(t=>[t.acquired,t]))
  const events=r.events.slice(0,r.final.frames),plans=new Map(r.truth.truth.map(t=>[t.token,t]))
  for(const confirmFrames of [1,2,3,4]){
    const gate=new LocalReaction({...r.rule,confirmFrames}),ordinals=[],hits=new Set(),noise=[],bad=[],short=new Set()
    let skipped=0
    for(const e of events){
      const gap=skipped!==e.skip;skipped=e.skip;
      if(!gate.step(e.state,e.acquired-r.origin,e.received-Math.min(e.acquired,e.stamp),undefined,e.quality,gap,e.stamp-r.origin))continue
      ordinals.push(e.ordinal);const pixel=s.get(e.acquired),paint=p.get(pixel.serial),plan=plans.get(paint?.mark)
      if(!pixel.valid||!plan||plan.mode!==paint.display){bad.push(e.ordinal);continue}
      if(plan.mode!==1){noise.push(plan.mode);continue}
      hits.add(plan.token);if(plan.span<=33)short.add(plan.token)
    }
    if(confirmFrames===1)assert.deepEqual(ordinals,r.notices.map(t=>t.ordinal))
    result.push({batch,seed:r.seed,method:r.method,confirmFrames,ordinals,hits:hits.size,short:short.size,noise,bad})
  }
}
assert.equal(result.length,96)
for(let n=1;n<=4;n++){const subset=result.filter(r=>r.method==="two"&&r.confirmFrames===n);console.log(n,subset.reduce((s,q)=>s+q.hits,0),subset.reduce((s,q)=>s+q.short,0),subset.flatMap(v=>v.noise),subset.flatMap(v=>v.bad))}
if(process.argv[2]==="record")await writeFile("sensitivity.json",JSON.stringify(result,null,1),{flag:"wx"});else assert.deepEqual(result,await load("sensitivity"))
