import assert from "node:assert/strict"
import {execFileSync} from "node:child_process"
import {existsSync,readFileSync,writeFileSync} from "node:fs"
import {join} from "node:path"
import {digest,schedule} from "./zoom.mjs"

const dir=process.argv[2]
if(!dir)throw Error("node zoom-score.mjs <folder>")
execFileSync(process.execPath,["zoom.mjs","verify",dir],{windowsHide:true,timeout:20000})
const file=n=>join(dir,n)
const read=n=>readFileSync(file(n),"utf8")
const rows=n=>read(n).trim().split(/\r?\n/).map(line=>JSON.parse(line))
const {meta}=JSON.parse(read("manifest.json")),unit=meta.freq/1000
const plan=schedule(),trace=rows("trace.jsonl"),app=rows("app.jsonl")
assert.equal(plan.length,60);assert.equal(trace.length,plan.length)
assert.ok(app.every(f=>!f.inputs && !f.children))
const round=x=>+x.toFixed(3)
const sum=a=>a.reduce((x,y)=>x+y,0)
const fit=(b,f)=>Math.hypot(b[0]+b[2]/2-f.x,b[1]+b[3]/2-f.y)<=3 && Math.max(Math.abs(b[2]-f.side),Math.abs(b[3]-f.side))<=4

function analyze(t,i){
  const {scene,policy,seed,direction,injection,selection}=t
  assert.deepEqual({scene,policy,seed,direction,injection,selection},plan[i]);assert.equal(t.trial,i)
  const journal=app.filter(f=>f.trial===i),frames=journal.slice(0,-1)
  assert.equal(journal.at(-1).end,t.closed);assert.ok(frames.length>0 && frames[0].i===0)
  assert.ok(frames.every((f,j)=>f.seed===seed && f.kind==="zoom" && (!j||f.at>frames[j-1].at)))
  const limit=t.armed+585*unit
  const hits=new Set(), publications=[]
  let prev=t.armed, terminal=null, due=t.armed, attempts=0, stale=0, grabs=0, skipped=0
  for(const s of t.samples){
    assert.ok(!terminal && s.issued>=prev && s.issued>=due && s.issued<limit && s.due===due)
    assert.ok(s.published>=s.issued && s.published<=t.closed)
    for(const cap of s.captures){
      assert.ok(frames.some(f=>f.revision===cap.revision && f.at<=cap.end),"not a rendered frame")
    }
    grabs+=s.captures.length;attempts+=s.attempts.length
    assert.equal(s.skipped,Math.floor((s.published-s.issued)/(32*unit)))
    skipped+=s.skipped;due=s.issued+(s.skipped+1)*unit*32;prev=s.published
    for(const at of s.clears){assert.ok(at>=s.issued && at<=s.published);publications.push([at,null])}
    if(s.marker){
      assert.equal(s.reason,"match");assert.equal(s.attempts.at(-1).stable,true)
      assert.ok(s.published-s.issued<75*unit && !t.cut)
      const current=frames.findLast(f=>f.at<=s.published)
      if(!fit(s.marker,current))stale++
      else if(s.published<limit)hits.add(current.i)
    }else if(s.reason!=="changed")terminal=s.reason
    publications.push([s.reason==="expired"?t.expired:s.published,s.marker])
  }
  // Integrate by app-frame interval; a lost suffix remains empty until the common horizon.
  let good=0,bad=0
  for(const [j,f] of frames.entries())for(const [k,[at,b]] of publications.entries()){
    if(!b)continue
    const length=Math.min(frames[j+1]?.at??Infinity,publications[k+1]?.[0]??Infinity,limit)-Math.max(f.at,at,t.armed)
    if(length>0){if(fit(b,f))good+=length;else bad+=length}
  }
  const pct=x=>100*x/(585*unit)
  const covered=Number(hits.size===11)
  const pass=Number(covered && !terminal && !stale && due>=limit-5*unit)
  const matchInputs=t.samples.flatMap(s=>s.attempts.map((_,k)=>s.captures[k].revision))
  const stoppedOnRepeat=terminal==="motion" && matchInputs.at(-2)===matchInputs.at(-1)
  return {policy,seed,terminal,pass,covered,stoppedOnRepeat:Number(stoppedOnRepeat),early:Number(!!terminal),
    grabs,attempts,skipped,stale,hits:hits.size,good:pct(good),bad:pct(bad),empty:100-pct(good+bad),cpu:t.cpuMs[0]+t.cpuMs[1]}
}
const results=trace.map(analyze)
const byPolicy=Object.groupBy(results,r=>r.policy)
function aggregate(a){
  const r={n:a.length}
  for(const k of ["pass","covered","early","stoppedOnRepeat","grabs","attempts","skipped","stale","hits","cpu"])r[k]=round(sum(a.map(t=>t[k])))
  for(const k of ["good","bad","empty"])r[k]=round(sum(a.map(t=>t[k]))/a.length)
  return r
}
const baseline=aggregate(byPolicy.refresh),candidate=aggregate(byPolicy.distinct)
const pairs=byPolicy.distinct.map(r=>[r,byPolicy.refresh.find(v=>v.seed===r.seed)])
const delta={}
for(const k of ["pass","covered","good","bad","empty","cpu"]){
  const d=pairs.map(([a,b])=>(a[k]-b[k])*(["pass","covered"].includes(k)?100:1))
  let state=44271;const draws=[]
  for(let i=0;i<4000;i++){
    let count=0
    for(let j=0;j<d.length;j++){state=(Math.imul(state,1664525)+1013904223)>>>0;count+=d[Math.floor(state/4294967296*d.length)]}
    draws.push(count/d.length)
  }
  draws.sort((a,b)=>a-b);delta[k]=[round(sum(d)/d.length),round(draws[99]),round(draws[3899])]
}
const summary={source:digest("zoom-score.mjs"),manifest:digest(file("manifest.json")),baseline,candidate,delta,results}
if(existsSync(file("summary.json")))assert.deepEqual(JSON.parse(read("summary.json")),summary)
else writeFileSync(file("summary.json"),JSON.stringify(summary,null,2)+"\n",{flag:"wx"})
console.log(JSON.stringify({baseline,candidate,delta}))
