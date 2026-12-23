import assert from "node:assert/strict"
import {execFileSync} from "node:child_process"
import {join} from "node:path"
import {readFileSync,writeFileSync,existsSync} from "node:fs"
import {digest} from "./bench.mjs"

// Account for actual exposure after a due time, including a delayed timer that was
// superseded by another request before the timer callback managed to run.
const dir=process.argv[2]
if(!dir)throw Error("node deadlines.mjs <run>")
execFileSync(process.execPath,["score.mjs","verify",dir],{windowsHide:true,timeout:25000})
const file=n=>join(dir,n)
const read=n=>readFileSync(file(n),"utf8")
const lines=n=>read(n).trim().split(/\r?\n/).map(line=>JSON.parse(line))
const summary=JSON.parse(read("summary.json"))
const unit=summary.meta.freq/1000
const delays=[],totals={timer:0,refresh:0,other:0}
let published=0,any=0
for(const t of lines("trace.jsonl")){
  if(t.policy!=="lease")continue
  const events=t.timeouts.map(e=>({at:e.cleared,kind:"timer"}))
  for(const s of t.samples){
    for(const at of s.clears)events.push({at,kind:"other"})
    if(s.marker){
      events.push({at:s.published,kind:"refresh",due:s.attempts.at(-1).origin+50*unit})
    }else events.push({at:Math.min(s.published,t.expired??Infinity,t.cut?.invalidated??Infinity),kind:"other"})
  }
  events.push({at:t.closed,kind:"other"})
  events.sort((a,b)=>a.at-b.at)
  let late=false
  for(const [i,e] of events.entries()){
    if(!e.due)continue
    assert.ok(e.at<e.due);published++
    const next=events[i+1]
    if(next.at<=e.due)continue
    totals[next.kind]++;late=true
    delays.push((next.at-e.due)/unit)
  }
  if(late)any++
}
assert.equal(published,summary.all.lease.published)
delays.sort((a,b)=>a-b)
const q=p=>delays.length?+delays[Math.ceil(p*delays.length)-1].toFixed(3):null
const report={source:digest("deadlines.mjs"),evidence:digest(file("summary.json")),published,
  lateTrials:any,lateHolds:delays.length,endedBy:totals,ms:+delays.reduce((a,b)=>a+b,0).toFixed(3),
  p50:q(.5),p95:q(.95),p99:q(.99),max:q(1)}
const out=file("deadlines.json")
if(existsSync(out))assert.deepEqual(JSON.parse(read("deadlines.json")),report)
else writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx"})
console.log(JSON.stringify(report))
