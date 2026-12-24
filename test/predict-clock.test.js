import test from "node:test"
import assert from "node:assert/strict"
import {optionalClock,previewAdvisor} from "../authoring/sense/advisors.js"
import {replay,Timeline} from "../authoring/sense/timeline.js"
import {installPulse} from "../index.js"

const grid=(at,period=320)=>Array.from({length:16},(_,i)=>i===6&&at%period<90?.8:.1)
const fast=t=>grid(t,240)
function train(clock){
  for(let t=0;t<1220;t+=80)clock.observe(grid(t),2,t)
  return clock.observe(grid(1280),2,1280)
}

test("predict earns budget before a short interval and discards missing or late evidence",()=>{
  const c=optionalClock("predict")
  const x=train(c);assert.equal(x.route,"forecast");assert.equal(x.periodMs,320);assert.ok(x.interval>80)
  const y=c.observe(grid(1405),2,1405),z=c.observe(grid(1405+y.interval),2,1405+y.interval)
  assert.ok(z.interval<80 && x.interval+y.interval+z.interval>=240)
  assert.equal(c.observe(grid(1600),2,1600,1681).route,"fixed")
  assert.equal(c.observe(grid(1680),2,1680).route,"fixed")
  c.reset();train(c);assert.equal(c.observe(grid(1600),2,1600).reason,"timing")
})

test("display delay does not move a short flash earlier each cycle",()=>{
  for(const period of [320,400,640]){
    const c=optionalClock("predict");let at=0,seen=0
    while(at<period*100){
      const row=Array(16).fill(.13);if(at%period<32){row[10]=.78;seen++}
      at+=c.observe(row,9,at,at+9).interval
    }
    assert.equal(seen,100)
  }
})

test("global flashes, jitter, a second candidate and stale timelines cannot trigger prediction",()=>{
  const c=optionalClock("predict")
  for(let t=0;t<2600;t+=80)assert.equal(c.observe(Array(16).fill(t%160?.98:.12),2,t).route,"fixed")
  c.reset();train(c)
  const other=grid(1360);other[12]=.9
  assert.equal(c.observe(other,3,1360).reason,"ambiguous")
  c.reset()
  for(const t of [0,80,160,240,320,400,480,560,640,720,800,880,960,1040,1120,1200]){
    const f=Array(16).fill(.1);if([80,320,720,960].includes(t))f[4]=.75
    assert.equal(c.observe(f,1,t).route,"fixed")
  }
  const time=new Timeline({origin:"app",channels:["vision"],epoch:5,started:0,policy:"predict"})
  for(let t=0;t<=1280;t+=80)time.put("vision",grid(t),t,t)
  assert.equal(time.report(1280).sampling.route,"forecast")
  assert.equal(time.put("vision",grid(1320),1320,1600),false)
  assert.equal(time.report(1340).sampling.route,"fixed");time.close()
})

test("real-time advice contains no target and never outspends the observed timing budget",()=>{
  for(const period of [240,320,400]){
    let at=0,n=0,forecast=0;const sent=[]
    const link=previewAdvisor("predict",p=>sent.push(p),()=>at+3)
    while(at<30000){
      const msg=link.receive({kind:"observe",id:8,seq:++n,acquired:at,sent:at+1,grid:grid(at,period),workMs:3})
      const p=sent.at(-1);assert.deepEqual(Object.keys(p).sort(),["id","interval","kind","seq"])
      assert.ok(p.interval>=32&&p.interval<=160);at+=p.interval
      assert.ok(at>=n*80,`overspent period ${period} at ${n}`)
      if(msg.route==="forecast")forecast++
    }
    assert.ok(forecast>0);link.receive({kind:"cut",id:9})
    assert.equal(link.receive({kind:"observe",id:8,seq:++n}),undefined)
  }
})

test("explicit replay requires vision and panel startup selects only the requested predictor",async t=>{
  const frames=Array.from({length:20},(_,i)=>({atMs:i*80,vision:fast(i*80)}))
  const result=await replay({policy:"predict",input:{frames}},AbortSignal.timeout(500))
  assert.equal(result.sampling.route,"forecast")
  await assert.rejects(replay({policy:"predict",input:{frames:[{atMs:0,text:"wait"}]}},AbortSignal.timeout(500)),/vision/)
  const disposers=[],commands=[],until=Promise.withResolvers(),agent={id:"fixture"}
  const ctx={on(){},inject(){},commands:{register(c){commands.push(c);return ()=>{}}},
    tools:{register(){return ()=>{}}},effect(fn){disposers.push(fn())}}
  let started
  installPulse(ctx,async mode=>{started=mode;return {finished:until.promise,send(){},close(){until.resolve()}}})
  t.after(async()=>{until.resolve();while(disposers.length)await disposers.pop()?.()})
  const reply=await commands.find(c=>c.name==="pulse").handler({agent,rawInput:"predict precise",signal:AbortSignal.timeout(500)})
  assert.equal(reply.kind,"success",reply.text);assert.match(reply.text,/局部变化预测/);assert.equal(started,"--dsh-precise")
})
