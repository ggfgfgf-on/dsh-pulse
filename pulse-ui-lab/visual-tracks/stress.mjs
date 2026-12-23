import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {VisualTracks} from "../../dsh-pulse/authoring/visual-tracks.js"
const j=async n=>JSON.parse(await readFile(n+".json")),runs=await j("final-capture"),out=[]
const scenarios=[()=>true,k=>k%3!==0,k=>k%2!==0,k=>k<=45||k>54]
for(const [i,keep] of scenarios.entries()){
  const summary={scenario:i,windows:0,sent:0,retained:0,processed:0,gaps:0,original:0,removed:0,cut:0,correct:0,wrong:0,unknown:0,replaced:0,merged:0,absent:0}
  for(const run of runs){
    const data=await readFile(run.file);assert.equal(createHash("sha256").update(data).digest("hex"),run.hash)
    const r=JSON.parse(gunzipSync(data)),map=new Map(r.paints),tracker=new VisualTracks(r.count),frames=new Map(r.frames.map(f=>[f.ordinal,f]))
    const {width:w,height:h,side,marks}=r.reference;let cut=false;summary.windows++
    for(const [k,sent]of r.out.entries()){
      summary.sent++;const f=frames.get(sent.n),retain=keep(k+1);let result=null
      if(retain){summary.retained++;if(!cut){
        result=tracker.step(f.acquired-r.origin,f.blobs,f.overflow)
        if(result.status==="stopped"){assert.equal(result.reason,"gap");summary.gaps++;cut=true}
        else{summary.processed++;if(!i)assert.deepEqual(result.targets,sent.targets)}
      }}
      const people=marks[map.get(f.acquired)].actors
      for(const [slot,p]of people.entries()){
        if(slot>=r.count)continue
        const merge=people.some(q=>q!==p&&q.visible&&Math.max(Math.abs(q.x-p.x),Math.abs(q.y-p.y))<side)
        const visible=result?.targets[slot]?.region
        if(p.replaced||!p.visible||merge){if(visible)summary[p.replaced?"replaced":merge?"merged":"absent"]++;continue}
        summary.original++
        if(!retain){summary.removed++;continue}
        if(cut){summary.cut++;continue}
        if(!visible){summary.unknown++;continue}
        const [l,t,a,b]=visible,d=Math.hypot(w*(l+a)/2000-p.x,h*(t+b)/2000-p.y)
        summary[d<=side*.4?"correct":"wrong"]++
      }
    }
  }
  assert.equal(summary.original,summary.removed+summary.cut+summary.correct+summary.wrong+summary.unknown)
  out.push(summary)
}
assert.equal(out[3].gaps,21);const file="loss-check"
if(process.argv[2]==="record")await writeFile(file+".json",JSON.stringify(out,null,1)+"\n",{flag:"wx"});else assert.deepEqual(out,await j(file))
console.log(out)
