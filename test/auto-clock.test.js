import test from "node:test"
import assert from "node:assert/strict"
import {optionalClock,previewAdvisor} from "../authoring/sense/advisors.js"
import {replay} from "../authoring/sense/timeline.js"

const bg=()=>Array(16).fill(.14)
function frame(ms,axis=0,reverse=false,muted=false){
  const p=(ms%191)/191,grid=bg()
  for(let i=0;i<4;i++){
    const j=reverse?3-i:i
    grid[axis===0?j:axis===1?12+j:4*j]+=.42*Math.max(0,Math.min(1,4*p-i))
  }
  grid[9]+=muted ? .02 : p<.33 ? .41 : .06;return grid
}

test("dynamic line selection requires independent local evidence, reacquires after loss",()=>{
  for(const direction of [0,1,2])for(const reverse of [false,true]){
    const advisor=optionalClock("auto",10),modes=[]
    for(let i=0;i<16;i++){const t=i*80;modes.push(advisor.observe(frame(t,direction,reverse),6,t,t+6))}
    assert.ok(modes.slice(0,4).every(x=>x.route==="fixed"))
    assert.ok(modes.filter(x=>x.route==="periodic").length>=5)
    assert.equal(advisor.observe(bg(),6,1280,1286).route,"fixed")
    const next=[];for(let t=1360;t<2740;t+=80)next.push(advisor.observe(frame(t,direction,reverse),6,t,t+6))
    assert.ok(next.some(r=>r.route==="periodic"))
    assert.equal(advisor.observe(frame(2900,direction),6,2900,3020).reason,"timing")
  }
})

test("decorative lines without target pulses, and a second equally plausible bar, cannot lock",()=>{
  for(const muted of [true,false]){
    const c=optionalClock("auto",10)
    for(let t=0;t<3000;t+=80){
      const g=frame(t,0,true,muted)
      if(!muted)for(let j=0;j<4;j++)g[12+j]=g[j]
      assert.equal(c.observe(g,4,t,t+4).route,"fixed")
    }
  }
})

test("a spoken or textual cue alone cannot change the visual clock in this edition",async()=>{
  const vision=bg();vision[9]+=.1
  const run=frames=>replay({policy:"auto",input:{cell:10,frames}},AbortSignal.timeout(1500))
  const start={atMs:0,vision:bg()},end={atMs:80,vision}
  const base=await run([start,end])
  for(const extra of [{atMs:48,text:"change"},{atMs:48,pcm16:Buffer.alloc(512).toString("base64"),origin:"app"}]){
    const v=await run([start,extra,end]);assert.deepEqual(v.sampling,base.sampling)
  }
})

test("a cut invalidates a prior generation without sending stale timing",()=>{
  const messages=[],panel=previewAdvisor("auto",m=>messages.push(m),()=>85,10)
  const read=(id,seq)=>panel.receive({kind:"observe",id,seq,acquired:80,sent:83,workMs:3,grid:bg()})
  read(1,1);panel.receive({kind:"cut",id:2});read(1,2);read(2,1)
  assert.deepEqual(messages.map(m=>m.id),[1,2])
  for(const m of messages)assert.deepEqual(Object.keys(m).sort(),["id","interval","kind","seq"])
})

test("a locked periodic cue never adds blind time and high work forces a fresh lock",()=>{
  const clock=optionalClock("auto",10),results=[]
  for(let i=0;i<16;i++)results.push(clock.observe(frame(i*80),6,i*80,i*80+7))
  const locked=results.filter(v=>v.route==="periodic")
  assert.ok(locked.length>=5);assert.ok(locked.every(r=>r.interval>=32&&r.interval<=80))
  const overloaded=clock.observe(frame(1280),55,1280,1335)
  assert.ok(overloaded.fallback);assert.equal(overloaded.interval,110)
  assert.ok(clock.observe(frame(1360),4,1360,1364).fallback)
})
