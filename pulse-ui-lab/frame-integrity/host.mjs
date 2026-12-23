import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const root=await mkdtemp(join(tmpdir(),"pulse31-reuse-"));let host,agent,ctx,app,at,active,ordinal
const notices=[],log={},stops=[]
function frame(state,other=state){
  const acquired=at+(++ordinal);return app({kind:"follow-flash",id:active.id,source:active.source,ordinal,acquired,stamp:acquired,ready:acquired+.1,
    sent:acquired+.2,state,other,quality:"ok",screened:state==="absent",edge:active.prev==="absent"&&state==="present",skip:0,signals:ordinal}).then(()=>{active.prev=state})
}
const panel=async(mode,emit,signal)=>{
  app=async m=>emit(m);const done=Promise.withResolvers();signal.addEventListener("abort",()=>done.resolve(0),{once:true})
  return {finished:done.promise,send:m=>{
    if(m.kind==="follow-flash-start"){
      active={...m};ordinal=0;at=now()-30;emit({kind:"follow-started",id:m.id,source:m.source,origin:at,...(m.route==="rapid"?{minimum:4}:{})});void frame("absent")
    }
    if(m.kind==="follow-stop")stops.push(m.reason)
    if(m.reaction)notices.push(m.reaction)
  }}
}
async function start(workspace){host=await open(root,workspace,undefined,{openPanel:panel});({ctx,agent}=host)}
const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal:AbortSignal.timeout(5000)})
const call=args=>ctx.tools.get("pulse_rule",agent).execute(args,{agent,signal:AbortSignal.timeout(4000)})
const view=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal:AbortSignal.timeout(4000)})
const id="alert",rule={target:"红色方块",source:"direct",anchor:[550,600,900,870],pair:{mode:"both",target:"绿色圆形"},confirmFrames:2}
const tests=[{frames:[{state:"absent",other:"absent",quality:"ok",ms:0},{state:"present",other:"present",quality:"ok",ms:20},{state:"present",other:"present",quality:"ok",ms:40}],expected:[3]},
  {frames:[{state:"present",other:"present",quality:"ok",ms:0},{state:"present",other:"present",quality:"ok",ms:20}],expected:[]}]
async function adopt(base,value){
  const draft=await call({action:"draft",id,base,rule:value});const rev=draft.head
  const result=await call({action:"test",base:draft.tag,rev,id,tests});assert.equal(result.passed,true)
  return call({action:"activate",id,base:result.tag,rev})
}
async function preview(){
  assert.equal((await cmd("uniform precise")).kind,"success");await app({kind:"cut",id:9});await app({kind:"state",mode:"window",stage:"preview",binding:{pid:50,birth:"3456"}})
}
try{
  await start("fixture:A");const a=await adopt("new",rule);assert.equal(active,undefined)
  assert.equal((await cmd(a.command.slice(7))).kind,"error");log.deniedBeforePreview=true
  assert.ok((await cmd("rules")).text.split("\n").includes(a.command));await host.close();host=null
  await start("fixture:B");assert.equal((await call({action:"list"})).items.length,0);log.otherWorkspaceEmpty=true;await host.close();host=null
  await start("fixture:A");const restored=await call({action:"read",id});assert.equal(restored.command,a.command);log.restored=restored.active;assert.equal(restored.version.rule.pair.mode,"both");log.restoredPair=true
  for(const args of [{action:"start"},{action:"react"},{action:"list",pid:50}])await assert.rejects(call(args))
  await preview();const on=await cmd(a.command.slice(7));assert.equal(on.kind,"success",on.text);assert.equal((await view()).rule.triggers,0)
  await frame("present");assert.equal((await view()).rule.triggers,0);await frame("present");await frame("present");assert.equal((await view()).rule.triggers,1)
  log.stats=(await cmd("stats")).text.split("规则 alert").at(-1).replace(/[0-9]+[.][0-9] 秒/,"N 秒");assert.match(log.stats,/次目标冲突/)
  const b=await adopt(a.tag,{...rule,source:"rapid"});assert.equal((await view()).status,"inactive");assert.equal(stops.at(-1),"ruleChanged")
  await frame("absent");await frame("present");await frame("present");assert.deepEqual(notices,[1]);log.afterEdit=notices.length;assert.equal(active.otherColor,"green");assert.deepEqual(active.anchor,rule.anchor)
  assert.equal((await cmd(a.command.slice(7))).kind,"error");assert.equal((await cmd(b.command.slice(7))).kind,"success")
  const fresh=await view();assert.equal(fresh.intervalSettingMs,4);assert.equal(fresh.rule.triggers,0);log.nextVersion=fresh.rule.rev
  const old=await call({action:"rollback",id,rev:1,base:b.tag});assert.equal((await view()).status,"inactive");assert.equal(old.command,a.command);log.rollback=old.active
  assert.equal((await cmd(old.command.slice(7))).kind,"success");await cmd("stop");assert.equal((await view()).status,"inactive")
  await cmd("close");log.stops=stops;log.toolCannotStart=true
  if(process.argv[2]==="record")await writeFile("host.json",JSON.stringify(log,null,1),{flag:"wx"});else assert.deepEqual(log,JSON.parse(await readFile("host.json")))
  console.log(log)
}finally{if(host)await host.close();await rm(root,{recursive:true,force:true,maxRetries:5})}
