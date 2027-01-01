import test from "node:test"
import assert from "node:assert/strict"
import {ModelClock,routes,supportsMode,modelGuide} from "../authoring/runtime/clock.js"
import {validDecision} from "../authoring/runtime/modes.js"
import {installPulse} from "../index.js"

function setup(t){
  let seq=0,at=0
  const x={sent:[],inputs:[],starts:[],stops:0,reset:0}
  const start=async(route,{device})=>{
    const done=Promise.withResolvers();x.starts.push([route,device])
    return {usage:{rss:480,gpu:0},startupMs:1,finished:done.promise,
      async infer(data){x.inputs.push(data);return x.reply},reset(){x.reset++},
      close(){x.stops++;done.resolve(true);return done.promise}}
  }
  x.options={clock:()=>at,start}
  x.clock=new ModelClock(v=>x.sent.push(v),x.options)
  x.send=(extra={})=>{at+=80;return x.clock.receive({kind:"observe",seq:++seq,id:1,acquired:at-3,sent:at-1,
    grid:Array(16).fill(.25),workMs:2,privateText:"do-not-forward",...extra},Buffer.alloc(4608).toString("base64"))}
  x.open=async name=>{x.clock.select(name);x.clock.bind(1);await x.clock.settled()}
  x.reply={choice:"sync",basis:"wide",reason:"ok",interval:64,ms:1,depth:2}
  t.after(()=>x.clock.close());return x
}

test("automatic selection is separate from all 13 manual routes",async()=>{
  assert.equal(routes.length,13);assert.ok(routes.every(supportsMode))
  assert.ok(supportsMode("auto")&&supportsMode("auto-rgb"))
  assert.ok(!supportsMode("constructor")&&!supportsMode("__proto__"))
  assert.match(await modelGuide(),/model auto-rgb/)
})

test("default automatic mode never sends pixels, labels or application state",async t=>{
  const x=setup(t);await x.open("auto");const a=await x.send()
  assert.equal(a.route,"sync");assert.deepEqual(Object.keys(x.inputs[0]).sort(),["at","grid","work"])
  assert.ok(x.sent.every(v=>!v.rgb));assert.match(x.clock.describe(),/Sync 1/)
  x.reply={...x.reply,choice:"filter",basis:"strip"}
  const b=await x.send();assert.equal(b.reason,"protocol");assert.equal(b.route,"fixed")
  assert.equal(x.clock.snapshot().counts.filter,0)
})

test("thumbnail authorization is explicit and cannot survive a switch to grid-only mode",async t=>{
  const x=setup(t);await x.open("auto-rgb");x.reply={...x.reply,choice:"filter",basis:"strip"}
  assert.equal((await x.send()).route,"filter");assert.deepEqual(Object.keys(x.inputs[0]).sort(),["at","rgb","work"])
  await x.open("auto");assert.equal(x.stops,1);assert.equal(x.clock.snapshot().counts.filter,0)
  assert.equal(x.sent.at(-1).rgb,false);x.reply={...x.reply,choice:"value",basis:"local"}
  assert.equal((await x.send()).route,"value");assert.ok(!("rgb" in x.inputs.at(-1)))
})

test("weak proposals and cooldown cannot masquerade as adopted schedules",async t=>{
  const x=setup(t);await x.open("auto-rgb")
  x.reply={choice:"fixed",basis:"load",depth:0,reason:"weak",interval:80,ms:1}
  const a=await x.send();assert.equal(a.route,"fixed");assert.match(x.clock.describe(),/负载偏高/)
  assert.doesNotMatch(x.clock.describe(),/线索不足/)
  assert.equal((await x.send({acquired:0})).reason,"timing");assert.doesNotMatch(x.clock.describe(),/负载偏高/)
  x.reply={...x.reply,choice:"value",basis:"local",depth:1,interval:32}
  assert.equal((await x.send()).interval,80);assert.equal(x.clock.snapshot().used,0)
  x.clock.cut(2);assert.equal(x.clock.snapshot().basis,"");assert.equal(x.clock.snapshot().fixed,0)
})

test("only the allow-listed reason and route combinations survive the process boundary",()=>{
  const valid={choice:"fixed",basis:"cooldown",interval:80,depth:0,reason:"weak"}
  assert.ok(validDecision("auto",valid))
  for(const change of [{interval:32},{depth:1},{basis:"private"},{reason:"ok"},{choice:"gru"}])
    assert.equal(validDecision("auto",{...valid,...change}),false)
  assert.equal(validDecision("auto-rgb",{choice:"filter",basis:"wide",depth:1}),false)
})

test("auto command is not the legacy rule mode; stop, off and cross-session switches are bounded",async t=>{
  const x=setup(t),owner={id:"first"},commands=[],effects=[],lifetime=Promise.withResolvers();let frame
  installPulse({on(){},inject(){},effect(f){effects.push(f())},tools:{register(){return ()=>{}}},
    commands:{register(c){commands.push(c);return ()=>{}}}},async(flag,receive,signal)=>{
      assert.equal(flag,"--dsh-model");frame=receive;signal.addEventListener("abort",()=>lifetime.resolve(0))
      return {send(){},finished:lifetime.promise,close(){lifetime.resolve(0)}}
    },x.options)
  t.after(async()=>{lifetime.resolve(0);while(effects.length)await effects.pop()?.()})
  const invoke=(rawInput,agent=owner)=>commands.find(c=>c.name==="pulse").handler({rawInput,agent,signal:AbortSignal.timeout(3000)})
  assert.equal((await invoke("model auto-rgb-extra")).kind,"error")
  assert.match((await invoke("model auto")).text,/4×4/);assert.equal(x.starts.length,0)
  frame({kind:"cut",id:1});frame({kind:"state",mode:"window",stage:"preview",binding:{pid:1,birth:2}})
  await new Promise(r=>setImmediate(r));assert.deepEqual(x.starts,[["auto","cpu"]])
  assert.equal((await invoke("auto")).kind,"error")
  assert.equal((await invoke("model auto-rgb",{id:"other"})).kind,"error")
  assert.match((await invoke("model auto-rgb cuda")).text,/48×32/)
  await new Promise(r=>setImmediate(r));assert.equal(x.starts.at(-1)[1],"cuda")
  await invoke("model off");assert.equal(x.stops,2)
  const stopped=await invoke("stop");assert.match(stopped.text,/已停用/);assert.match(stopped.text,/麦克风关/);assert.doesNotMatch(stopped.text,/恢复所选/)
  await invoke("close")
})

test("automatic routes cap long proposals without overriding a deliberate manual interval",async t=>{
  for(const name of ["auto","auto-rgb","pair","sync"]){
    const x=setup(t);await x.open(name)
    x.reply={interval:128,ms:2,depth:4,reason:"ok",...(name==="sync"?{}:name==="pair"?
      {choice:"pair",basis:"agreement"}:{choice:"sync",basis:"wide"})}
    const result=await x.send();assert.equal(result.interval,name==="sync"?128:80)
    assert.equal(result.chosen,true)
  }
})
