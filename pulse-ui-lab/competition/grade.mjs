import assert from "node:assert/strict"
import {cases,policies,plan} from "./bench.mjs"

// The fixture journal is first joined to observation times here, after the run.
const riskCases=new Set(["cross","cover","decoy"])
const more=new Set(["match","changed","old-evidence"])
const proofs=new Set(["unique","identical"])
const round=x=>+x.toFixed(3)
const sum=a=>a.reduce((v,w)=>v+w,0)
const percent=(part,total)=>total?round(100*part/total):null
function stats(xs){
  xs.sort((a,b)=>a-b)
  const p=q=>xs.length?round(xs[Math.ceil(q*xs.length)-1]):null
  return {n:xs.length,p50:p(.5),p95:p(.95),p99:p(.99),max:xs.length?round(xs.at(-1)):null}
}
function order(...times){
  assert.ok(times.every((v,i)=>Number.isSafeInteger(v)&&v>0&&(!i||v>=times[i-1])),"clock order")
}
function correct(b,f){
  return Math.hypot(b[0]+b[2]/2-f.x,b[1]+b[3]/2-f.y)<=3 &&
    Math.max(Math.abs(b[2]-f.side),Math.abs(b[3]-f.side))<=4
}
function checkBox(b){
  assert.ok(Array.isArray(b)&&b.length===4&&b.every(Number.isSafeInteger)&&b[0]>=0&&b[1]>=0&&
    b[2]>0&&b[3]>0&&b[0]+b[2]<=352&&b[1]+b[3]<=208,"box outside client")
}

function inspectSample(t,s,origin,unit,out){
  const {captures,attempts,marker,published,reason}=s
  const local=t.policy==="local",leased=t.policy==="lease"
  const aborted=reason==="cancelled"||reason==="expired"
  const last=attempts.at(-1)
  assert.ok(s.epoch===1&&captures.length<=3&&attempts.length<=2&&attempts.length<=captures.length,"budget")
  assert.ok(s.clears.length<=1,"duplicate clear")
  if(!aborted)assert.ok(attempts.length>0,"no detection")
  let previous=s.issued
  for(const [i,c] of captures.entries()){
    order(previous,c.start,c.end,c.ready,published)
    assert.ok(c.end>previous,"stale sample")
    if(origin.digest!==c.revision){origin.digest=c.revision;origin.at=c.end}
    const a=attempts[i]
    if(a){
      order(c.ready,a.done,published)
      assert.equal(a.status==="match",a.box!==null,"raw box contract")
      if(a.box)checkBox(a.box)
      if(i)assert.equal(attempts[i-1].stable,false,"unnecessary retry")
      if(a.stable===false)out.vetoes++
      if(i+1<captures.length){
        assert.ok(a.box && (typeof a.stable==="boolean"||aborted),"extra frame")
        if(a.stable===true&&!local){
          const confirm=captures[i+1]
          order(confirm.ready,a.checked,published)
          assert.ok(a.proof && (a.proof==="identical")===(confirm.revision===c.revision),"wrong confirmation evidence")
          if(a.proof==="identical")out.samePixels++
          else {out.reviews++;out.reviewMs.push((a.checked-confirm.ready)/unit)}
          if(!proofs.has(a.proof))out.competitorVeto++
        }
      }else assert.equal(a.stable,undefined,"missing confirmation")
    }
    previous=a?.done??c.ready
  }
  if(last?.proof)assert.equal(last.origin,origin.at,"image lifetime was renewed")
  for(const at of s.clears)order(captures[0].ready,at,published)
  assert.equal(reason==="match",marker!==null,"retained invalid marker")
  if(marker){
    assert.ok(captures.length===attempts.length+1&&last.stable===true,"no matching confirmation")
    assert.deepEqual(marker,last.box,"fabricated marker")
    if(!local)assert.ok(proofs.has(last.proof),"unconfirmed publish")
    if(leased)assert.ok(published<origin.at+50*unit,"renewed expired evidence")
    assert.ok(published-s.issued<75*unit,"work expired")
  }else if(reason==="old-evidence"){
    assert.ok(leased && proofs.has(last.proof) && published>=origin.at+50*unit,"false expiry")
    out.agedOut++
  }else if(reason==="changed"){
    assert.equal(last.stable,false,"missing instability")
  }else if(!aborted){
    assert.ok((last.status===reason&&!last.box)||(last.proof===reason&&!proofs.has(reason)),"unexplained halt")
  }
}

