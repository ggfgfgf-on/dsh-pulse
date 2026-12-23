import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const root=await mkdtemp(join(tmpdir(),"pulse26-host-"))
const state={packets:[]}
const panel=async(mode,emit,signal)=>{
  state.emit=emit;const done=Promise.withResolvers();signal.addEventListener("abort",()=>done.resolve(0),{once:true})
  return {finished:done.promise,send:m=>{
    if(m.kind==="follow-start"){state.start=m;state.packets.push(m);emit({kind:"follow-started",id:m.id,source:m.source,origin:now()})}
    if(m.kind==="follow-stop")state.end=m
  }}
}
const host=await open(root,"fixture:clock","pulse26-host",{openPanel:panel}),{agent,ctx}=host,signal=AbortSignal.timeout(13000)
const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
const view=args=>ctx.tools.get("pulse_follow",agent).execute(args,{agent,signal})
const data={}
try{
  for(const q of [{fps:60},{hz:60},{action:"start"},{region:[1,2,3,4]}])await assert.rejects(view(q))
  data.denied=4;assert.equal((await view({})).status,"inactive")
  const raw="follow fast 红色圆形、蓝色方块 fps=30 seconds=4"
  data.before=(await cmd(raw)).text;assert.match(data.before,/uniform precise/)
  data.help=(await cmd("uniform precise")).text;assert.match(data.help,/follow fast/)
  data.empty=(await cmd(raw)).text;assert.match(data.empty,/仅预览所选窗口/)
  const bind=async id=>{await state.emit({kind:"cut",id});await state.emit({kind:"state",mode:"window",stage:"preview",binding:{pid:10,birth:"777"}})}
  await bind(7)
  for(const text of ["follow fast 文字“保存”","follow fast 红色、红色方块","follow fast 最右边的蓝色","follow fast 蓝色 fps=120","follow fast 红色 seconds=13"]){
    const r=await cmd(text);assert.equal(r.kind,"error");assert.match(r.text,/follow find/)
  }
  assert.equal(state.packets.length,0);data.invalid=5
  const result=await cmd(raw);assert.equal(result.kind,"success");data.open=result.text
  const {source,id,hz,seconds,uia}=state.start;assert.deepEqual([hz,seconds,uia],[30,4,false])
  assert.equal((await cmd(raw)).kind,"error")
  for(let ordinal=1;ordinal<=2;ordinal++){
    const acquired=now();await state.emit({kind:"follow-replace",source,id,acquired})
    const targets=[{slot:1,segment:1,state:"following",region:[80,80,160,170]}, {slot:2,segment:1,state:ordinal===1?"following":"missing",region:ordinal===1?[400,80,480,170]:null}]
    await state.emit({kind:"follow-colors",source,id,acquired,ordinal,ready:now(),sent:now(),result:{status:"following",reason:"match",targets}})
  }
  const q=await view({});assert.equal(q.mode,"fast");assert.equal(q.summary[1].withheld,1);assert.equal(q.targets[1].region,null)
  assert.ok(!q.identityVerified&&!q.actionable&&!q.canRecheck&&!q.region);data.observed=q.summary
  data.stats=(await cmd("stats")).text.split("快速查找").at(-1);assert.match(data.stats,/120/)
  data.stop=(await cmd("stop")).text;assert.match(data.stop,/仅预览所选窗口/);assert.equal((await view({})).status,"inactive")
  await bind(8);const second=await cmd(raw);assert.equal(second.kind,"success")
  await state.emit({kind:"follow-error",source:state.start.source,id:8,reason:"gap"})
  data.gap=state.end.text.replace(/[0-9]+ ms/,"N ms");assert.match(data.gap,/降低|调低/);assert.equal((await view({})).targets.length,0)
  await bind(9);assert.equal((await cmd(raw)).kind,"success");await bind(10);assert.equal((await view({})).status,"inactive")
  data.revoked=true;await cmd("close")
  const legacy=await cmd("open");assert.equal(legacy.kind,"success")
  assert.match((await cmd("uniform precise")).text,/pulse close.*pulse uniform precise/);assert.match((await cmd("observe")).text,/pulse servo/);await cmd("close")
  if(process.argv[2]==="record")await writeFile("host.json",JSON.stringify(data,null,2),{flag:"wx"})
  else assert.deepEqual(JSON.parse(await readFile("host.json")),data)
  console.log(data.stats,data.stop,data.gap)
}finally{await host.close();await rm(root,{recursive:true,force:true,maxRetries:4})}
