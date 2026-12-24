import {compile} from "../../bridge.js"
import {installPulse} from "../../index.js"
import {launchInference} from "../../authoring/runtime/process.js"
import {packPath} from "../../authoring/runtime/pack.mjs"
import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {once} from "node:events"
import {writeFile,mkdir} from "node:fs/promises"
import assert from "node:assert/strict"

const [arg="bundled",mode="smoke"]=process.argv.slice(2)
assert.ok(["smoke","record","all","final"].includes(mode))
const pack=arg==="bundled"?packPath:arg,span=7200,policies=["fixed","auto","auto-rgb"]
const {exe,clear}=await compile("--advisor-check")
const round=n=>Math.round(n*1000)/1000

async function sample(seed,policy,device){
  const agent={id:"auto-fixture"},commands=[],cleanups=[],frames=[],decisions=[],observed=new Map()
  const timing=[],counts={},timers=[];let model,child,reader,exit,origin,truth,last,failed,rss=0,gpu=0,approved=0,thumbs=0
  const ctx={on(){},inject(){},commands:{register(cmd){commands.push(cmd);return ()=>{}}},
    tools:{register(){return ()=>{}}},effect(fn){cleanups.push(fn())}}
  async function start(route,options){
    assert.equal(route,policy);model=await launchInference(route,options)
    return {...model,infer:async data=>{
      const startAt=performance.now(),out=await model.infer(data)
      timing.push(round(performance.now()-startAt));counts[out.basis]=(counts[out.basis]??0)+1
      rss=Math.max(rss,out.rss);gpu=Math.max(gpu,out.gpu)
      return out
    }}
  }
  const open=async(flag,receive,signal)=>{
    assert.equal(flag,policy==="fixed"?"--dsh-precise":"--dsh-model")
    child=spawn(exe,[String(seed),"1",String(span)],{stdio:["pipe","pipe","ignore"],windowsHide:true})
    exit=once(child,"close");reader=createInterface({input:child.stdout})
    const kill=()=>{if(child.exitCode===null&&child.signalCode===null)child.kill()}
    child.stdin.on("error",()=>{});signal.addEventListener("abort",kill,{once:true})
    timers.push(setTimeout(kill,span+12000))
    const send=m=>{
      if(m.kind==="period"){
        assert.ok(m.id===last?.id&&m.seq===last?.seq)
        observed.set(m.seq,[m.interval,m.model===true,m.route??"fixed"])
      }else if(m.kind==="model-pacing"||m.kind==="model-intro"){
        if(m.rgb)assert.equal(policy,"auto-rgb")
      }else if(m.kind==="follow-picker"&&policy==="fixed"){
        assert.equal(m.source,"picker");assert.equal(m.learn,true)
      }else throw Error("unexpected outgoing event")
      if(child.stdin.writable)child.stdin.write(JSON.stringify(m)+"\n")
    }
    reader.on("line",line=>{
      try{
        const msg=JSON.parse(line.trim())
        if(msg.kind==="truth"){truth=msg;return}
        if(msg.kind==="origin"){origin=msg.origin;return}
        if(msg.kind==="applied-period"){
          assert.deepEqual(observed.get(msg.seq),[msg.interval,msg.model,msg.route]);observed.delete(msg.seq)
          decisions.push([msg.seq,msg.interval,msg.route]);if(msg.model)approved++;return
        }
        assert.ok(msg.kind!=="ask"&&!msg.mic)
        if(msg.kind==="observe"){
          assert.ok(Number.isFinite(origin));last={id:msg.id,seq:msg.seq}
          if(msg.modelRgb){assert.equal(msg.modelRgb.length,6144);thumbs++}
          frames.push([msg.seq,round(msg.acquired-origin),round(msg.sent-origin),round((msg.grid[9]+msg.grid[10])/2)])
        }
        Promise.resolve(receive(msg)).catch(err=>{failed=err;kill()})
        assert.ok(!Object.hasOwn(msg,"modelRgb"))
      }catch(error){failed=error;kill()}
    })
    return {send,finished:exit.then(([code])=>code),close:kill}
  }
  installPulse(ctx,open,{start,pack})
  const rawInput=policy==="fixed"?"uniform precise":"model "+policy+" "+device
  try{
    const result=await commands.find(c=>c.name==="pulse").handler({agent,rawInput,signal:AbortSignal.timeout(20000)})
    assert.equal(result.kind,"success",result.text);const [code]=await exit
    if(failed)throw failed;assert.equal(code,0)
    assert.ok(truth&&truth.seed===seed&&truth.marks.length>10&&frames.length>30&&decisions.length>20)
    assert.equal(thumbs>0,policy==="auto-rgb")
    if(policy==="fixed"){assert.equal(approved,0);assert.ok(!model)}
    else{assert.ok(approved>0,"No model decision applied: "+policy+" "+device);assert.equal(model.device,device);assert.ok(await model.finished)}
    const marks=truth.marks.map(([value,at,n])=>[value,round(at),n])
    const eligible=marks.filter(([v,t])=>v===1&&t>=3500&&t<6800)
    assert.ok(eligible.length>5)
    console.log(seed,policy,device,frames.length,approved,thumbs,round(Math.max(...frames.map(f=>f[3]))))
    return {seed,policy,device,marks,frames,decisions,approved,thumbs,timing,counts,rss,gpu,startup:model?.startupMs??0}
  }finally{
    timers.forEach(clearTimeout);if(child?.exitCode===null)child.kill();if(exit)await exit
    reader?.close();while(cleanups.length)await cleanups.pop()?.();if(model)await model.close()
  }
}

const rows=[]
try{
  if(mode==="smoke"){for(const p of policies)rows.push(await sample(6099,p,"cpu"))}
  else{
    for(let i=0;i<4;i++)for(let j=0;j<3;j++)rows.push(await sample(6011+i,policies[(i+j)%3],"cpu"))
    for(const policy of policies.slice(1))rows.push(await sample(6011,policy,"cuda"))
  }
}finally{await clear()}
if(mode==="record"||mode==="final"){
  const target=new URL("../../results/auto-sampler-dev/",import.meta.url);await mkdir(target,{recursive:true})
  await writeFile(new URL(mode==="final"?"accepted.json":"windows.json",target),JSON.stringify({span,rows},null,1)+"\n",{flag:"wx"})
}
