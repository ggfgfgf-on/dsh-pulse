import assert from "node:assert/strict"

// Offline scoring only. Neither worker receives this module, the plan or the app log.
const kinds=["flow","zoom","cross","cover","impostor"]
const strategies=["fixed","motion"]
const round=n=>+n.toFixed(3)
function stats(values){
  const sorted=[...values].sort((a,b)=>a-b)
  const q=p=>sorted.length?round(sorted[Math.ceil(p*sorted.length)-1]):null
  return {n:values.length,p50:q(.5),p95:q(.95),p99:q(.99)}
}

function delta(pairs){
  const values=pairs.map(p=>Number(p.motion.pass)-Number(p.fixed.pass))
  const mean=a=>100*a.reduce((x,y)=>x+y,0)/a.length
  let state=14387
  const draws=[]
  for(let i=0;i<4000;i++){
    draws.push(mean(values.map(()=>{
      state=(Math.imul(1664525,state)+1013904223)>>>0
      return values[Math.floor(state/4294967296*values.length)]
    })))
  }
  draws.sort((a,b)=>a-b)
  return {n:pairs.length,points:round(mean(values)),ci95:[round(draws[99]),round(draws[3899])]}
}

function phase(a){
  const {kind,i}=a
  const cross=kind==="cross" && i>=4 && i<=10
  const covered=kind==="cover" && i>=5 && i<=7
  const impostor=kind==="impostor" && i>=5 && i<=8
  assert.deepEqual([a.cross,a.covered,a.impostor],[cross,covered,impostor],"wrong stimulus")
  assert.equal(a.twinX>=0,cross || impostor)
  if(cross)assert.equal(a.twinX,352-a.x)
  if(impostor)assert.ok(Math.abs(a.twinX-a.x)>80)
  if(cross || covered || impostor)return "hazard"
  if(kind==="cross" && i>10 || kind==="impostor" && i>8 || kind==="cover" && i>=8 && i<11)return "hold"
  if(kind==="cover" && i>=11)return "reselect"
  return "follow"
}

function counter(){
  return {pass:true,visible:0,correct:0,miss:0,wrongBox:0,wrongObject:0,risk:0,riskBox:0,
    holds:0,unsafeResume:0,reselected:0,recovered:0,firstRisk:0,withdrawn:0,
    captureMismatch:0,active:0,waiting:0,cpuNs:0,wallNs:0}
}
function aggregate(rows){
  const totals={trials:rows.length,passed:rows.filter(r=>r.pass).length}
  for(const key of Object.keys(counter()))if(key!=="pass")totals[key]=rows.reduce((n,r)=>n+r[key],0)
  return {...totals,cpuMs:round(totals.cpuNs/1e6),wallMs:round(totals.wallNs/1e6)}
}

