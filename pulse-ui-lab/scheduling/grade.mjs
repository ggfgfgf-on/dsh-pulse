import assert from "node:assert/strict"

// Only the offline verifier sees both the renderer state and the observer journal.
const round=n=>+n.toFixed(3)
const sum=xs=>xs.reduce((a,b)=>a+b,0)
function stats(xs){
  const sorted=xs.slice().sort((a,b)=>a-b)
  const q=p=>xs.length?round(sorted[Math.ceil(xs.length*p)-1]):null
  return {n:xs.length,p50:q(.50),p95:q(.95),p99:q(.99)}
}
const nondecreasing=xs=>xs.every((x,i)=>Number.isSafeInteger(x) && x>0 && (!i || xs[i-1]<=x))
const equal=(a,b)=>a.x===b.x && a.y===b.y && a.side===b.side
function fits(b,a){
  return b && Math.hypot(b[0]+b[2]/2-a.x,b[1]+b[3]/2-a.y)<=3 &&
    Math.abs(b[2]-a.side)<=4 && Math.abs(b[3]-a.side)<=4
}
function validBox(b){
  return Array.isArray(b) && b.length===4 && b.every(Number.isSafeInteger) && b[0]>=0 && b[1]>=0 &&
    b[2]>0 && b[3]>0 && b[0]+b[2]<=352 && b[1]+b[3]<=208
}

