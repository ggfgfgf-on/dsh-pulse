import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const root=await mkdtemp(join(tmpdir(),"pulse36-reuse-")),log={},notes=[],stops=[]
let host,ctx,agent,dispatch,active,ordinal,prev,box,pickId=0,off=false
const tag="5a".repeat(32)
function frame(state,quality="ok"){
  const acquired=active.origin+5*(++ordinal),edge=prev==="absent"&&state==="present";prev=quality==="ok"?state:null
  return dispatch({kind:"follow-flash",id:active.id,source:active.source,ordinal,acquired,stamp:acquired,ready:acquired+.1,
    sent:acquired+.2,state,quality,grade:state==="present"?"strong":state==="ambiguous"?"partial":"other",refMask:quality==="ok"?0:1,screened:false,edge,skip:0,signals:ordinal})
}
const panel=async(mode,emit,signal)=>{
  dispatch=async v=>emit(v);const done=Promise.withResolvers();signal.addEventListener("abort",()=>done.resolve(0),{once:true})
  return {finished:done.promise,send:m=>{
    if(m.kind==="follow-learn"){
      assert.equal(m.pickId,pickId)
      if(off)emit({kind:"cut",id:m.id+1})
      const fields=m.detail?{detail:{chroma:[18,-121],transitions:Array(64).fill(3)}}:{}
      emit({kind:"follow-learned",id:m.id,source:m.source,patch:{box,aspect:17778,bits:tag,...fields}})
    }
    if(m.kind==="follow-flash-start"){
      assert.equal(m.exemplar.grade,true);assert.equal(m.exemplar.patches.length,3);assert.equal(m.exemplar.radius,6);assert.equal(m.exemplar.patches[0].bits,tag)
      assert.equal(m.exemplar.evidence,"both");assert.equal(m.exemplar.patches[0].detail.transitions.length,64);assert.ok(!m.exemplar.patches[1].detail)
      active={...m,origin:now()-95};prev=null;ordinal=0;emit({kind:"follow-started",id:m.id,source:m.source,minimum:4,origin:active.origin});void frame("absent")
    }
    if(m.kind==="follow-stop")stops.push(m.reason)
    if(m.reaction)notes.push(m.reaction)
  }}
}
async function start(workspace){host=await open(root,workspace,undefined,{openPanel:panel});({ctx,agent}=host)}
const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal:AbortSignal.timeout(5000)})
const call=args=>ctx.tools.get("pulse_rule",agent).execute(args,{agent,signal:AbortSignal.timeout(5000)})
const view=()=>ctx.tools.get("pulse_follow",agent).execute({},{agent,signal:AbortSignal.timeout(5000)})
const choose=async region=>{box=region;await dispatch({kind:"follow-selection",id:9,region,pickId:++pickId})}
async function preview(){
  assert.equal((await cmd("uniform precise")).kind,"success");await dispatch({kind:"cut",id:9});await dispatch({kind:"state",mode:"window",stage:"preview",binding:{pid:50,birth:"3456"}})
}
async function learn(name,region){
  await choose(region);const r=await cmd("learn "+name+(name==="badge"?" detail":""));assert.equal(r.kind,"success",r.text);assert.ok(!r.text.includes(tag))
  return (await call({action:"list"})).patterns.find(k=>k.startsWith(name+"@"))
}
const tests=[{frames:[{state:"absent",grade:"other",quality:"ok",ms:0},{state:"present",grade:"strong",quality:"ok",ms:20},{state:"present",grade:"strong",quality:"ok",ms:40}],expected:[3]},
  {frames:[{state:"absent",grade:"other",quality:"ok",ms:0},{state:"absent",grade:"other",quality:"changed",ms:20},{state:"present",grade:"strong",quality:"ok",ms:40}],expected:[]}]
