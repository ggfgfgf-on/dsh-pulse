import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const root=await mkdtemp(join(tmpdir(),"pulse28-host-"))
const state={packets:[]}
const panel=async(mode,emit,signal)=>{
  state.emit=emit;const done=Promise.withResolvers();signal.addEventListener("abort",()=>done.resolve(0),{once:true})
  return {finished:done.promise,send:m=>{
    if(m.kind==="follow-flash-start"){state.start=m;state.packets.push(m);emit({kind:"follow-started",id:m.id,source:m.source,origin:now()-2})}
    if(m.kind==="follow-stop")state.end=m
  }}
}
const host=await open(root,"fixture:clock","pulse28-host",{openPanel:panel}),{agent,ctx}=host,signal=AbortSignal.timeout(13000)
const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
const view=args=>ctx.tools.get("pulse_follow",agent).execute(args,{agent,signal})
const data={}
try{
  const raw="flash 红色圆形 source=event seconds=9"
  const missing=await cmd(raw);assert.equal(missing.kind,"error");assert.match(missing.text,/uniform precise/)
  data.help=(await cmd("uniform precise")).text;assert.match(data.help,/pulse flash/)
  data.empty=(await cmd(raw)).text;assert.match(data.empty,/仅预览所选窗口/)
  const bind=async id=>{await state.emit({kind:"cut",id});await state.emit({kind:"state",mode:"window",stage:"preview",binding:{pid:17,birth:"1234"}})}
  await bind(7);for(const args of [{action:"start"},{source:"desktop"},{region:[1,1,2,2]},{seconds:60}])await assert.rejects(view(args))
  for(const input of ["flash","flash 蓝色 source=all","flash 红色、绿色","flash 红色 seconds=61"]){const r=await cmd(input);assert.equal(r.kind,"error")}
  assert.equal(state.packets.length,0);const start=await cmd(raw);assert.equal(start.kind,"success",start.text);data.start=start.text.replace(/[0-9]+ ms/,"N ms")
  const {source,id}=state.start;assert.equal(state.start.route,"event");assert.equal((await cmd("follow fast 蓝色")).kind,"error")
  let n=0;for(const status of ["absent","present","present","ambiguous","present","absent","present"]){
    const acquired=now();n++;await state.emit({kind:"follow-flash",id,source,ordinal:n,acquired,stamp:acquired,ready:now(),sent:now(),state:status,edge:n===2||n===7,skip:0,signals:n})
  }
  const q=await view({});assert.equal(q.appearances,2);assert.equal(q.ambiguousFrames,1);assert.equal(q.frames,7);assert.equal(q.region,null)
  assert.ok(!q.uia&&!q.actionable&&!q.identityVerified);data.hits=q.appearances;data.conflict=q.ambiguousFrames
  data.stats=(await cmd("stats")).text.split("短闪观察").at(-1).replace(/[0-9]+[.][0-9] 秒/,"N 秒");assert.match(data.stats,/出现 2 次/)
  await bind(8);assert.equal((await view({})).status,"inactive");data.revoked=true
  for(const why of ["captureEvent","historyBusy","storyBusy","draining"]){const r=await cmd(raw);assert.equal(r.kind,"success");await state.emit({kind:"follow-error",id:8,source:state.start.source,reason:why});assert.equal((await view({})).reason,why);data[why]=state.end.text.replace(/[0-9]+[.][0-9] 秒/,"N 秒")}
  data.stop=(await cmd("stop")).text;assert.equal((await view({})).status,"inactive");await cmd("close")
  if(process.argv[2]==="record")await writeFile("host.json",JSON.stringify(data,null,1),{flag:"wx"});else assert.deepEqual(JSON.parse(await readFile("host.json")),data)
  console.log(data.hits,data.stats)
}finally{await host.close();await rm(root,{recursive:true,force:true,maxRetries:4})}
