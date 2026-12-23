import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {VisualTracks} from "../../dsh-pulse/authoring/visual-tracks.js"
const j=async n=>JSON.parse(await readFile(n+".json")),cfg=await j("plan"),digest=b=>createHash("sha256").update(b).digest("hex")
const early=process.argv[2]==="early",sample=process.argv[2]==="pilot",groups=sample?["pilot"]:early?["main"]:["final","check","guard"]
const archived=early?await j("first-policies"):sample?await j("pilot-policies"):null
let changed=0,cleared=0
const runs=[]
for(const group of groups)for(const meta of await j(group+"-capture")){
  const buf=await readFile(meta.file);assert.equal(digest(buf),meta.hash);const r=JSON.parse(gunzipSync(buf))
  if(!sample)assert.equal(r.lock,digest(await readFile(group==="main"?"live-lock.json":"check-lock.json")))
  const engines=cfg.policies.map(p=>new VisualTracks(r.count,p)),rows=[],output=new Map(r.out.map(t=>[t.n,t]))
  for(const f of r.frames){
    assert.equal(f.kind,"follow-blobs");assert.equal(f.ordinal,r.frames.indexOf(f)+1)
    assert.deepEqual(Object.keys(f).sort(),["acquired","arrival","blobs","kind","ordinal","overflow","ready","sent"])
    assert.ok(f.blobs.every(b=>Object.keys(b).sort().join(",")==="box,shade"))
    if(!output.has(f.ordinal))continue
    const candidates=f.blobs.map(({box,shade})=>({box,shade}))
    const targets=engines.map(g=>g.step(f.acquired-r.origin,candidates,f.overflow).targets)
    const expected=output.get(f.ordinal).targets
    if(archived){
      const before=archived.find(q=>q.file===meta.file).rows[rows.length]
      assert.equal(before.n,f.ordinal);assert.deepEqual(before.targets[2],expected)
      assert.deepEqual(before.targets.slice(0,2),targets.slice(0,2))
      for(const [k,item]of expected.entries()){
        const after=targets[2][k];if(JSON.stringify(item)!==JSON.stringify(after))changed++
        if(item.region&&!after.region)cleared++
      }
    }else assert.deepEqual(targets[2],expected,[group,r.index,r.seed,f.ordinal].join("/"))
    for(const set of targets){
      const visible=set.filter(x=>x.region);assert.equal(new Set(visible.map(t=>t.region.join())).size,visible.length)
      for(const v of visible)assert.ok(candidates.some(p=>p.box.join()===v.region.join()))
    }
    rows.push({n:f.ordinal,targets})
  }
  assert.equal(r.out.length,rows.length);if(!archived&&r.final.tracking)assert.deepEqual(r.final.tracking,engines[2].stats)
  runs.push({group,index:r.index,size:meta.size,seed:r.seed,file:meta.file,rows})
}
const name="policies"
if(archived)console.log({changed,cleared})
else if(process.argv[2]==="record")await writeFile(name+".json",JSON.stringify(runs,null,1)+"\n",{flag:"wx"})
else assert.deepEqual(runs,await j(name))
console.log(runs.length,"windows",runs.reduce((s,r)=>s+r.rows.length,0),"feedback rows, all active regions came from current pixels")
