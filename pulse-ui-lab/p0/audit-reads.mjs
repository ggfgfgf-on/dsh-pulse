import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import {Cadence} from "../../dsh-pulse/servo.js"
import {DuplexClock} from "../../dsh-pulse/authoring/sense/duplex.js"

const local=n=>new URL(n,import.meta.url)
const load=async n=>JSON.parse(await readFile(local(n)))
const digest=b=>createHash("sha256").update(b).digest("hex")
const weights=(await load("../../dsh-pulse/servo-model.json")).liquid
const labels=["fixed80","liquid","duplex"]
const spans=[16,32,48,64,80,96,128]
const archive=await load("original-harness.json")

function checkPlan(data){
  assert.equal(data.logs.length,104)
  const wide=data.mode!=="run"
  let state=wide?51090491:719431
  assert.equal(state,data.seed)
  const draw=max=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return (state>>>4)%max}
  const plan=Array.from({length:104},(_,i)=>({seed:wide?-1-draw(100000000):draw(100000000),view:i%2,hint:(i>>1)%4,first:draw(3)}))
  for(let i=103;i>0;i--){const j=draw(i+1);[plan[i],plan[j]]=[plan[j],plan[i]]}
  assert.deepEqual(data.logs.map(({seed,view,hint,first})=>({seed,view,hint,first})),plan)
}

function verifyArm(row,id){
  const frames=row.arms[id]
  const controller=id===2?new DuplexClock():new Cadence(labels[id],id===1?weights:undefined)
  let budget=960
  for(const [j,frame] of frames.entries()){
    assert.equal(frame.due,960-budget)
    const workMs=frame.sent-frame.issued
    const gap=id===2?controller.observe(frame.light,workMs,frame.sent).interval:
      controller.observe({ms:frame.sent,workMs,pending:false,delta:frame.delta})
    assert.equal(gap,frame.interval)
    if(j===12)break
    const allowance=11-j
    budget-=Math.max(budget-160*allowance,Math.min(gap,budget-32*allowance))
  }
  assert.equal(budget,0)
}

async function audit(name){
  const bytes=await readFile(local(name+".json.gz")),data=JSON.parse(gunzipSync(bytes))
  const score=await load(name+"-score.json"),old=data.mode==="run"
  assert.equal(digest(bytes),score.capture)
  const prior=old?archive:!data.locked["timer.md"]?await load("wide-harness.json"):null
  assert.equal(digest(prior?prior["score.py"].join("\n")+"\n":await readFile(local("score.py"))),score.scorer)
  checkPlan(data)
  const counts=Array.from({length:3},()=>({hit:0,missed:0,expired:0,wrong:0}))
  const phases={},knockouts=[0,0,0],delays=[[],[],[]]
  for(const row of data.logs){
    for(const a of [0,1,2])verifyArm(row,a)
    for(const m of row.truth.marks){
      if(m.code!==5){
        const key=`${row.view}:${m.span}`;phases[key]=(phases[key]??0)+1
      }
      for(let i=0;i<3;i++){
        let fate="missed"
        for(const f of row.arms[i]){
          if(f.issued<m.appeared||f.issued>=m.removed)continue
          const level=f.px[m.slot]
          const value=[82,119,159,201].findIndex(n=>Math.abs(n-level)<10)+1
          if(value===0)continue
          fate=value!==m.code?"wrong":f.ready>=m.removed?"expired":"hit"
          if(fate==="hit")delays[i].push(f.ready-m.appeared)
          break
        }
        if(m.code===5)knockouts[i]+=Number(fate!=="missed")
        else counts[i][fate]++
      }
    }
  }
  assert.equal(Object.keys(phases).length,14);assert.ok(Object.values(phases).every(n=>n===104))
  for(const [id,arm] of labels.entries()){
    const reported=score.stats.total[arm]
    for(const [key,n] of Object.entries(counts[id]))assert.equal(reported[key],n)
    assert.equal(score.falsePositive[arm],knockouts[id])
    const times=delays[id].sort((x,y)=>x-y)
    assert.ok(Math.abs(times[Math.ceil(.95*times.length)-1]-reported.latencyMs.p95)<.00051)
    assert.equal(score.workload[arm].reads,104*13)
    for(const s of spans)assert.equal(score.stats.bySpan[s].n,208)
  }
  console.log(name,JSON.stringify({reads:104*13*3,counts,decoys:knockouts}))
}
for(const name of ["paired01","paired02","paired03"])await audit(name)
