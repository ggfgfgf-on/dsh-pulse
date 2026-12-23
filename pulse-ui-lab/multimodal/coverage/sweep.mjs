// Deterministic logical-clock probe. No desktop, model calls, input devices or changes to the schedulers.
import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import {Cadence} from "../../../dsh-pulse/servo.js"
import {DuplexClock} from "../../../dsh-pulse/authoring/sense/duplex.js"
import {features} from "../../../dsh-pulse/authoring/sense/acoustics.js"

const scenes=["aligned","vision","none","mismatch"], spans=[16,32,48,64,80,96,128]
const levels=[.44,.49,.54,.59], tick=16, work=6, reads=13
const tone=features(Float32Array.from({length:256},(_,i)=>.12*Math.sin(2*Math.PI*i/16))).vector
const blank=Array(8).fill(0)
const local=file=>new URL(file,import.meta.url)
const files=["PROTOCOL.zh.md","sweep.mjs","../../../dsh-pulse/servo.js",
  ...["duplex.js","dual1.f32","dual1.json","acoustics.js"].map(f=>"../../../dsh-pulse/authoring/sense/"+f)]
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,createHash("sha256").update(await readFile(local(f))).digest("hex")])))
const frozen=await hashes()

function makeTape(scene,start,span,symbol){
  const cue=scene==="mismatch"?start+(start<528?224:-224):start
  const hints=scene==="aligned"||scene==="mismatch"
  return {
    // Both observers receive the identical side channel, independent of image reads.
    cues(t){
      return {sound:hints && t>=cue-208 && t<cue-80?tone:blank,
        text:hints && t>=cue-160 && t<cue-144?"refresh\n":null}
    },
    capture(t){
      const frame=Array(16).fill(.105)
      frame.fill(.155,0,4);frame[9]=frame[10]=.18
      if(scene!=="none" && t>=cue-160 && t<cue)frame[4+Math.floor((t-cue+160)/32)%4]+=.32
      if(t>=start && t<start+span)frame[9]=frame[10]=symbol===null ? .72 : levels[symbol]
      return frame
    }
  }
}

function decode(frame){
  const code=levels.indexOf(frame[9])
  return code<0||frame[9]!==frame[10]?null:code
}

function run(tape,adaptive){
  const clock=adaptive?new DuplexClock():new Cadence("fixed80")
  const path=[],found=[]
  let due=0,smoothed=blank,previous=null
  for(let t=0;t<1024;t+=tick){
    const {sound,text}=tape.cues(t)
    smoothed=sound.map((v,i)=>.55*smoothed[i]+.45*v)
    if(adaptive){clock.hear(smoothed,t);if(text)clock.fragment(text,t)}
    if(t!==due)continue
    const frame=tape.capture(t),code=decode(frame)
    if(code!==null)found.push({at:t,ready:t+work,code})
    path.push(t)
    if(path.length===reads)break
    const delta=previous?frame.filter((v,i)=>Math.abs(v-previous[i])>.08).length/16:0
    const interval=adaptive?clock.observe(frame,work,t+work).interval:
      clock.observe({ms:t+work,delta,pending:false,workMs:work})
    assert.ok(interval%tick===0 && interval>=32 && interval<=128)
    due+=interval;previous=frame
  }
  assert.equal(path.length,reads);assert.equal(path.at(-1),adaptive?1008:960)
  return {path,found}
}

function evaluate({path,found},start,end,symbol){
  if(!found.length)return {status:"absent",path}
  const {at,ready,code}=found[0]
  assert.ok(at>=start && at<end)
  const status=code!==symbol?"wrong":ready>=end?"expired":"hit"
  return {status,at,ready,code,path}
}

function summary(rows){
  const stats={n:rows.length,both:0,onlyFixed:0,onlyDuplex:0,neither:0}
  for(const {fixed,duplex} of rows){
    const x=fixed.status==="hit",y=duplex.status==="hit"
    stats[x?(y?"both":"onlyFixed"):(y?"onlyDuplex":"neither")]++
  }
  for(const key of ["fixed","duplex"]){
    const part=rows.map(r=>r[key]),hits=rows.filter(r=>r[key].status==="hit")
    const latency=hits.map(r=>r[key].ready-r.start).sort((a,b)=>a-b)
    const count=status=>part.filter(p=>p.status===status).length
    stats[key]={hit:hits.length,absent:count("absent"),wrong:count("wrong"),expired:count("expired"),
      hitP50:latency[Math.ceil(.5*latency.length)-1]??null,hitP95:latency[Math.ceil(.95*latency.length)-1]??null}
    assert.equal(hits.length+stats[key].absent+stats[key].expired+stats[key].wrong,rows.length)
  }
  return stats
}

const records=[],negative={n:0,falseFixed:0,falseDuplex:0}
const trace=createHash("sha256")
for(const scene of scenes)for(const span of spans)for(let start=256;start<=808;start+=8){
  for(const symbol of [0,1,2,3,null]){
    const tape=makeTape(scene,start,span,symbol)
    const fixed=evaluate(run(tape,false),start,start+span,symbol)
    const duplex=evaluate(run(tape,true),start,start+span,symbol)
    const record={scene,start,span,symbol,fixed,duplex}
    trace.update(JSON.stringify(record)+"\n")
    if(symbol!==null)records.push(record)
    else {
      negative.n++;negative.falseFixed+=Number(fixed.status!=="absent");negative.falseDuplex+=Number(duplex.status!=="absent")
    }
  }
}
const groupBy=(keys,field)=>Object.fromEntries(keys.map(key=>[key,summary(records.filter(r=>r[field]===key))]))
const examples=["duplex","fixed"].map(key=>records.find(r=>r.scene==="aligned" && r.span===32 &&
  r[key].status==="hit" && r[key==="fixed"?"duplex":"fixed"].status==="absent"))
const results={frozen,trace:trace.digest("hex"),reads,work,total:summary(records),negative,
  shorterThan80:summary(records.filter(r=>r.span<80)),atLeast80:summary(records.filter(r=>r.span>=80)),
  bySpan:groupBy(spans,"span"),byCue:groupBy(scenes,"scene"),examples}
const detail=Object.fromEntries(scenes.map(scene=>[scene,summary(records.filter(r=>r.scene===scene && r.span<80))]))
assert.deepEqual(await hashes(),frozen)
assert.equal(results.total.n,7840);assert.equal(negative.n,1960)
assert.equal(results.bySpan[32].fixed.hit,results.bySpan[32].n*32/80)
assert.equal(results.atLeast80.fixed.absent,0)
const out=local("sweep.json")
if(process.argv[2]==="extend"){
  // Keep the original aggregate and require the same full per-event trace before
  // adding the cue breakdown. Only the source hash changes.
  const first=JSON.parse(await readFile(out,"utf8"))
  assert.deepEqual({...results,frozen:first.frozen},first)
  await writeFile(local("details.json"),JSON.stringify({frozen,trace:results.trace,detail},null,2)+"\n",{flag:"wx"})
}else if(process.argv[2]==="record")await writeFile(out,JSON.stringify(results,null,2)+"\n",{flag:"wx"})
else {
  const first=JSON.parse(await readFile(out,"utf8"))
  assert.deepEqual({...results,frozen:first.frozen},first)
  assert.deepEqual({frozen,trace:results.trace,detail},JSON.parse(await readFile(local("details.json"),"utf8")))
}
console.log(JSON.stringify(Object.fromEntries(Object.entries(detail).map(([k,v])=>[k,[v.n,v.fixed.hit,v.duplex.hit,v.onlyDuplex,v.onlyFixed]]))))
