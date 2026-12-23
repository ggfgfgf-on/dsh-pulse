import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {file,makePlan,fingerprints,hash,load} from "./inputs.mjs"
import {Policy,arms,select} from "./policy.mjs"

const dest=process.argv[2]
assert.match(dest,/^[a-z]+[0-9]+$/)
const source=await readFile(file(dest+".json.gz"))
const {meta,logs}=JSON.parse(gunzipSync(source))
const plan=await makePlan(meta.mode)
assert.deepEqual(await fingerprints(),meta.locked)
assert.equal(plan.length,logs.length)
const signature={data:hash(source),audit:hash(await readFile(file("audit.mjs"))),mode:meta.mode}
const metrics={frames:0,reads:0,cues:0,decisionMiss:0,isolatedMismatch:0,adjusted:{},changed:{}}
const simulated=[]

// Exact replay, with a separate timing-neutral path to reveal contention from
// serially evaluating eight policies on a single Node thread.
for(const [j,row] of logs.entries()){
  const p=plan[j]
  assert.equal(row.id,j+1);assert.equal(row.truth.id,row.id)
  for(const key of ["view","hint","seed","condition","first"])assert.equal(row[key],p[key])
  const text=row.cues.filter(m=>m.kind==="text"),sound=row.cues.filter(m=>m.kind==="sound")
  assert.deepEqual(text.map(m=>m.payload),row.condition===3?[]:p.pulses.map(v=>v.line))
  assert.deepEqual(sound.map(m=>m.payload),row.condition===3?[]:p.pulses.flatMap(v=>v.voice))
  let before=0,prior=-1
  for(const cue of row.cues){
    assert.ok(cue.ready>=prior && cue.before>=before && cue.before<=61 && cue.ready>=cue.at-1)
    if(cue.before)assert.ok(cue.ready>=row.frames[cue.before-1].ready)
    if(cue.before<61)assert.ok(cue.ready<=row.frames[cue.before].ready)
    before=cue.before;prior=cue.ready;metrics.cues++
  }
  assert.equal(row.frames.length,61)
  for(const [i,f] of row.frames.entries()){
    assert.equal(f.index,i);assert.ok(f.issued>=16*i-.1 && f.issued<=f.sent && f.sent<=f.ready+1)
    if(i)assert.ok(row.frames[i-1].sent<=f.issued)
    const v=select(f),grid=Array(16).fill(0)
    for(let k=0;k<2304;k++){
      const idx=Math.floor(k/576)*4+Math.floor((k%64)/16)
      grid[idx]+=(v.pixels[3*k]*.299+v.pixels[3*k+1]*.587+v.pixels[3*k+2]*.114)/(144*255)
    }
    for(const [k,light] of f.light.entries())assert.ok(Math.abs(light-grid[k])<1e-7)
    assert.equal(f.px.length,8)
    assert.deepEqual(f.decoded,f.px.map(n=>[82,119,159,201].findIndex(t=>Math.abs(n-t)<=9)+1))
    metrics.frames++
  }
  const ideal={}
  for(const arm of arms){
    const policy=new Policy(arm),single=new Policy(arm)
    const actual=row.paths[arm]
    assert.equal(actual.length,13);assert.equal(actual.at(-1).due,60)
    let idx=0,prev=-Infinity
    ideal[arm]=[]
    for(const frame of row.frames){
      while(idx<row.cues.length && row.cues[idx].before<=frame.index){
        policy.cue(row.cues[idx]);single.cue(row.cues[idx]);idx++
      }
      if(single.due===frame.index){ideal[arm].push(frame.index);single.decide(select(frame),frame.ready)}
      if(policy.due!==frame.index)continue
      const record=actual[policy.index],lost=prev>frame.issued
      assert.equal(lost,record.lost);assert.ok(record.begin>=frame.ready && record.finish>=record.begin)
      const step=policy.decide(lost?null:select(frame),frame.ready)
      for(const k of Object.keys(step))assert.equal(record[k],step[k],`${row.id} ${arm} ${frame.index} ${k}`)
      prev=record.finish;metrics.reads++;metrics.decisionMiss+=Number(lost)
      metrics.adjusted[arm]=(metrics.adjusted[arm]??0)+Number(record.adjusted)
    }
    assert.equal(policy.index,13);assert.equal(single.index,13)
    if(actual.some((f,i)=>f.lost||f.due!==ideal[arm][i]))metrics.isolatedMismatch++
  }
  for(const [a,b] of [["V","VT"],["V","VA"],["V","VAT"],["liquid","T"],["liquid","AT"],["T","AT"]]){
    const changed=ideal[a].some((k,i)=>k!==ideal[b][i])
    const key=`${a}/${b}`
    metrics.changed[key]=(metrics.changed[key]??0)+Number(changed)
    if(p.condition===3)assert.ok(!changed,"missing cues must leave base schedule intact")
  }
  simulated.push(ideal)
}
const result={signature,metrics,simulated}
if(process.argv[3]==="record")await writeFile(file(dest+"-audit.json"),JSON.stringify(result,null,0)+"\n",{flag:"wx"})
else assert.deepEqual(await load(dest+"-audit.json"),result)
console.log(JSON.stringify(metrics))