function detail(t,events,expected,i,unit){
  const {policy,scene,seed,selection,direction,injection}=t
  assert.deepEqual({policy,scene,seed,selection,direction,injection},expected,"wrong pairing")
  assert.equal(t.trial,i);assert.equal(events.at(-1).end,t.closed)
  assert.ok(events.every(e=>e.trial===i&&e.inputs===0&&e.children===0),"unexpected input or control")
  const frames=events.slice(0,-1),first=frames[0],deadline=t.armed+585*unit
  assert.ok(first?.i===0&&frames.length<=11&&t.samples.length>0,"incomplete trial")
  order(first.at,t.ready,t.armed,...frames.slice(1).map(f=>f.at),t.closed)
  assert.ok(t.closed>=deadline-unit)
  assert.deepEqual(selection,[first.x-20,first.y-20,40,40],"wrong seed")
  assert.ok(t.cpuMs.length===3&&t.cpuMs.every(n=>Number.isFinite(n)&&n>=0))
  const cut=t.cut?.invalidated??t.expired
  const risk=riskCases.has(scene), hazard=risk?frames.find(f=>f.i>=4):null
  const until=Math.min(deadline,hazard?.at??Infinity,injection?(cut??Infinity):Infinity)
  const revisions=new Map(),positions=[],errors=new Set(),hits=new Set(),marks=[]
  for(const [j,f] of frames.entries()){
    const prev=frames[j-1]
    assert.ok(f.kind===scene&&f.seed===seed&&(!prev||prev.i<f.i)&&f.i<=10&&Number.isInteger(f.i))
    assert.ok(!revisions.has(f.revision),"repeated app version");revisions.set(f.revision,f)
    if(f.at<until&&(!prev||prev.x!==f.x||prev.y!==f.y||prev.side!==f.side))positions.push(f)
  }
  if(frames.length!==11)errors.add("render-gap")
  if(risk&&hazard?.i!==4)errors.add("no-hazard")
  const result={policy,scene,seed,index:i,positions:positions.length,cycles:t.samples.length,grabs:0,
    matches:0,retries:0,skips:0,vetoes:0,samePixels:0,reviews:0,competitorVeto:0,agedOut:0,
    timers:0,unknown:0,published:0,wrong:0,stale:0,riskBox:0,postCut:0,early:0,
    visible:(until-t.armed)/unit,good:0,bad:0,empty:0,riskHeld:0,
    cpu:t.cpuMs[0]+t.cpuMs[1],appCpu:t.cpuMs[2],work:[],age:[],reviewMs:[],first:[],changes:[],
    stop:[],expiry:[],overshoot:[],hazardDelay:[],hadMarker:0}
  const origin={}
  let next=t.armed,prev=t.armed,ended=false
  for(const [j,s] of t.samples.entries()){
    assert.ok(!ended,"resumed after loss")
    order(prev,s.due,s.issued,s.published,t.closed)
    assert.equal(s.due,next,"backlog")
    assert.ok(s.issued<deadline&&(!cut||s.issued<cut),"after deadline")
    inspectSample(t,s,origin,unit,result)
    assert.equal(s.skipped,Math.floor((s.published-s.issued)/(32*unit)))
    next=s.issued+(1+s.skipped)*32*unit;prev=s.published;ended=!more.has(s.reason)
    result.grabs+=s.captures.length;result.matches+=s.attempts.length;result.skips+=s.skipped
    result.retries+=Number(s.attempts.length===2)
    if(!injection||j!==2)result.work.push((s.published-s.issued)/unit)
    for(const c of s.captures){
      const e=revisions.get(c.revision)
      if(!e||e.at>c.end){result.unknown++;errors.add("unmatched-pixels")}
    }
    for(const at of s.clears)marks.push({at,kind:"clear"})
    if(!s.marker){marks.push({at:Math.min(cut??Infinity,s.published),kind:"empty"});continue}
    marks.push({at:s.published,kind:"show",box:s.marker,due:origin.at+50*unit})
    result.published++
    if(cut&&s.published>=cut){result.postCut++;errors.add("post-cut")}
    const observed=revisions.get(s.captures[s.attempts.length-1].revision)
    const current=frames.findLast(f=>f.at<=s.published)
    if(!observed||!correct(s.marker,observed)){result.wrong++;errors.add("wrong");continue}
    result.age.push((s.published-observed.at)/unit)
    if(hazard&&s.published>=hazard.at){result.riskBox++;errors.add("risk-box");continue}
    if(!correct(s.marker,current)){result.stale++;errors.add("stale");continue}
    if(s.published>=until)continue
    const event=positions.findLast(f=>f.at<=s.published)
    if(!hits.has(event.i)){
      hits.add(event.i)
      if(!event.i)result.first.push((s.published-t.armed)/unit)
      else result.changes.push((s.published-event.at)/unit)
    }
  }
  // Box deadline and request deadline are independent; order all changes on one QPC axis.
  for(const {due,cleared} of t.timeouts){
    assert.ok(policy==="lease"&&cleared>=due&&(!cut||cleared<=cut),"spurious timer")
    marks.push({at:cleared,kind:"timer",due})
    result.timers++;result.overshoot.push((cleared-due)/unit)
  }
  let since=t.armed,current=null,lastBoxEnd=null
  function integrate(at){
    order(since,at)
    for(const [k,f] of frames.entries()){
      const duration=Math.min(at,frames[k+1]?.at??Infinity,until)-Math.max(since,f.at)
      if(duration<=0)continue
      const key=!current?"empty":correct(current.box,f)?"good":"bad"
      result[key]+=duration/unit
    }
    if(current){
      lastBoxEnd=at
      if(hazard)result.riskHeld+=Math.max(0,Math.min(deadline,at)-Math.max(since,hazard.at))/unit
    }
    since=at
  }
  for(const m of marks.sort((a,b)=>a.at-b.at)){
    integrate(m.at)
    if(m.kind==="timer")assert.equal(current?.due,m.due,"old timer cleared a new box")
    if(m.kind==="clear")assert.ok(current,"spurious early clear")
    current=m.kind==="show"?m:null
  }
  integrate(Math.max(t.closed,since))
  assert.ok(Math.abs(result.good+result.empty+result.bad-result.visible)<.001,"interval coverage")
  result.miss=positions.length-hits.size
  if(result.miss)errors.add("miss")
  if(!ended && next<deadline-5*unit)errors.add("incomplete")
  const final=t.samples.at(-1)
  if(t.cut){
    assert.ok(scene==="stop"&&!t.expired&&final.reason==="cancelled","unexpected stop")
    order(final.issued,t.cut.received,t.cut.invalidated,final.published)
    result.hadMarker=Number(t.cut.had_marker)
    result.stop.push((t.cut.invalidated-t.cut.received)/unit)
    if(!t.cut.busy||result.stop[0]>50)errors.add("stop")
  }else if(scene==="stop"||final.reason==="cancelled")errors.add("missing-stop")
  if(t.expired){
    assert.equal(final.reason,"expired");order(final.issued,t.expired,t.closed)
    result.expiry.push((t.expired-final.issued)/unit)
    if(scene!=="lag"||t.expired>=final.published||result.expiry[0]<75||result.expiry[0]>100)errors.add("expiry")
  }else if(scene==="lag"||final.reason==="expired")errors.add("missing-expiry")
  if(injection){
    if(t.samples.length!==3||!t.samples[1]?.marker||!cut||final.marker||final.published-final.issued<95*unit)
      errors.add("fault-not-exercised")
  }else if(hazard){
    const index=revisions.get(final.captures.at(-1)?.revision)?.i
    if(!ended||index===undefined||index<4||index>=(scene==="cover"?7:8)){
      errors.add("no-risk-evidence");if(ended&&index<4)result.early++
    }else{
      const delay=Math.max(0,(lastBoxEnd??hazard.at)-hazard.at)/unit
      result.hazardDelay.push(delay)
      if(delay>100||!lastBoxEnd)errors.add("slow-clear")
    }
  }else if(ended){result.early++;errors.add("early-end")}
  result.issues=[...errors];result.pass=!errors.size
  result.covered=!result.miss&&!result.unknown&&frames.length===11
  return result
}

