import test from "node:test"
import assert from "node:assert/strict"
import {installPulse} from "../index.js"
import {Senses} from "../authoring/sense/hub.js"
import {Observations} from "../authoring/streams.js"

test("unavailable research modes never start a panel or accept a pending action", async t=>{
  const disposers=[],commands=[]
  installPulse({on(){},inject(){},commands:{register(c){commands.push(c);return ()=>{}}},
    tools:{register(){return ()=>{}}},effect(fn){disposers.push(fn())}},
    async()=>{throw Error("unexpected open")})
  t.after(async()=>{while(disposers.length)await disposers.pop()()})
  const command=commands.find(c=>c.name==="pulse")
  for(const rawInput of ["duplex","periodic precise","event"]){
    const result=await command.handler({agent:{id:"local"},rawInput})
    assert.equal(result.kind,"error");assert.match(result.text,/uniform precise/)
  }
})

test("the plugin lists runnable clocks and rejects unsupported model requests",async t=>{
  const feed=new Observations(),svc=new Senses(feed),agent={id:"local"}
  t.after(async()=>{await svc.close();feed.close()})
  const call=args=>svc.invoke(args,agent,"test",AbortSignal.timeout(4000))
  const state=await call({action:"list"})
  assert.equal(state.localLabels,false);assert.deepEqual(state.clocks,[])
  assert.deepEqual(state.liveAdvisors.map(v=>v.policy).sort(),["auto","discover","predict"])
  const input={frames:[{atMs:0,vision:Array(16).fill(.2)}]}
  for(const policy of ["duplex","dual2","ct01","loop02","periodic","event"])await assert.rejects(call({action:"replay",policy,input}),/Invalid/)
  await assert.rejects(call({action:"replay",input,tags:true}),/not included/)
  for(const policy of ["fixed","auto","discover","predict"]){
    const r=await call({action:"replay",policy,input});assert.equal(r.source,"replay");assert.ok(r.sampling.interval>0)
  }
})
