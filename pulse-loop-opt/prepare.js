import {readFileSync,writeFileSync,mkdirSync} from "node:fs"
import {join} from "node:path"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {tape,evaluate} from "./test/run-servo.js"
import {learnedClock} from "./trained.js"
const read=p=>JSON.parse(readFileSync(p,"utf8")), cfg=read("plan.json")
const digest=buf=>createHash("sha256").update(buf).digest("hex")
if(process.argv[2]){
 const folder=join(process.argv[2],"fit"), l=read(join(folder,"locked.json"))
 const models=l.selected.map((s,i)=>{
   const f=readFileSync(join(process.argv[2],s.path)); assert.equal(digest(f),l.sha256[s.path])
   const p=JSON.parse(f).models[s.i];assert.equal(p.mode,cfg.methods[Math.floor(i/3)]); assert.equal(p.seed,cfg.seeds[i%3]);return p
 })
 writeFileSync("initial.json",JSON.stringify(models),{flag:"wx"})
}
const models=read("initial.json");mkdirSync("data",{recursive:true})
const [first,N]=cfg.split.train, buf=new Float32Array(3*N*950*8),counts=[],smoke=[]
for(const [k,scenario] of cfg.scenarios.entries()){
 const examples=[]
 for(let i=0;i<N;i++){
   const tr=tape(first+k*cfg.stride+i,scenario);if(i<cfg.batchPerScenario)examples.push(tr)
   counts.push(tr.events.filter(e=>e.kind==="signal").length)
   for(const [j,f] of tr.frames.entries()){
     const e=tr.events[f.event];buf.set([f.phase,f.content,+f.pending,f.workMs,+f.lost,f.event,e?.at||0,e?.until||0],((k*N+i)*950+j)*8)
   }
 }
 smoke.push(models.map(p=>evaluate(examples,p.mode,{},()=>learnedClock(p))))
}
writeFileSync("data/train.f32",buf);const meta={shape:[3,N,950,8],hash:digest(buf),counts,smoke}
writeFileSync("data/meta.json",JSON.stringify(meta));console.log(meta.shape,meta.hash,counts.reduce((x,y)=>x+y))
