import assert from "node:assert/strict"
import {cases,policies,plan} from "./bench.mjs"

// No trial labels, expected positions or application timestamps are used by the observer.
const riskCases=new Set(["cross","cover","decoy"])
const round=n=>+n.toFixed(3)
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const pct=(part,total)=>total?round(100*part/total):null
function stats(xs){
  xs.sort((a,b)=>a-b)
  const p=q=>xs.length?round(xs[Math.ceil(xs.length*q)-1]):null
  return {n:xs.length,p50:p(.5),p95:p(.95),p99:p(.99)}
}
function ordered(...ticks){
  assert.ok(ticks.every((t,i)=>Number.isSafeInteger(t)&&t>0&&(!i||t>=ticks[i-1])),"non-monotonic clock")
}
function box(b){
  assert.ok(Array.isArray(b)&&b.length===4&&b.every(Number.isSafeInteger)&&b[0]>=0&&b[1]>=0&&
    b[2]>0&&b[3]>0&&b[0]+b[2]<=352&&b[1]+b[3]<=208,"invalid box")
}
function correct(b,f){
  return Math.hypot(b[0]+b[2]/2-f.x,b[1]+b[3]/2-f.y)<=3 &&
    Math.max(Math.abs(b[2]-f.side),Math.abs(b[3]-f.side))<=4
}

function checkSample(s,policy,unit){
  const frames=s.captures, attempts=s.attempts, last=attempts.at(-1)
  const count={direct:1,verify:2,refresh:3}[policy]
  assert.ok(frames.length<=count && attempts.length<=(policy==="refresh"?2:1),"capture budget")
  assert.ok(s.clears.length<=1 && s.epoch===1,"multiple invalidations or stale epoch")
  let previous=s.issued
  for(const [n,f] of frames.entries()){
    ordered(previous,f.start,f.end,f.ready,s.published)
    if(n)assert.ok(f.end>frames[n-1].end,"old confirmation")
    const a=attempts[n]
    if(a){
      ordered(f.ready,a.done,s.published)
      assert.equal(a.box!==null,a.status==="match","raw match contract")
      if(a.box)box(a.box)
      if(n)assert.equal(attempts[n-1].stable,false,"retry without mismatch")
    }
    if(n+1<frames.length)assert.ok(a?.box && typeof a.stable==="boolean","unexpected verification")
    else assert.equal(a?.stable,undefined,"verification without frame")
    previous=a?.done??f.ready
  }
  assert.equal(s.reason==="match",s.marker!==null,"stale marker retained")
  assert.ok(attempts.length<=frames.length,"missing primary")
  if(s.marker){
    assert.deepEqual(s.marker,last?.box,"invented position")
    if(policy!=="direct")assert.equal(last.stable,true,"unverified marker")
    assert.ok(s.published-s.issued<75*unit,"expired publication")
  }else if(s.reason==="changed"){
    assert.equal(last?.stable,false,"no evidence of change")
    assert.notEqual(policy,"direct")
  }else if(!["cancelled","expired"].includes(s.reason)){
    assert.ok(last && last.status===s.reason && !last.box,"false loss")
  }
  for(const at of s.clears)ordered(frames[0].ready,at,s.published)
}

