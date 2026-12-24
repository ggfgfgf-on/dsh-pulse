import {compile} from "../../bridge.js"
import {installPulse} from "../../index.js"
import {catalog,packPath} from "../../authoring/runtime/pack.mjs"
import {routes} from "../../authoring/runtime/clock.js"
import {launchInference} from "../../authoring/runtime/process.js"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {once} from "node:events"
import assert from "node:assert/strict"
import {performance} from "node:perf_hooks"
import {writeFile} from "node:fs/promises"

const [packArg="bundled",group="smoke",device="cpu",mode="print"]=process.argv.slice(2)
const pack=packArg==="bundled"?packPath:packArg
const selected=group==="all"?routes:group==="smoke"?["gru","hybrid"]:[group]
assert.ok(selected.every(x=>routes.includes(x))&&["cpu","cuda"].includes(device))
const lifetime=device==="cpu"?5000:7200
const {exe,clear}=await compile("--advisor-check")

async function trial(route){
  const agent={id:"own-fixture"},commands=[],effects=[]
  const ctx={on(){},inject(){},commands:{register(c){commands.push(c);return ()=>{}}},
    tools:{register(){return ()=>{}}},effect(fn){effects.push(fn())}}
  let proc,exit,reader,model,completion,timer,lineError,last
  let frames=0,pixels=0,readyAt=0,foreign=0,ack=0,advice=0,used=0,fixed=0,weak=0
  let peakRss=0,peakGpu=0;const costs=[],intervals=[],states=[]
  const decisions=[],requests=new Map()
  const opened=performance.now()
  async function start(id,opts){
    assert.equal(id,route)
    model=await launchInference(id,opts);readyAt=performance.now()
    return {...model,infer:async data=>{
      const began=performance.now();const answer=await model.infer(data)
      costs.push(+((performance.now()-began).toFixed(3)))
      peakRss=Math.max(peakRss,answer.rss);peakGpu=Math.max(peakGpu,answer.gpu)
      if(answer.reason==="ok")used++;else weak++
      return answer
    }}
  }
  async function open(flag,receive,signal){
    assert.equal(flag,"--dsh-model")
    proc=spawn(exe,["5903","1",String(lifetime)],{stdio:["pipe","pipe","ignore"],windowsHide:true})
    exit=once(proc,"close");timer=setTimeout(()=>proc.kill(),lifetime+12000)
    reader=createInterface({input:proc.stdout});proc.stdin.on("error",()=>{})
    const send=m=>{
      if(m.kind==="period"){
        assert.equal(m.id,last?.id);assert.equal(m.seq,last?.seq);assert.ok(m.interval>=32&&m.interval<=160)
        if(readyAt){advice++;requests.set(m.seq,{interval:m.interval,model:m.model===true})}else fixed++
      }else if(m.kind==="model-pacing"||m.kind==="model-intro"){
        if(m.rgb)assert.equal(catalog.routes[route].input,"rgb")
        if(states.length<16)states.push(m.text)
      }else if(m.kind!=="stop")foreign++
      if(proc.stdin.writable)proc.stdin.write(JSON.stringify(m)+"\n")
    }
    signal.addEventListener("abort",()=>{if(proc.exitCode===null)proc.kill()},{once:true})
    reader.on("line",s=>{
      try{
        const msg=JSON.parse(s.trim())
        if(msg.kind==="truth"||msg.kind==="origin")return
        if(msg.kind==="applied-period"){
          if(requests.has(msg.seq)){
            const sent=requests.get(msg.seq);requests.delete(msg.seq)
            assert.equal(msg.model,sent.model);assert.equal(msg.interval,sent.interval)
            ack++;intervals.push(msg.interval);decisions.push({seq:msg.seq,...sent})
          }
          return
        }
        if(msg.kind==="observe"){
          last={id:msg.id,seq:msg.seq};frames++
          if(msg.modelRgb){assert.equal(msg.modelRgb.length,6144);pixels++}
        }
        if(msg.kind==="ask"||msg.mic)throw Error("Unexpected channel")
        Promise.resolve(receive(msg)).catch(e=>{lineError=e;proc.kill()})
        if(msg.kind==="observe")assert.equal(msg.modelRgb,undefined)
      }catch(e){lineError=e;proc.kill()}
    })
    completion=exit.then(([code])=>code)
    return {send,finished:completion,close:()=>proc.kill()}
  }
  installPulse(ctx,open,{start,pack})
  const call=rawInput=>commands.find(c=>c.name==="pulse").handler({agent,rawInput,signal:AbortSignal.timeout(20000)})
  try{
    const result=await call("model "+route+" "+device)
    assert.equal(result.kind,"success",result.text);assert.match(result.text,/预览/)
    const code=await completion;if(lineError)throw lineError
    assert.equal(code,0)
    const adopted=decisions.filter(x=>x.model).length
    assert.ok(used>=2&&ack>=2&&adopted>=2&&model&&foreign===0,JSON.stringify({route,frames,used,ack,foreign,states}))
    assert.equal(pixels>0,catalog.routes[route].input==="rgb")
    assert.equal(model.device,device);assert.equal(await model.finished,true)
    return {route,device,frames,pixels,loadingReplies:fixed,advice,applied:ack,adopted,decisions,intervals,used,weak,
      startupMs:model.startupMs,readyMs:Math.round(readyAt-opened),peakRss,peakGpu,costs,unloaded:true,foreign}
  }finally{
    clearTimeout(timer);if(proc?.exitCode===null)proc.kill();if(exit)await exit
    while(effects.length)await effects.pop()?.();if(model)await model.close()
  }
}

const rows=[]
try{
  for(const route of selected){
    const row=await trial(route);rows.push(row)
    console.log(route,row.device,row.frames,row.applied,row.used,row.weak,row.peakRss,row.peakGpu)
  }
}finally{await clear()}
if(mode==="record"){
  assert.equal(group,"all")
  await writeFile(new URL("../../results/live-models-dev/accepted-"+device+".json",import.meta.url),
    JSON.stringify({fixture:"AdvisorCheck",seed:5903,spanMs:lifetime,device,rows},null,1)+"\n",{flag:"wx"})
}
