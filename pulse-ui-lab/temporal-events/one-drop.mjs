// Systematically drop one measured sample, without adding synthetic positions.
import {readFile,writeFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import {TemporalEvents,compileEvent} from "../../dsh-pulse/authoring/time-events.js"
const read=async n=>JSON.parse(await readFile(n+".json"))
const all={}
for(const group of ["verification","challenge"]){
  const data=await read(group+"-scores"),list=await read(group+"-capture"),cases=[]
  for(const [j,m]of list.entries()){
    const bytes=await readFile(m.file);assert.equal(createHash("sha256").update(bytes).digest("hex"),m.hash)
    const raw=JSON.parse(gunzipSync(bytes)),w=data[j],expected=w.real,spec=compileEvent(raw.condition,["星","叶"])
    const events=raw.out.map(e=>({...e,ms:e.at-raw.origin,posted:e.sent-raw.origin}))
    for(const lost of events){
      const trace=new TemporalEvents(spec),fired=[];let prior=0
      for(const row of events){
        if(row===lost)continue
        const t=trace.step(row.targets,row.ms,row.n!==prior+1);prior=row.n
        if(t.snapshot.matched)fired.push(row.posted)
      }
      const credited=new Set();let bad=0
      for(const t of fired){const k=expected.findIndex(v=>v.due<=t&&t<v.until);if(k<0||credited.has(k))bad++;else credited.add(k)}
      const miss=expected.length-credited.size
      const phase=expected.some(e=>lost.ms>=e.begin&&lost.ms<=e.due)?"dwell":expected.some(e=>lost.ms>=e.begin-500&&lost.ms<e.begin)?"before":expected.some(e=>lost.ms>e.due&&lost.ms<e.until)?"after":"other"
      cases.push([m.index,m.size,lost.n,phase,expected.length,credited.size,miss,bad])
    }
  }
  const summary={};for(const phase of ["all","before","dwell","after","other"]){const rows=cases.filter(r=>r[3]===phase||phase==="all"),sum=i=>rows.reduce((a,t)=>a+t[i],0);summary[phase]={cases:rows.length,opportunities:sum(4),correct:sum(5),miss:sum(6),errors:sum(7),affected:rows.filter(r=>r[6]>0).length}}
  all[group]={summary,cases};console.log(group,summary)
}
if(process.argv[2]==="record")await writeFile("one-drop.json",JSON.stringify(all,null,1)+"\n",{flag:"wx"});else assert.deepEqual(all,await read("one-drop"))