function detail(t,events,task,index,unit){
  const {policy,scene,seed,selection,direction,injection}=t
  assert.deepEqual({policy,scene,seed,selection,direction,injection},task,"plan mismatch")
  assert.equal(t.trial,index);assert.equal(events.at(-1).end,t.closed)
  assert.ok(events.every(e=>e.trial===index&&e.inputs===0&&e.children===0),"unexpected input or control")
  const frames=events.slice(0,-1), first=frames[0], deadline=t.armed+585*unit
  assert.ok(first?.i===0 && t.samples.length>0,"empty trial")
  ordered(first.at,t.ready,t.armed,...frames.slice(1).map(f=>f.at),t.closed)
  assert.ok(t.closed>=deadline-unit && frames.length<=11)
  assert.deepEqual(selection,[first.x-20,first.y-20,40,40])
  assert.ok(t.cpuMs.length===3 && t.cpuMs.every(x=>Number.isFinite(x)&&x>=0))
  const byRev=new Map(), risk=riskCases.has(scene), issues=new Set()
  const hazard=risk?frames.find(f=>f.i>=4):null
  const visibleUntil=Math.min(deadline,hazard?.at??Infinity,
    scene==="stop"?t.cut?.invalidated??Infinity:Infinity,scene==="lag"?t.expired??Infinity:Infinity)
  const positions=[]
  for(const [i,f] of frames.entries()){
    assert.ok(f.kind===scene&&f.seed===seed&&Number.isInteger(f.i)&&f.i<=10&&(!i||f.i>frames[i-1].i),"event sequence")
    assert.ok(!byRev.has(f.revision),"duplicate app version");byRev.set(f.revision,f)
    const prev=frames[i-1]
    if(f.at<visibleUntil&&(!prev||f.x!==prev.x||f.y!==prev.y||f.side!==prev.side))positions.push(f)
  }
  if(frames.length!==11)issues.add("app-gap")
  if(risk && hazard?.i!==4)issues.add("missing-risk")
  const out={policy,scene,seed,index,cycles:t.samples.length,grabs:0,skipped:0,rechecks:0,vetoes:0,
    retries:0,recovered:0,clears:0,unknown:0,positions:positions.length,miss:0,noImage:0,
    published:0,stale:0,wrong:0,riskBox:0,postCut:0,work:[],first:[],changes:[],stop:[],expiry:[],age:[],
    riskDelay:[],good:0,bad:0,empty:0,riskHeld:0,visible:(visibleUntil-t.armed)/unit,
    cpu:t.cpuMs[0]+t.cpuMs[1],appCpu:t.cpuMs[2]}
  let due=t.armed,previous=t.armed,ended=false,marker=null,since=t.armed
  const intervals=[],seen=new Set(),hit=new Set()
  function change(at,next){
    ordered(since,at)
    if(at>since)intervals.push({start:since,end:at,marker})
    marker=next;since=at
  }
  const cut=t.cut?.invalidated??t.expired
  for(const [j,s] of t.samples.entries()){
    assert.ok(!ended,"resumed without an explicit selection")
    assert.equal(s.due,due,"queued tick")
    ordered(previous,due,s.issued,s.published,t.closed)
    assert.ok(s.issued<deadline && (!cut || s.issued<cut),"request after deadline/stop")
    checkSample(s,policy,unit)
    assert.equal(s.skipped,Math.floor((s.published-s.issued)/(32*unit)))
    out.skipped+=s.skipped;due=s.issued+(s.skipped+1)*32*unit;previous=s.published
    ended=!["changed","match"].includes(s.reason)
    out.grabs+=s.captures.length;out.rechecks+=Math.max(0,s.captures.length-1)
    out.vetoes+=s.attempts.filter(a=>a.stable===false).length
    if(s.attempts.length===2){out.retries++;if(s.marker)out.recovered++}
    if(!injection || j!==2)out.work.push((s.published-s.issued)/unit)
    for(const c of s.captures){
      const f=byRev.get(c.revision)
      if(!f || f.at>c.end){out.unknown++;issues.add("unmatched-capture")}
      else seen.add(f.i)
    }
    for(const at of s.clears){
      assert.ok(marker && (!cut||at<=cut),"spurious early clear");out.clears++;change(at,null)
    }
    if(s.marker){
      if(cut && s.published>=cut){out.postCut++;issues.add("post-stop")}
      out.published++;change(s.published,s.marker)
      const observed=byRev.get(s.captures[s.attempts.length-1].revision)
      const current=frames.findLast(f=>f.at<=s.published)
      if(!observed || !correct(s.marker,observed)){out.wrong++;issues.add("wrong");continue}
      out.age.push((s.published-observed.at)/unit)
      if(hazard && s.published>=hazard.at){out.riskBox++;issues.add("risk-box");continue}
      if(!correct(s.marker,current)){out.stale++;issues.add("stale");continue}
      if(s.published>=visibleUntil)continue
      const event=positions.findLast(f=>f.at<=s.published)
      if(!hit.has(event.i)){
        hit.add(event.i)
        if(event.i===0)out.first.push((s.published-t.armed)/unit)
        else out.changes.push((s.published-event.at)/unit)
      }
    }else change(Math.min(cut??Infinity,s.published),null)
  }
  change(t.closed,null)
  out.miss=positions.length-hit.size
  out.noImage=positions.filter((e,j)=>!hit.has(e.i) && !frames.some(f=>seen.has(f.i) && f.i>=e.i &&
    f.i<(positions[j+1]?.i??hazard?.i??Infinity))).length
  if(out.miss)issues.add("miss")
  if(!ended && due<deadline-5*unit)issues.add("incomplete")
  // Integrate the piecewise-constant truth and the logical marker independently.
  for(const seg of intervals){
    for(const [k,f] of frames.entries()){
      const dt=Math.min(seg.end,frames[k+1]?.at??Infinity,visibleUntil)-Math.max(seg.start,f.at)
      if(dt<=0)continue
      const key=!seg.marker?"empty":correct(seg.marker,f)?"good":"bad"
      out[key]+=dt/unit
    }
    if(seg.marker && hazard)out.riskHeld+=Math.max(0,Math.min(deadline,seg.end)-Math.max(seg.start,hazard.at))/unit
  }
  assert.ok(Math.abs(out.bad+out.good+out.empty-out.visible)<.001,"interval coverage")
  const final=t.samples.at(-1)
  if(t.cut){
    assert.ok(scene==="stop" && t.expired===null && final.reason==="cancelled","unexplained stop")
    ordered(final.issued,t.cut.received,t.cut.invalidated,final.published)
    out.stop.push((t.cut.invalidated-t.cut.received)/unit)
    if(!t.cut.busy || !t.cut.had_marker || out.stop[0]>50)issues.add("stop")
  }else if(scene==="stop")issues.add("stop")
  if(t.expired){
    assert.equal(final.reason,"expired");ordered(final.issued,t.expired,t.closed)
    out.expiry.push((t.expired-final.issued)/unit)
    if(scene!=="lag" || out.expiry[0]<75 || out.expiry[0]>100 || t.expired>=final.published)issues.add("expiry")
  }else if(scene==="lag")issues.add("expiry")
  if(injection){
    if(t.samples.length!==3 || !t.samples[1]?.marker || !cut || final.marker ||
       final.published-final.issued<95*unit)issues.add("fault-not-exercised")
  }else if(hazard){
    const lastSeen=byRev.get(final.captures.at(-1)?.revision)?.i
    if(!ended || lastSeen===undefined || lastSeen<4 || lastSeen>=(scene==="cover"?7:8))issues.add("no-risk-evidence")
    else{
      const lastBox=intervals.findLast(seg=>seg.marker)
      const wait=Math.max(0,(lastBox?.end??hazard.at)-hazard.at)/unit
      out.riskDelay.push(wait)
      if(wait>100 || !lastBox)issues.add("late-clear")
    }
  }else if(ended)issues.add("early-end")
  if(final.reason==="expired")assert.ok(t.expired,"missing expiry")
  if(final.reason==="cancelled")assert.ok(t.cut,"missing cancellation")
  out.issues=[...issues];out.pass=!issues.size
  out.covered=!out.miss && !out.unknown && frames.length===11
  return out
}

