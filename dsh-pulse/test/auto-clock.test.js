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

test("new evidence can retime one replay slot, but only a matching local observation counts",async()=>{
  const vision=bg();vision[9]+=.1
  const check=(cell,receivedMs)=>replay({policy:"auto",input:{cell,frames:[{atMs:0,vision:bg()},
    {atMs:48,receivedMs,text:"change"},{atMs:80,vision}]}},AbortSignal.timeout(1000))
  assert.equal((await check(10,52)).sampling.route,"event")
  assert.equal((await check(11,52)).sampling.route,"fixed")
  assert.equal((await check(10,90)).sampling.route,"fixed")
  const c=optionalClock("auto",10);c.observe(bg(),2,0);c.fragment("new",55)
  assert.equal(c.observe(vision,2,80).route,"event")
  assert.equal(c.observe(vision,2,132).interval,108)
  assert.equal(c.observe(vision,2,240).route,"fixed")
})

test("real preview holds cue timing back, isolates mic/mix, and discards prior grants",()=>{
  for(const source of ["app","mic","mix","revoked","cut"]){
    let t=5;const messages=[],panel=previewAdvisor("auto",m=>messages.push(m),()=>t,10)
    const read=(seq,id,grid)=>panel.receive({kind:"observe",id,seq,acquired:t-5,sent:t-2,workMs:3,grid})
    read(1,1,bg());const grid=bg();grid[9]+=.11
    panel.hear(Array(8).fill(.9),45,["cut","revoked"].includes(source)?"app":source)
    if(source==="revoked")panel.clearHints()
    if(source==="cut")panel.receive({kind:"cut",id:2})
    t=85;read(2,1,grid);assert.equal(messages.length,source==="cut"?1:2)
    assert.equal(messages.at(-1).interval,80)
    assert.ok(panel.describe().includes("相关提示 "+Number(source==="app")))
    assert.deepEqual(Object.keys(messages[0]).sort(),["id","interval","kind","seq"])
  }
})
