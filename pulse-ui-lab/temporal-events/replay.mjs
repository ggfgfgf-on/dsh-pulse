// Compare policies on the same visual observations; only the final grade sees truth labels.
import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {compileEvent,TemporalEvents} from "../../dsh-pulse/authoring/time-events.js"
import {LiveFollow} from "../../dsh-pulse/authoring/live-follow.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const read=async name=>JSON.parse(await readFile(name+".json"))
const write=async (name,out)=>process.argv.includes("record")?writeFile(name+".json",JSON.stringify(out,null,1)+"\n",{flag:"wx"}):assert.deepEqual(await read(name),out)
const hash=bytes=>createHash("sha256").update(bytes).digest("hex")
const grade=(real,times)=>{
  let early=0,late=0,duplicate=0;const hit=new Set(),labels=[]
  for(const t of times){
    const i=real.findIndex(e=>t>=e.due&&t<e.until)
    if(i>=0&&!hit.has(i)){hit.add(i);labels.push("correct")}
    else if(i>=0){duplicate++;labels.push("duplicate")}
    else if(real.some(q=>q.begin<=t&&t<q.due)){early++;labels.push("early")}
    else{late++;labels.push("incorrect")}
  }
  return {tp:hit.size,miss:real.length-hit.size,early,duplicate,false:late,errors:late+early+duplicate,labels}
}
function replay(source,rule,method){
  const state=new TemporalEvents(method==="ordered"?{...rule,holdMs:0}:rule)
  let inside=false,prior=0,flips=0,lastKnown=null;const alarms=[],trace=[]
  for(const f of source){
    const {at,n}=f,targets=method==="strict"?f.targets.map(t=>t.state==="partial"?{...t,state:"missing"}:t):f.targets
    const step=state.step(targets,at,n!==prior+1);prior=n;trace.push(step)
    if(method==="instant"){
      const box=targets[0].region
      if(!box){inside=false;lastKnown=null;continue}
      const [l,t,r,b]=box,x=(l+r)/2,y=(t+b)/2
      const yes=x>=460&&x<=630&&y>=250&&y<=750
      if(lastKnown!==null&&lastKnown!==yes)flips++
      if(!inside&&yes)alarms.push(n)
      inside=lastKnown=yes
    }else if(step.snapshot.matched)alarms.push(n)
  }
  const edges=trace.flatMap(t=>t.events).filter(t=>t.type==="enter"||t.type==="leave").length
  return {alarms,flips:method==="instant"?flips:edges,trace}
}
function stress(source,spec,kind,offset){
  let prior=0,refused=0,dropped=0;const state=new TemporalEvents(spec),alarms=[]
  const feed=f=>{
    if(prior&&f.n<=prior){assert.throws(()=>state.step(f.targets,f.at));refused++;return}
    if(state.step(f.targets,f.at,f.n!==prior+1).snapshot.matched)alarms.push(f.n)
    prior=f.n
  }
  for(let j=0;j<source.length;j++){
    const f=source[j],inject=(j+offset)%8===0
    if(!inject)feed(f)
    else if(kind==="gap")dropped++
    else if(kind==="late"){
      const session={life:new AbortController(),bus:{epoch:1,binding:{pid:1,birth:"lab"}}},live=new LiveFollow({},session)
      const start=now()-160,frame=live.current={terms:[{},{}],viewCount:2,visual:true,id:1,origin:start-f.at,newest:start,
        started:Promise.withResolvers(),scene:{time:state,clear:()=>state.close()},sent:false}
      frame.started.promise.catch(()=>{});live.publishTargets(frame,{status:"following",targets:f.targets},{acquired:start})
      assert.equal(frame.reason,"stale");assert.equal(state.report(true).current,null);live.drop();refused++;break
    }
    else if(kind==="double"){feed(f);feed(f)}
    else if(kind==="reverse"&&j+1<source.length){feed(source[++j]);feed(f)}
    else feed(f)
  }
  return {alarms,refused,dropped}
}
const sets=["main","check","guard","final","repeat","extra","verification","challenge"],report={},ledger=[],faults=[]
for(const group of sets){
  const entries=await read(group+"-capture"),records=await read(group+"-scores");assert.equal(entries.length,records.length)
  const replayRows=[]
  for(const [j,meta] of entries.entries()){
    const bytes=await readFile(meta.file);assert.equal(hash(bytes),meta.hash)
    const raw=JSON.parse(gunzipSync(bytes)),r=records[j],origin=raw.origin
    const source=raw.out.map(({n,at,targets})=>({n,at:at-origin,targets}))
    const spec=compileEvent(raw.condition,["星","叶"]),series={},key={group,index:meta.index,size:meta.size,seed:meta.seed}
    if(raw.compiled)assert.deepEqual(spec,raw.compiled)
    const timeMap=new Map(raw.out.map(t=>[t.n,t.sent-origin]))
    const assess=ns=>({...grade(r.real,ns.map(n=>timeMap.get(n))),ordinals:ns})
    const live=assess(r.ordinals);for(const k of ["tp","miss","early","false","duplicate","errors"])assert.equal(live[k],r.observed[k])
    for(const method of (r.index<9||r.index===19?["instant","ordered","strict","bounded"]:["bounded"])) {
      const {alarms,flips,trace}=replay(source,spec,method);series[method]={...assess(alarms),flips}
      if(method==="bounded"&&["verification","challenge"].includes(group)){
        assert.deepEqual(alarms,r.ordinals);assert.deepEqual(trace,raw.out.map(row=>row.temporal))
      }
    }
    const data={...key,live,series};replayRows.push(data)
    if(live.miss||live.errors)faults.push(data)
    if(group==="verification")for(const kind of ["gap","double","reverse","late"])for(let o=0;o<8;o++){
      const s=stress(source,spec,kind,o),res=assess(s.alarms);if(kind==="double")assert.deepEqual(s.alarms,series.bounded.ordinals)
      ledger.push({...key,kind,o,refused:s.refused,dropped:s.dropped,...res})
    }
  }
  report[group]=replayRows
}
assert.equal(ledger.length,27*4*8)
const summary=Object.fromEntries(["gap","double","reverse","late"].map(kind=>{const rows=ledger.filter(f=>f.kind===kind);return [kind,Object.fromEntries(["tp","miss","errors","early","false","duplicate","refused","dropped"].map(k=>[k,rows.reduce((s,r)=>s+r[k],0)]))]}))
await write("replay",report);await write("jitter",{summary,ledger});console.log("live exceptions",faults.map(v=>[v.group,v.seed,v.index,v.live.tp,v.live.miss,v.live.errors,v.series.bounded.tp,v.series.bounded.errors]));console.log(summary)