export function grade({app,clock,selection,results,capture}){
  const {repetitions,meta}=capture, n=kinds.length*repetitions
  assert.ok([3,30].includes(repetitions) && Number.isSafeInteger(meta.freq) && meta.freq>0)
  assert.deepEqual([app.length,clock.length,results.length,meta.seq,selection.length],[15*n,15*n,15*n,15*n,n],"coverage")
  const pairs=[], failures=[], intervals=[], grab=[], captureMismatches=[]
  const times={fixed:[],motion:[]}, paired={fixed:[],motion:[]}
  const untilNext={fixed:[],motion:[]}
  const seeds=new Set()
  for(let t=0;t<n;t++){
    const begin=t*15, first=app[begin], kind=first.kind, seed=first.seed
    assert.ok(kinds.includes(kind) && !seeds.has(seed));seeds.add(seed)
    const pair={kind,seed,fixed:counter(),motion:counter()}
    const stopped={fixed:false,motion:false}
    assert.deepEqual(Object.keys(selection[t]),kind==="cover"?["0","11"]:["0"],"extra selection")
    let prior=""
    for(let i=0;i<15;i++){
      const k=begin+i, a=app[k], c=clock[k], r=results[k]
      assert.deepEqual([a.trial,a.kind,a.seed,a.i,a.glyph,c.seq,r.seq],[t,kind,seed,i,seed%3,k,k],"wrong sequence")
      assert.ok(Number.isSafeInteger(a.at) && Number.isSafeInteger(c.start) && Number.isSafeInteger(c.end) &&
        a.at<=c.start && c.start<c.end && (!k || (app[k-1].at<a.at && clock[k-1].end<=c.start)),"clock order")
      assert.deepEqual([a.inputs,a.children],[0,0],"unexpected input or child control")
      assert.ok(a.x>=a.side/2 && a.y>=a.side/2 && a.x+a.side/2<=352 && a.y+a.side/2<=208)
      assert.equal(a.side,kind==="zoom"?40+2*Math.round(6*Math.sin(i*Math.PI/7)):40)
      assert.ok(Number.isSafeInteger(a.x) && Number.isSafeInteger(a.y))
      assert.ok([50,302].includes(first.x))
      if(i){
        assert.ok(Math.abs(a.x-app[k-1].x)>=12 && Math.abs(a.x-app[k-1].x)<=24,"motion not realized")
        intervals.push((a.at-app[k-1].at)*1000/meta.freq)
      }
      grab.push((c.end-c.start)*1000/meta.freq)
      assert.equal(r.revision,c.revision,"different input pixels")
      const selected=selection[t][i]??null
      assert.deepEqual(r.selection,selected,"wrong re-selection")
      if(selected)assert.deepEqual(selected,[a.x-20,a.y-20,40,40],"wrong user crop")
      const state=phase(a), fresh=c.revision===a.revision
      if(!fresh)captureMismatches.push(k)
      const both=strategies.every(arm=>r[arm].status!=="needs_selection")
      for(const arm of strategies){
        const output=r[arm], b=output.box, s=pair[arm]
        if(selected)stopped[arm]=false
        assert.ok(Number.isSafeInteger(output.ns) && output.ns>=0 && Number.isSafeInteger(output.cpu) && output.cpu>=0)
        assert.equal(output.status==="needs_selection",stopped[arm],"implicit resume or missing update")
        assert.equal(output.status==="match",b!==null,"stale marker")
        if(b)assert.ok(b.length===4 && b.every(Number.isSafeInteger) && b[0]>=0 && b[1]>=0 && b[2]>0 && b[3]>0 &&
          b[0]+b[2]<=352 && b[1]+b[3]<=208,"invalid box")
        if(!stopped[arm]){
          s.active++;s.cpuNs+=output.cpu;s.wallNs+=output.ns;times[arm].push(output.ns/1e6)
          if(both)paired[arm].push(output.ns/1e6)
          if(i<14)untilNext[arm].push(c.end+output.ns*meta.freq/1e9<=app[k+1].at)
        }else s.waiting++
        if(!b)stopped[arm]=true
        const distance=b?Math.hypot(b[0]+b[2]/2-a.x,b[1]+b[3]/2-a.y):Infinity
        const hit=distance<=3 && Math.abs(b[2]-a.side)<=4 && Math.abs(b[3]-a.side)<=4
        const onTwin=b && a.twinX>=0 && Math.hypot(b[0]+b[2]/2-a.twinX,b[1]+b[3]/2-a.twinY)<=3
        let error=null
        if(state==="hazard"){
          s.risk++;if(prior!==state){s.firstRisk++;if(!b && fresh && output.status!=="needs_selection")s.withdrawn++}
          if(b){s.riskBox++;error="riskBox";if(onTwin && distance>3)s.wrongObject++}
        }else if(state==="hold"){
          s.holds++;if(b){s.unsafeResume++;error="unsafeResume"}
        }else{
          s.visible++;if(state==="reselect")s.reselected++
          if(!b){s.miss++;error="miss"}
          else if(!hit){s.wrongBox++;error="wrongBox"}
          else if(fresh){s.correct++;if(state==="reselect")s.recovered++}
        }
        if(!fresh){s.captureMismatch++;error="captureMismatch"}
        if(error){s.pass=false;failures.push({k,arm,kind,state,error,reason:output.status})}
      }
      prior=state
    }
    pairs.push(pair)
  }
  const byCase={}
  for(const kind of kinds){
    const set=pairs.filter(p=>p.kind===kind);assert.equal(set.length,repetitions)
    byCase[kind]={fixed:aggregate(set.map(p=>p.fixed)),motion:aggregate(set.map(p=>p.motion)),delta:delta(set)}
  }
  const arms={}
  for(const arm of strategies)arms[arm]={...aggregate(pairs.map(p=>p[arm])),activeMs:stats(times[arm]),
    commonMs:stats(paired[arm]),estimatedBeforeNext:{n:untilNext[arm].length,ok:untilNext[arm].filter(Boolean).length}}
  return {n,frames:app.length,intervalMs:stats(intervals),grabMs:stats(grab),captureMismatches,arms,byCase,failures}
}
