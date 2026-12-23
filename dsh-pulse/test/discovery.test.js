import assert from "node:assert/strict"
import test from "node:test"
import {DiscoveryClock} from "../authoring/sense/discovery.js"
import {previewAdvisor} from "../authoring/sense/advisors.js"
import {replay} from "../authoring/sense/timeline.js"

function scan(t,cell=15,rival=false,flip=false){
  const p=t%193/193,grid=Array(16).fill(.12)
  for(let n=0;n<4;n++)grid[flip?3-n:n]+=.43*Math.max(0,Math.min(1,4*p-n))
  if(cell!=null)grid[cell]=p<.30 ? .64 : .22
  if(rival)grid[9]=grid[cell]
  return grid
}

test("discovery follows an unknown edge without treating the bar as feedback",()=>{
  for(const flip of [false,true]){
    const c=new DiscoveryClock(),seen=[]
    for(let t=0;t<2000;t+=80)seen.push(c.observe(scan(t,15,false,flip),5,t,t+5))
    assert.ok(seen.slice(0,4).every(s=>s.cell===null))
    assert.ok(seen.some(s=>s.cell===16&&s.route==="periodic"))
    assert.ok(seen.every(s=>s.cell===null||s.cell===16))
    const d=c.observe(scan(2000),6,2000,2100);assert.equal(d.reason,"timing");assert.equal(d.cell,null)
    assert.equal(c.observe(scan(2080),6,2080).route,"fixed")
  }
})

test("two matching cells, idle bars and global flashes never choose a target",()=>{
  for(const input of [t=>scan(t,null),t=>scan(t,8,true),t=>Array(16).fill(t%160 ? .12 : .88)]){
    const c=new DiscoveryClock()
    for(let t=0;t<2000;t+=80)assert.equal(c.observe(input(t),4,t).cell,null)
  }
})

test("cut and sequence errors discard discovery; the native packet never names a cell",()=>{
  let t=0;const sent=[],clock=previewAdvisor("discover",m=>sent.push(m),()=>t+4)
  function emit(id,seq){return clock.receive({kind:"observe",id,seq,workMs:4,grid:scan(t),acquired:t,sent:t+3})}
  for(let j=1;j<25;j++){emit(1,j);t+=80}
  assert.ok(sent.some(p=>p.interval!==80));assert.equal(emit(1,26).reason,"gap")
  clock.receive({kind:"cut",id:2});assert.equal(emit(1,27),undefined)
  assert.equal(emit(2,28).cell,null)
  for(const p of sent){assert.deepEqual(Object.keys(p).sort(),["id","interval","kind","seq"]);assert.ok(p.interval>=32&&p.interval<=160)}
})

test("changing feedback location drops the old choice and relearns it without coordinates",()=>{
  const clock=new DiscoveryClock();let moved=[]
  for(let t=0;t<3800;t+=80){const state=clock.observe(scan(t,t<1600?8:15),3,t);if(t>=1600)moved.push(state)}
  assert.ok(moved.some(s=>s.route==="fixed"));assert.ok(moved.some(s=>s.cell===16))
  assert.ok(moved.slice(-10).every(s=>s.cell!==9))
})

test("status distinguishes automatic confirmation from an action request",()=>{
  let t=0;const clock=previewAdvisor("discover",()=>{},()=>t+4)
  for(let n=1;n<=18;n++){
    const step=clock.receive({kind:"observe",id:1,seq:n,acquired:t,sent:t+2,workMs:4,grid:scan(t)})
    if(step.cell)assert.match(clock.describe(),/候选第 16 格，已满足 [23] 次反馈条件/)
    t+=80
  }
  assert.match(clock.describe(),/正在试跟随/)
  clock.receive({kind:"cut",id:2});assert.doesNotMatch(clock.describe(),/第 16 格/)
})

test("discovery replay needs vision and rejects manual focus, enhancement requires explicit speech evidence",async()=>{
  const signal=AbortSignal.timeout(1000),frames=Array.from({length:18},(_,j)=>({atMs:j*80,vision:scan(j*80)}))
  await assert.rejects(replay({policy:"discover",input:{frames:[{atMs:0,text:"example"}]}},signal),/vision/)
  await assert.rejects(replay({policy:"discover",input:{frames,cell:8}},signal),/cell/)
  await assert.rejects(replay({policy:"fixed",input:{frames,enhance:true}},signal),/voiceHint/)
  const out=await replay({policy:"discover",input:{frames}},signal);assert.equal(out.sampling.policy,"discover")
  assert.equal(out.sampling.cell,16)
})