function summarize(rows){
  const total={n:rows.length,pass:rows.filter(r=>r.pass).length,covered:rows.filter(r=>r.covered).length}
  for(const key of ["cycles","grabs","skipped","rechecks","vetoes","retries","recovered","clears","unknown",
    "positions","miss","noImage","published","stale","wrong","riskBox","postCut","good","bad","empty",
    "riskHeld","visible","cpu","appCpu"])total[key]=round(sum(rows.map(r=>r[key])))
  for(const key of ["work","first","changes","stop","expiry","age","riskDelay"])
    total[key]=stats(rows.flatMap(r=>r[key]))
  for(const key of ["good","bad","empty"])total[key+"Pct"]=pct(total[key],total.visible)
  total.by50=sum(rows.map(r=>r.changes.filter(t=>t<=50).length))
  total.opportunities=total.positions-total.n
  const failures={}
  for(const key of rows.flatMap(r=>r.issues))failures[key]=(failures[key]??0)+1
  return {...total,failures}
}

function contrast(rows,policy){
  const base=new Map(rows.filter(r=>r.policy==="direct").map(r=>[r.seed,r]))
  const pairs=rows.filter(r=>r.policy===policy).map(r=>[r,base.get(r.seed)])
  assert.ok(pairs.length===base.size && pairs.every(([a,b])=>a.scene===b.scene))
  // Resample triplets, not individual frames. Aggregate intervals stratify by scene.
  const strata=Map.groupBy(pairs,([a])=>a.scene)
  const names=["pass","covered","bad","empty","good","riskHeld","cpu","grabs"]
  const project=(r,k)=>["bad","empty","good"].includes(k)?100*r[k]/r.visible:
    ["pass","covered"].includes(k)?Number(r[k])*100:r[k]
  const result={}
  for(const k of names){
    const groups=Array.from(strata.values(),list=>list.map(([a,b])=>project(a,k)-project(b,k)))
    let seed=72913
    const draws=[]
    for(let i=0;i<4000;i++){
      let total=0
      for(const g of groups)for(let j=0;j<g.length;j++){
        seed=(Math.imul(1664525,seed)+1013904223)>>>0
        total+=g[Math.floor(g.length*seed/4294967296)]
      }
      draws.push(total/pairs.length)
    }
    draws.sort((a,b)=>a-b)
    result[k]={mean:round(sum(groups.flat())/pairs.length),ci95:[round(draws[99]),round(draws[3899])]}
  }
  return result
}

export function grade({manifest,app,trace}){
  const {meta,repeats}=manifest, tasks=plan(repeats)
  assert.ok([1,30].includes(repeats) && meta.freq>0 && meta.freq%1000===0)
  assert.equal(trace.length,tasks.length,"lost trial");assert.equal(trace.length,meta.trials)
  const byTrial=trace.map(()=>[])
  let index=0
  for(const e of app){
    assert.equal(e.trial,index,"event attributed to wrong trial")
    byTrial[index].push(e)
    if(e.end)index++
  }
  assert.equal(index,trace.length,"incomplete fixture")
  const trials=trace.map((row,i)=>detail(row,byTrial[i],tasks[i],i,meta.freq/1000))
  function report(group){
    return {...Object.fromEntries(policies.map(p=>[p,summarize(group.filter(r=>r.policy===p))])),
      versusDirect:{verify:contrast(group,"verify"),refresh:contrast(group,"refresh")}}
  }
  const scenes=Object.fromEntries(cases.map(s=>[s,report(trials.filter(r=>r.scene===s))]))
  return {meta,all:report(trials),scenes,failures:trials.filter(r=>!r.pass).map(r=>({
    index:r.index,seed:r.seed,scene:r.scene,policy:r.policy,issues:r.issues}))}
}
