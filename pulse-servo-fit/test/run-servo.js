import {Cadence, Reservoir, MODES, inputs} from "../servo.js"
import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {resolve} from "node:path"
import {createHash} from "node:crypto"

const limit=(v,a,b)=>Math.min(b,Math.max(a,v))
function rng(s){return ()=>((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296)}
const STEP=16,N=950, SPAN=STEP*N
// Exogenous trace indexed by wall time; never draw random numbers inside a policy run.
export function tape(seed,scenario){
  const r=rng(seed), frames=[], events=[]
  let next=20, active=0, phase=0, cue=0, busyUntil=0, until=0, kind="", lag=0, previous=0, occlusion=0
  const shifted=scenario==="shifted", blind=scenario==="unannounced"
  for(let k=0;k<N;k++){
    if(k===next && k<N-70){
      const lead=blind?0:3+Math.floor(r()*(shifted?24:15)), duration=5+Math.floor(r()*14)
      cue=k+lead;until=cue+duration; kind=r()<.2?"decoy":"signal"
      active=blind?0:until+Math.floor(r()*7);busyUntil=blind||r()<.36?0:cue+Math.floor(2+r()*7)
      events.push({id:events.length,at:cue*STEP,until:until*STEP,kind});next=until+15+Math.floor(r()*36)
    }
    const isActive=k<active && !blind
    if(shifted && r()<.014)occlusion=1+Math.floor(r()*6)
    const lost=r()<(shifted?.10:.025)||occlusion>0;occlusion--
    if(shifted && k%110===0)lag=r()<.5?19:2
    const workMs=Math.round(3+r()*7+(shifted?lag:0)+(r()<(shifted?.06:.01)?20:0))
    const showing=k>=cue && k<until
    const content=showing?(kind==="signal"?1:2):0
    phase+=r()*(isActive?(shifted?.42:.28):.006)
    if(r()<.007)phase+=.15
    previous=.9*previous+.1*r()
    frames.push({ms:k*STEP,phase:phase+.01*previous,content,event:showing?events.length-1:-1,
      pending:k<busyUntil,workMs,lost})
  }
  return {events,frames}
}

export function difference(a,b){if(!a)return 0;return Math.min(1,(a.content===b.content?0:.32)+.105*Math.abs(b.phase-a.phase))}
function collect(training,variable){
  const samples=[], r=rng(121)
  for(const tr of training){
    let last=null,t=0;const cell=new Reservoir(variable)
    for(let k=0;k<tr.frames.length-11;k+=2+Math.floor(8*r())){
      const f=tr.frames[k];if(f.lost)continue
      const now=f.ms+f.workMs,dt=last?now-t:80
      if(dt>500)cell.reset()
      const x=cell.step(...inputs(difference(last,f),f.pending,f.workMs),Math.min(dt,500))
      // Future differences are labels for training only. No event times in the input.
      const y=limit(difference(f,tr.frames[k+7])*6,0,1)
      samples.push({x,y});last=f;t=now
    }
  }
  return samples
}

function ridge(samples){
  const m=12,G=Array.from({length:m},(_,i)=>Float64Array.from({length:m+1},(_,j)=>i===j?.7:0))
  for(const {x,y} of samples){for(let i=0;i<m;i++){
    for(let j=0;j<m;j++)G[i][j]+=x[i]*x[j]
    G[i][m]+=x[i]*y
  }}
  for(let i=0;i<m;i++){
    const d=G[i][i];for(let j=i;j<=m;j++)G[i][j]/=d
    for(let k=0;k<m;k++)if(k!==i){let a=G[k][i];for(let j=i;j<=m;j++)G[k][j]-=a*G[i][j]}
  }
  return G.map(row=>+row[m].toFixed(9))
}

export function fitServo(){
  const train=Array.from({length:90},(_,i)=>tape(1031+i,i%3===0?"shifted":"standard"))
  return {liquid:ridge(collect(train,true)),constant:ridge(collect(train,false))}
}

const round=n=>Math.round(n*100)/100
const q=(list,p)=>list.length?list.slice().sort((a,b)=>a-b)[Math.ceil(p*list.length)-1]:null
export function evaluate(tapes,mode,weights,factory=null){
  let captures=0,dropped=0,wrong=0,decoys=0,gone=0,total=0,budget=0,late=0;const delays=[],loss=[]
  for(const tr of tapes){
    const clock=factory?factory():new Cadence(mode,weights[mode]), seen=new Map()
    let next=0,last=null,period=125,credit=3,refill=0
    for(const f of tr.frames){
      if(f.ms<next)continue
      credit=Math.min(3,credit+(f.ms-refill)/80);refill=f.ms
      if(credit<.999999)continue
      credit--
      captures++;budget+=f.workMs
      if(f.lost){dropped++;next=f.ms+Math.max(period,f.workMs+1);continue}
      const now=f.ms+f.workMs,delta=difference(last,f)
      period=clock.observe({ms:now,delta,pending:f.pending,workMs:f.workMs})
      next=Math.max(now+1,f.ms+period);last=f
      // The detector is deliberately identical for all policies. Only timing is scored.
      if(f.content===1 && !seen.has(f.event))seen.set(f.event,now)
    }
    for(const e of tr.events){
      if(e.kind==="decoy"){decoys++;wrong+=Number(seen.has(e.id));continue}
      total++;const at=seen.get(e.id)
      if(at===undefined||at>=e.until){gone++;loss.push(300);if(at!==undefined)late++;continue}
      const latency=at-e.at;delays.push(latency);loss.push(latency)
    }
  }
  return {mode,events:total,decoys,falseAlarms:wrong,missed:gone,late,hitPct:round(100*delays.length/total),
    hz:round(1000*captures/(tapes.length*SPAN)),captures,dropped,busyPct:round(100*budget/(tapes.length*SPAN)),
    p50:q(delays,.5),p95:q(delays,.95),loss:round(loss.reduce((a,b)=>a+b,0)/loss.length)}
}

export function runServo(weights){
  const scenarios={}
  for(const [i,name] of ["standard","shifted","unannounced"].entries()){
    const tapes=Array.from({length:96},(_,k)=>tape(40001+i*500+k,name))
    const hash=createHash("sha256");for(const t of tapes)hash.update(JSON.stringify(t))
    scenarios[name]={sha256:hash.digest("hex"),rows:MODES.map(m=>evaluate(tapes,m,weights))}
  }
  return {clockUnit:"ms; simulated observation only, no actions",tick:STEP,seriesPerCondition:96,duration:SPAN,scenarios}
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const train=process.argv.includes("--train")
  const result=train?fitServo():runServo(JSON.parse(readFileSync(new URL("../servo-model.json",import.meta.url),"utf8")))
  console.log(JSON.stringify(result,null,2))
}