async function adopt(rule,base="new"){
  const draft=await call({action:"draft",id:"mark",base,rule}),rev=draft.head
  const tested=await call({action:"test",id:draft.id,base:draft.tag,rev,tests});assert.ok(tested.passed)
  return call({action:"activate",id:draft.id,base:tested.tag,rev})
}
const a=[100,150,200,350],b=[500,600,610,820]
let extraReference
const rule=(sample,ref)=>({source:"rapid",contextProfile:"speed",target:"示范图案",pattern:{sample,refs:[ref,extraReference],radius:6,evidence:"both",adaptive:{budgetMs:16,withinMs:72,maxUncertain:4}}})
const safe=x=>{const s=JSON.stringify(x);assert.ok(!s.includes(tag)&&!s.includes("bits")&&!s.includes("patches")&&!s.includes("transitions")&&!s.includes("chroma")&&!s.includes("[100,150,200,350]"))}
async function quit(){await host.close();host=null}
const invalid=async raw=>assert.equal((await cmd(raw)).kind,"error")
const ok=async raw=>{const r=await cmd(raw);assert.equal(r.kind,"success",r.text);return r.text}
const learnKey="badge"
const launch=entry=>entry.command.slice(7)
const tokenFor=(v,id)=>v.patterns.find(k=>k.startsWith(id+"@"))
const original=()=>call({action:"read",id:"mark"})
const beforeOrEmpty=q=>({tag:q.tag,command:q.command,active:q.active})
try{
  await start("examples:A")
  const initialList=await call({action:"list"}),model=JSON.parse(await readFile("../../dsh-pulse/authoring/policy-fit.json"))
  assert.match(initialList.guide,/recommend/);log.profiles={}
  for(const profile of ["speed","balanced","quiet"]){
    const conditional=await call({action:"recommend",profile,context:true});safe(conditional)
    assert.equal(conditional.history.windows,42);assert.equal(conditional.history.passed,0);assert.equal(conditional.contextProfile,profile);assert.equal(Object.keys(conditional.cells).length,4)
    assert.deepEqual(conditional.adaptive,model.profiles[profile].adaptive);assert.match(await ok("recommend "+profile+" context"),/情境|历史环境/)
    const a=await call({action:"recommend",profile}),message=await ok("recommend "+profile)
    assert.deepEqual(a.adaptive,model.profiles[profile].adaptive);assert.ok(message.includes(a.label)&&message.includes(a.adaptive.budgetMs+" ms"))
    assert.equal(a.training.windows,15);assert.ok(!a.command&&!a.actionable);safe(a);log.profiles[profile]=a.adaptive.budgetMs
  }
  for(const patch of [{profile:"other"},{profile:"speed",id:"x"},{profile:"speed",rule:{target:"red"}},{profile:"speed",frames:[]}])await assert.rejects(call({action:"recommend",...patch}))
  await invalid("recommend custom");assert.match(await ok("recommend"),/均衡/);await invalid("recommend custom context")
  assert.deepEqual(await call({action:"list"}),initialList);assert.equal((await view()).status,"inactive");log.readOnly=true
  await invalid("learn badge");await preview();await invalid("learn badge")
  const first=await learn(learnKey,a);await invalid("learn copy");await invalid("learn badge")
  const rich=await call({action:"list"});assert.deepEqual(rich.detailedPatterns,[first]);log.detailPrivate=true
  const other=await learn("second",[720,360,850,450]);extraReference=other
  const guide=await learn("context",b);assert.ok((await ok("patterns")).includes(guide))
  await assert.rejects(adopt(rule(guide,first)),/轮廓/)
  const saved=await adopt(rule(first,guide));safe(await original());safe(await call({action:"list"}))
  await quit();await start("examples:B");const empty=await call({action:"list"});assert.equal(empty.patterns.length+empty.items.length,0)
  await assert.rejects(adopt(rule(first,guide)));log.isolated=true;await quit()
  await start("examples:A");const restored=await original();assert.equal(restored.command,saved.command);log.reopened=true
  await invalid(launch(saved));log.deniedBeforePreview=true
  for(const action of ["learn","forget","react","start"])await assert.rejects(call({action}))
  log.toolCannotStart=true;await preview();await ok(launch(saved));await frame("present");await frame("present");await frame("absent","changed");await frame("present")
  await frame("absent");await frame("ambiguous");await frame("ambiguous");await frame("ambiguous");await frame("present");await frame("present");assert.deepEqual(notes,[1,2]);const q=await view();safe(q)
  assert.equal(q.rule.multiRecovered,1);log.multi=q.rule.multiRecovered;assert.equal(q.rule.recovered,1);log.recovered=q.rule.recovered
  assert.equal(q.actionable,false);assert.equal(q.region,null);assert.equal(q.rule.rejectedFrames,1);log.triggers=q.rule.triggers
  const prior=await original(),seen=[...notes],stopped=[...stops]
  for(const profile of ["speed","balanced","quiet"]){
    const query=await call({action:"recommend",profile});safe(query);assert.match(query.training.unit,/每百计划事件/)
    assert.match(await ok("recommend "+profile),/不启动或停止/)
  }
  const live=await call({action:"recommend",profile:"speed",context:true});safe(live);await ok("recommend speed context")
  assert.equal(q.rule.context.reason,"interference");log.contextQuery=true
  const after=await view();assert.equal(after.status,"watching");assert.deepEqual(after.rule,q.rule)
  assert.deepEqual(beforeOrEmpty(await original()),beforeOrEmpty(prior));assert.deepEqual(notes,seen);assert.deepEqual(stops,stopped);log.preservedActive=true
  assert.match(await ok("patterns"),/关联规则：mark/);assert.deepEqual(q.rule.referenceRejects,[1,0])
  await ok("forget "+guide);assert.equal((await view()).status,"inactive");assert.equal(stops.at(-1),"ruleChanged");log.revoked=true
  await frame("absent");await frame("present");await frame("present");assert.deepEqual(notes,[1,2]);await invalid(launch(saved));await invalid("forget "+guide)
  const unavailable=await call({action:"list"});assert.equal(unavailable.items[0].command,null);assert.ok(unavailable.items[0].missingSample)
  assert.equal((await original()).command,null);assert.match(await ok("rules"),/缺少示范/)
  const again=await learn("context",b);assert.notEqual(again,guide);log.freshKey=true;await invalid(launch(saved))
  await assert.rejects(adopt(rule(first,guide),saved.tag));const current=await adopt(rule(first,again),saved.tag);await ok(launch(current))
  await assert.rejects(call({action:"rollback",id:"mark",base:current.tag,rev:1}));log.staleBlocked=true
  await ok("stop");await invalid("learn closed");await preview();off=true;await choose(a);await invalid("learn drift")
  assert.equal(tokenFor(await call({action:"list"}),"drift"),undefined);log.cutBlocked=true
  await ok("close");log.noFeaturesReturned=true;log.commandCount=stops.length
  if(process.argv[2]==="record")await writeFile("host-final.json",JSON.stringify(log,null,1),{flag:"wx"});else assert.deepEqual(log,JSON.parse(await readFile("host-final.json")))
  console.log(log)
}finally{if(host)await host.close();await rm(root,{recursive:true,force:true,maxRetries:4})}
