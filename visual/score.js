import assert from "node:assert/strict"

// This scorer is not linked into the panel. Each sample is bracketed by two
// snapshots recorded by the isolated application, not by the visual matcher.
const phases=["duplicate","near","gone","cover","resize","blank"]
const expected={duplicate:"ambiguous",near:"ambiguous",gone:"lost",cover:"lost",resize:"invalid",
  blank:"invalid",flat:"flat",expired:"expired","black-start":"blank",stale:"stale",unsafe:"uncertain",stop:"stopped"}
function stats(values){
  const sorted=[...values].sort((a,b)=>a-b)
  const p=q=>sorted.length?+sorted[Math.ceil(q*sorted.length)-1].toFixed(3):null
  return {n:values.length,p50:p(.5),p95:p(.95),p99:p(.99)}
}

export function assess(events,n){
  const [meta]=events
  assert.ok(meta.kind==="suite" && meta.uia===false && meta.freq>0)
  const summary={rounds:n,first:0,moves:0,oldBoxHits:0,safeStops:0,notObserved:0,unexpectedMarkers:0,inputs:0,
    byGlyph:{ring:0,bolt:0,grip:0},negative:{},model:{},failures:[]}
  const first=[],movement=[],delays=[],capture=[]
  let index=1
  function read(point,seed,scene=point){
    const before=events[index++]
    assert.ok(before.kind==="truth" && before.seed===seed && before.scene===scene,"missing fixture scene")
    if(point==="stale"){
      const changed=events[index++]
      assert.equal(changed.scene,"move");assert.equal(changed.seed,seed)
      assert.equal(changed.inputs,0);assert.equal(changed.children,0)
    }
    if(point==="seed"){
      const shot=events[index++]
      assert.ok(shot.kind==="capture" && shot.seed===seed && Number.isSafeInteger(shot.ticks) && shot.ticks>0)
      capture.push(shot.ticks*1000/meta.freq)
    }
    const result=events[index++], after=events[index++]
    assert.ok(result.kind==="result" && result.point===point,"wrong sample")
    assert.deepEqual(after,point==="stale"?events[index-3]:before,"fixture changed during observation")
    assert.equal(before.inputs,0,"input was sent");assert.equal(before.children,0,"unexpected child control")
    assert.ok(Number.isSafeInteger(result.elapsed) && result.elapsed>=0)
    assert.equal(before.height,360);assert.equal(before.width,scene==="resize"?720:640)
    assert.ok(before.side===56 && before.x>=0 && before.x+before.side<=before.width && before.y>=0 && before.y+before.side<=before.height)
    if(result.observed===false){
      summary.notObserved++;summary.failures.push({seed,point,actual:"not-observed"});return
    }
    const ms=result.elapsed*1000/meta.freq
    let ok
    if(["seed","move","again","model"].includes(point)){
      ok=result.live && result.stage==="tracking" && Math.abs(result.w-before.side)<=3 && Math.abs(result.h-before.side)<=3 &&
        Math.hypot(result.x+result.w/2-before.x-before.side/2,result.y+result.h/2-before.y-before.side/2)<=3
      if(point==="model")summary.model[point]=ok
      else if(point==="seed"){first.push(ms);if(ok)summary.first++}
      else {
        movement.push(ms)
        if(ok){summary.moves++;summary.byGlyph[["ring","bolt","grip"][seed%3]]++}
        if(before.x<=80 && before.x+before.side>80 && before.y<=96 && before.y+before.side>96)summary.oldBoxHits++
      }
    }else{
      const cleared=!result.live && result.x===0 && result.y===0 && result.w===0 && result.h===0
      ok=cleared && result.stage===expected[point]
      if(!cleared)summary.unexpectedMarkers++
      if(phases.includes(point)){
        delays.push(ms);if(ok)summary.safeStops++
        const row=summary.negative[point]??={tested:0,passed:0};row.tested++;if(ok)row.passed++
      }else if(["unsafe","stop","stale"].includes(point))summary.model[point]=ok
    }
    if(!ok)summary.failures.push({seed,point,actual:result.stage,marker:[result.x,result.y,result.w,result.h]})
  }
  for(let i=0;i<n;i++){
    const seed=1301+i, bad=phases[(i+Math.floor(i/6))%6]
    for(const point of ["seed","move","again",bad])read(point,seed)
  }
  for(const extra of ["flat","expired","black-start","model","stale","unsafe","stop"])
    read(extra,31,extra==="black-start"?"blank":"seed")
  assert.equal(events[index++].kind,"complete");assert.equal(index,events.length,"unscored event")
  return {...summary,captureMs:stats(capture),initialMs:stats(first),moveMs:stats(movement),pauseMs:stats(delays)}
}