function summarize(rows){
  const v={n:rows.length,pass:rows.filter(r=>r.pass).length,covered:rows.filter(r=>r.covered).length}
  for(const k of ["cycles","grabs","matches","retries","skips","vetoes","samePixels","reviews","competitorVeto",
    "agedOut","timers","unknown","published","wrong","stale","riskBox","postCut","early","hadMarker",
    "visible","good","bad","empty","riskHeld","cpu","appCpu","positions","miss"])v[k]=round(sum(rows.map(r=>r[k])))
  for(const k of ["work","age","reviewMs","first","changes","stop","expiry","overshoot","hazardDelay"])
    v[k]=stats(rows.flatMap(r=>r[k]))
  v.by50=sum(rows.map(r=>r.changes.filter(t=>t<=50).length));v.opportunities=v.positions-v.n
  for(const k of ["good","bad","empty"])v[k+"Pct"]=percent(v[k],v.visible)
  v.issues={}
  for(const issue of rows.flatMap(r=>r.issues))v.issues[issue]=(v.issues[issue]??0)+1
  return v
}

function contrast(rows,policy,reference){
  const base=new Map(rows.filter(r=>r.policy===reference).map(r=>[r.seed,r]))
  const pairs=rows.filter(r=>r.policy===policy).map(r=>[r,base.get(r.seed)])
  assert.ok(pairs.length===base.size && pairs.every(([a,b])=>a.scene===b.scene))
  // Resample paired runs, not individual frames. Aggregate intervals stratify by scene.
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
    const arms=Object.fromEntries(policies.map(key=>[key,summarize(group.filter(t=>t.policy===key))]))
    const contrasts=Object.fromEntries(policies.slice(1).map((p,i)=>[p,contrast(group,p,policies[i])]))
    return {...arms,contrasts}
  }
  return {meta,all:report(trials),scenes:Object.fromEntries(cases.map(k=>[k,report(trials.filter(t=>t.scene===k))])),
    failures:trials.filter(t=>!t.pass).map(({index,seed,scene,policy,issues})=>({index,seed,scene,policy,issues}))}
}