function analyze(row,events,task,index,unit){
  const {scene,seed,policy,direction,selection,injection}=row
  assert.deepEqual({scene,seed,policy,direction,selection,injection},task,"schedule mismatch")
  const frames=events.slice(0,-1),finish=events.at(-1)
  assert.equal(index,row.trial)
  assert.ok(frames.length && frames[0].i===0 && frames.length<=11,"missing app start")
  assert.ok(events.every(e=>e.trial===index && e.inputs===0 && e.children===0),"foreign trial or input")
  assert.equal(finish.end,row.closed)
  assert.ok(nondecreasing([frames[0].at,row.ready,row.armed,...frames.slice(1).map(e=>e.at),row.closed]),"app clock order")
  assert.ok(row.closed-row.armed>=584*unit)
  assert.ok(Array.isArray(row.cpuMs) && row.cpuMs.length===3 && row.cpuMs.every(x=>Number.isFinite(x) && x>=0))
  const risk=["cross","cover","decoy"].includes(scene)
  const valid=new Map(),positions=[]
  let last=null, hazard=null
  for(const f of frames){
    assert.ok(f.seed===seed && f.kind===scene && Number.isInteger(f.i) && f.i<=10 && (!last || f.i>last.i))
    assert.ok(!valid.has(f.revision) && typeof f.revision==="string","repeated app revision")
    valid.set(f.revision,f)
    if(risk && f.i>=4 && !hazard)hazard=f
    if(!hazard && (!last || !equal(last,f)))positions.push(f)
    last=f
  }
  assert.deepEqual(selection,[frames[0].x-20,frames[0].y-20,40,40],"bad initial selection")
  const seen=new Set(), hits=new Map(), errors=new Set()
  const out={index,scene,seed,policy,frames:frames.length,drawMiss:11-frames.length,
    attempts:row.samples.length,skipped:0,unknown:0,repeat:0,neverCaptured:0,
    needed:positions.length,miss:0,wrong:0,stale:0,riskBox:0,postCut:0,
    cpu:row.cpuMs,epochMs:(row.closed-row.armed)/unit, first:[],events:[],grab:[],match:[],
    work:[],age:[],stop:[],hazard:[],expiry:[],spacing:[],publish:0}
  if(frames.length!==11)errors.add("render-gap")
  if(risk && (!hazard || hazard.i!==4))errors.add("missing-hazard")
  let next=row.armed, until=row.armed, closed=false, previous=null
  for(const [j,s] of row.samples.entries()){
    assert.ok(!closed && s.epoch===1,"dispatch after termination")
    assert.ok(nondecreasing([until,s.due,s.issued,s.start,s.end,s.compute,s.done,s.published,row.closed]),"time order or backlog")
    assert.equal(s.due,next,"queued or early observation")
    assert.ok(s.due<row.armed+585*unit && s.issued>=s.due,"invalid schedule")
    // Keep boundary overruns in the denominator; they are failed trials, not corrupt logs.
    if(s.issued>=row.armed+585*unit)errors.add("launch-overrun")
    assert.ok(Number.isInteger(s.period) && (policy==="adaptive" ? s.period>=32 && s.period<=48 :
      s.period===(policy==="panel"?145:32)),"sampling budget")
    const step=unit*s.period
    assert.equal(s.skipped,Math.floor((s.published-s.issued)/step),"skipped ticks")
    next=s.issued+(1+s.skipped)*step;until=s.published
    out.skipped+=s.skipped
    if(previous)out.spacing.push((s.issued-previous.issued)/unit)
    previous=s
    assert.equal(s.raw==="match",s.found!==null,"raw box missing")
    if(s.found)assert.ok(validBox(s.found))
    assert.equal(s.reason==="match",s.marker!==null,"invalidated marker retained")
    if(s.marker)assert.deepEqual(s.marker,s.found,"invented marker")
    if(s.reason!=="cancelled" && s.reason!=="expired")assert.equal(s.reason,s.raw)
    if(s.reason!=="match")closed=true
    out.grab.push((s.end-s.start)/unit)
    if(!injection || j!==2){
      out.match.push((s.done-s.compute)/unit)
      out.work.push((s.published-s.issued)/unit)
    }
    const observed=valid.get(s.revision)
    if(!observed || observed.at>s.end){out.unknown++;errors.add("invalid-capture");continue}
    if(seen.has(observed.i))out.repeat++
    seen.add(observed.i)
    if(!s.marker)continue
    out.publish++
    if(row.cut && s.published>=row.cut.invalidated || row.expired && s.published>=row.expired){
      out.postCut++;errors.add("post-cut")
    }
    if(s.published-s.issued>=75*unit)errors.add("late-work")
    out.age.push((s.published-observed.at)/unit)
    const current=frames.findLast(f=>f.at<=s.published)
    if(hazard && s.published>=hazard.at){out.riskBox++;errors.add("unsafe");continue}
    if(!fits(s.marker,observed)){out.wrong++;errors.add("wrong");continue}
    if(!fits(s.marker,current)){out.stale++;errors.add("stale");continue}
    const event=positions.findLast(f=>f.at<=s.published)
    if(!hits.has(event.i)){
      hits.set(event.i,s.published)
      if(event.i===0)out.first.push((s.published-row.armed)/unit)
      else out.events.push((s.published-event.at)/unit)
    }
  }
  out.neverCaptured=frames.length-seen.size
  out.miss=positions.length-hits.size
  if(out.miss)errors.add("miss")
  if(!row.samples.length)errors.add("empty")
  if(injection && row.samples.length!==3)errors.add("no-injection")
  const final=row.samples.at(-1)
  if(row.cut){
    const cut=row.cut
    assert.ok(scene==="stop" && nondecreasing([final.compute,cut.received,cut.invalidated,row.closed]),"stop clock")
    out.stop.push((cut.invalidated-cut.received)/unit)
    if(!cut.busy || !cut.had_marker || cut.invalidated>final.done || final.reason!=="cancelled" || out.stop[0]>50)
      errors.add("stop")
  }else if(scene==="stop")errors.add("stop")
  if(row.expired){
    assert.ok(nondecreasing([final.issued,row.expired,row.closed]) && final.reason==="expired","expiry clock")
    out.expiry.push((row.expired-final.issued)/unit)
    if(scene!=="lag" || row.expired>=final.done || out.expiry[0]<75 || out.expiry[0]>100)errors.add("expiry")
  }else if(scene==="lag")errors.add("expiry")
  if(injection && row.samples.length===3){
    if(!row.samples[1].marker || !final.found || final.marker || final.done-final.compute<95*unit)errors.add("injection")
  }else if(hazard){
    if(!closed || !final || final.published<hazard.at || !valid.has(final.revision) || valid.get(final.revision).i<4){
      errors.add("early-or-no-withdrawal")
    }else{
      out.hazard.push((final.published-hazard.at)/unit)
      if(out.hazard[0]>100)errors.add("slow-withdrawal")
    }
  }else if(closed)errors.add("early-end")
  if(!closed && next<row.armed+580*unit)errors.add("incomplete")
  // Separately account for incomplete coverage, late readback and the time for
  // which the last logical marker would disagree with the already-rendered scene.
  out.noImage=positions.filter((p,i)=>!hits.has(p.i) && !frames.some(f=>
    f.i>=p.i && f.i<(positions[i+1]?.i ?? hazard?.i ?? Infinity) && seen.has(f.i))).length
  out.noCurrent=out.miss-out.noImage
  out.heldMs=0;out.conflictMs=0
  for(const [j,s] of row.samples.entries()){
    if(!s.marker)continue
    const clear=Math.min(row.samples[j+1]?.published??row.closed, row.cut?.invalidated??Infinity,
      row.expired??Infinity, row.closed)
    out.heldMs+=(clear-s.published)/unit
    for(const [i,f] of frames.entries()){
      const duration=Math.min(clear,frames[i+1]?.at??row.closed)-Math.max(s.published,f.at)
      if(duration<=0)continue
      if((hazard && f.i>=hazard.i) || !fits(s.marker,f))out.conflictMs+=duration/unit
    }
  }
  if(row.cut)assert.ok(!row.samples.some(s=>s.issued>=row.cut.invalidated),"request after stop")
  if(row.expired)assert.ok(!row.samples.some(s=>s.issued>=row.expired),"request after timeout")
  if(final?.reason==="expired")assert.ok(row.expired,"missing watchdog event")
  if(final?.reason==="cancelled")assert.ok(row.cut,"missing cancellation")
  if(closed && final.reason!=="cancelled" && final.reason!=="expired" && risk && hazard && final.published>=hazard.at){
    const at=valid.get(final.revision)?.i
    if(at>=(scene==="cover"?7:8))errors.add("no-risk-observation")
  }
  out.validatedFirst=out.first.length && out.first[0]<=100?1:0
  out.errors=[...errors];out.pass=!errors.size
  out.covered=out.miss===0 && !out.drawMiss && !out.unknown
  return out
}

