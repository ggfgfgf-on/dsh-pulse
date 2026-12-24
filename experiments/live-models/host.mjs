import {open} from "./dsh-host.mjs"
import {join} from "node:path"
import {randomUUID} from "node:crypto"
import {basename,dirname} from "node:path"
import {tmpdir} from "node:os"
import {setTimeout as pause} from "node:timers/promises"
import {readFile} from "node:fs/promises"
import assert from "node:assert/strict"
const testRoot=process.cwd()
assert.equal(dirname(testRoot),tmpdir());assert.match(basename(testRoot),/^pulse62-host-[a-z0-9_-]+$/i)
assert.equal(JSON.parse(await readFile("package.json","utf8")).version,"0.3.0-preview.12")
const until=Promise.withResolvers(),out=[];let receiver,opens=0,seq=0,epoch=3
const openPanel=async(mode,on,life)=>{
  opens++;assert.equal(mode,"--dsh-model");receiver=on
  life.addEventListener("abort",()=>until.resolve(0))
  return {finished:until.promise,send:p=>out.push(p),close:()=>until.resolve(0)}
}
const host=await open(join(testRoot,"ephemeral"),"fixture:models",randomUUID(),{openPanel})
const command=async rawInput=>host.ctx.commands.find(host.agent,"pulse").handler({agent:host.agent,rawInput,signal:AbortSignal.timeout(6000)})
async function check(cmd,pattern){const r=await command(cmd);assert.equal(r.kind,"success");assert.match(r.text,pattern);return r.text}
async function waitFor(fn,limit=22000){
  const start=performance.now();while(!await fn()){if(performance.now()-start>limit)throw Error("Timeout waiting for fixture");await pause(25)}
}
function bind(){receiver({kind:"cut",id:epoch});receiver({kind:"state",mode:"window",stage:"preview",mic:false,binding:{pid:111,birth:123}})}
async function sample(rgb){
  const msg={kind:"observe",seq:++seq,id:epoch,workMs:2,precise:true,grid:Array.from({length:16},(_,i)=>((i+seq)%8)/8)}
  if(rgb){
    const cells=Buffer.alloc(4608,25)
    for(let y=1;y<8;y++)cells.fill(185,y*144,y*144+3*(4+(5*seq)%40))
    msg.modelRgb=cells.toString("base64")
  }
  msg.acquired=Number(process.hrtime.bigint())/1e6;msg.sent=msg.acquired;receiver(msg)
  await waitFor(()=>out.some(v=>v.kind==="period"&&v.seq===seq),2500)
  assert.ok(!Object.hasOwn(msg,"modelRgb"));await pause(81)
}
try{
  for(const name of ["pulse_skill","pulse_chain","pulse_sense","pulse_rule","pulse_control"])assert.ok(host.ctx.tools.get(name,host.agent))
  await check("models",/模型包校验通过/);assert.equal(opens,0)
  assert.equal((await command("model unknown")).kind,"error");assert.equal(opens,0)
  await check("model gru",/4×4/);await check("stats",/等待选窗/);bind()
  await waitFor(()=>out.some(x=>x.text?.includes("已就绪")))
  for(let i=0;i<5;i++)await sample(false)
  assert.ok(out.some(x=>x.model===true));await check("stats",/GRU.*CPU.*本窗口模型建议 [1-9]/)
  await check("model hybrid",/48×32/);await waitFor(()=>out.some(x=>x.rgb&&x.text?.includes("已就绪")))
  for(let i=0;i<5;i++)await sample(true)
  await check("stats",/Hybrid.*CPU.*本窗口模型建议 [1-9]/)
  for(const [policy,rgb] of [["auto",false],["auto-rgb",true]]){
    const before=out.length
    await check("model "+policy,rgb?/48×32/:/4×4/)
    await waitFor(()=>out.slice(before).some(x=>x.kind==="model-pacing"&&x.rgb===rgb&&x.text.includes("已就绪")))
    for(let i=0;i<7;i++)await sample(rgb)
    const replies=out.slice(before).filter(x=>x.kind==="period"&&x.model)
    assert.ok(replies.length>0&&replies.every(x=>(rgb?["value","sync","filter"]:["value","sync"]).includes(x.route)))
    await check("stats",/当前 .*Sync .*Value/)
  }
  assert.equal(opens,1);await check("stop",/重新点/);epoch++
  receiver({kind:"cut",id:epoch});receiver({kind:"state",mode:"window",stage:"stopped"})
  await check("stats",/本窗口模型建议 0/);await check("model off",/已卸载/);epoch++;bind();await sample(false)
  assert.equal(out.filter(x=>x.kind==="period").at(-1).interval,80)
  assert.ok(out.every(x=>["period","model-pacing","model-intro","stop"].includes(x.kind)))
  await check("close",/关闭面板/);await until.promise
  console.log(JSON.stringify({dsh:"0.3.0-rc.2",tools:5,opens,frames:seq,switched:true,automaticModes:2,off:true,close:true,privateProfile:false,
    modelReplies:out.filter(m=>m.model).length,fixedReplies:out.filter(m=>m.kind==="period"&&!m.model).length}))
}finally{until.resolve(0);await host.close()}