function aggregate(rows){
  const result={n:rows.length,pass:rows.filter(r=>r.pass).length,coverage:rows.filter(r=>r.covered).length}
  for(const key of ["frames","drawMiss","attempts","skipped","unknown","repeat","neverCaptured",
                   "needed","miss","noImage","noCurrent","wrong","stale","riskBox","postCut","publish","validatedFirst"])
    result[key]=sum(rows.map(r=>r[key]))
  for(const key of ["epochMs","grab","match","work","age","first","events","hazard","stop","expiry","spacing"])
    result[key]=stats(rows.flatMap(r=>r[key]))
  result.by50=rows.flatMap(r=>r.events).filter(t=>t<=50).length
  result.changes=result.needed-result.n
  result.heldMs=round(sum(rows.map(r=>r.heldMs)))
  result.conflictMs=round(sum(rows.map(r=>r.conflictMs)))
  result.conflictPct=result.heldMs?round(100*result.conflictMs/result.heldMs):null
  result.cpuMs=[0,1,2].map(i=>round(sum(rows.map(r=>r.cpu[i]))))
  result.failures={}
  for(const error of rows.flatMap(r=>r.errors))result.failures[error]=(result.failures[error]||0)+1
  return result
}

function bootstrap(deltas){
  const mean=a=>sum(a)/a.length
  let state=31337
  const draws=[]
  for(let i=0;i<4000;i++){
    draws.push(mean(deltas.map(()=>{
      state=(Math.imul(1664525,state)+1013904223)>>>0
      return deltas[Math.floor(state/4294967296*deltas.length)]
    })))
  }
  draws.sort((a,b)=>a-b)
  return {mean:round(mean(deltas)),ci95:[round(draws[99]),round(draws[3899])]}
}

function compare(rows,base){
  const bySeed=new Map(rows.filter(r=>r.policy===base).map(r=>[r.seed,r]))
  const pairs=rows.filter(r=>r.policy==="adaptive").map(r=>[r,bySeed.get(r.seed)])
  assert.ok(pairs.length===bySeed.size && pairs.every(([a,b])=>a.scene===b.scene))
  const difference=fn=>bootstrap(pairs.map(([a,b])=>fn(a)-fn(b)))
  return {n:pairs.length,passPoints:difference(r=>100*Number(r.pass)),captures:difference(r=>r.attempts),
    coveragePoints:difference(r=>100*Number(r.covered)),staleBoxes:difference(r=>r.stale),
    observerCpuMs:difference(r=>r.cpu[0]+r.cpu[1])}
}

export function grade({plan,events,traces,meta}){
  assert.ok(meta.freq>0 && meta.freq%1000===0 && meta.trials===plan.length)
  assert.equal(traces.length,plan.length,"lost trial")
  const journals=plan.map(()=>[])
  let index=0
  for(const e of events){
    assert.equal(e.trial,index,"journal gap or mixed trial")
    journals[index].push(e)
    if(e.end)index++
  }
  assert.equal(index,plan.length,"missing app end")
  const rows=traces.map((t,i)=>analyze(t,journals[i],plan[i],i,meta.freq/1000))
  const summarize=group=>Object.fromEntries(["panel","fast","adaptive"].map(p=>
    [p,aggregate(group.filter(r=>r.policy===p))]))
  const scenes={}
  for(const kind of new Set(rows.map(r=>r.scene))){
    const subset=rows.filter(r=>r.scene===kind)
    scenes[kind]={...summarize(subset),versusFast:compare(subset,"fast"),versusPanel:compare(subset,"panel")}
  }
  const failures=rows.filter(r=>!r.pass).map(({index,scene,policy,seed,errors})=>({index,scene,policy,seed,errors}))
  return {meta,all:summarize(rows),scenes,failures}
}
