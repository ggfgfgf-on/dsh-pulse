import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const root=await mkdtemp(join(tmpdir(),"pulse38-reuse-")),log={},notes=[],stops=[]
let host,ctx,agent,dispatch,active,ordinal,prev,box,pickId=0,off=false
const tag="5a".repeat(32)
const owner={pid:50,birth:"3456",window:"98123"},binding={instance:"doc",version:"1",context:"scene"}
let change=0,reads=0
let openSignal
const reader={name:"cards",association:true,open:async({signal})=>(openSignal=signal,{binding,motionOwner:owner,read(){throw Error("unused")},associationAt({source,origin,stamp}){
  reads++;return {source,origin,owner,binding,stamp,through:now(),revision:reads,complete:true,items:[{key:"row",container:"panel",instance:"object",generation:change,box:region}] }
}})}
function frame(stage,quality="ok"){
  const state=stage>=3?"present":stage?"ambiguous":"absent",acquired=active.origin+3*(++ordinal)
  const edge=prev==="absent"&&state==="present";prev=quality==="ok"?state:null
  return dispatch({kind:"follow-flash",id:active.id,source:active.source,ordinal,acquired,stamp:acquired,ready:acquired+.1,
    sent:acquired+.2,state,quality,stage,...(stage?{hitBox:region}:{}),travel:stage?"hold":"none",refMask:quality==="ok"?0:1,screened:false,edge,skip:0,signals:ordinal})
}
const panel=async(mode,emit,signal)=>{
  dispatch=async v=>emit(v);const done=Promise.withResolvers();signal.addEventListener("abort",()=>done.resolve(0),{once:true})
  return {finished:done.promise,send:m=>{
    if(m.kind==="follow-learn"){
      assert.equal(m.pickId,pickId)
      if(off)emit({kind:"cut",id:m.id+1})
      const fields=m.detail?{detail:{chroma:[18,-121],transitions:Array(64).fill(3)}}:{}
      emit({kind:"follow-learned",id:m.id,source:m.source,patch:{box,aspect:17778,bits:["5a","c3","96","3c"][Math.min(3,pickId-1)].repeat(32),...fields}})
    }
    if(m.kind==="follow-flash-start"){
      assert.equal(m.exemplar.stages.samples.length,2);assert.equal(m.exemplar.patches.length,3);assert.equal(m.exemplar.radius,6);assert.equal(m.exemplar.patches[0].bits,tag)
      assert.ok(m.exemplar.motion&&m.exemplar.record)
      assert.equal(m.exemplar.evidence,"both");assert.equal(m.exemplar.patches[0].detail.transitions.length,64);assert.ok(!m.exemplar.patches[1].detail)
      active={...m,origin:now()-32};prev=null;ordinal=0;emit({kind:"follow-started",id:m.id,source:m.source,minimum:4,origin:active.origin,owner});void frame(0)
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
  await choose(region);const r=await cmd("learn "+name+(!["left","right"].includes(name)?" detail":""));assert.equal(r.kind,"success",r.text);assert.ok(!r.text.includes(tag))
  return (await call({action:"list"})).patterns.find(k=>k.startsWith(name+"@"))
}
const region=[100,150,200,350],toFrame=(stage,i)=>({stage,ms:i*12,state:stage>=3?"present":stage?"ambiguous":"absent",quality:"ok"})
const run=async(rule,base="new")=>{
  const draft=await call({action:"draft",base,id:"phase",rule}),rev=draft.head,tests=[{frames:[0,1,2,3,3].map(toFrame),expected:[5]},{frames:[0,2,1,3,3].map(toFrame),expected:[]}]
  for(const t of tests)for(const [i,f] of t.frames.entries()){f.travel=f.stage?"hold":"none";f.evidence=i===0?"idle":i===1?"bound":"same"}
  const tested=await call({action:"test",id:"phase",base:draft.tag,rev,tests});assert.ok(tested.passed)
  return call({action:"activate",id:"phase",base:tested.tag,rev})
}
const status=()=>call({action:"read",id:"phase"})
const ok=async raw=>{const v=await cmd(raw);assert.equal(v.kind,"success",v.text);return v.text}
const denied=async raw=>assert.equal((await cmd(raw)).kind,"error")
const safe=v=>{const text=JSON.stringify(v);assert.ok(!/bits|chroma|transitions|patches|100,150,200,350/.test(text))}
async function quit(){await host.close();host=null}
const launch=v=>v.command.slice(7)+" api cards"
const makeRule=(sample,refs,samples,alternatives)=>({association:"record",source:"rapid",target:"示范图案",pattern:{sample,refs,radius:6,evidence:"both",stages:{samples,alternatives,withinMs:170,hideMs:48}}})
const push=async stages=>{for(const stage of stages)await frame(stage)}
const forget=async key=>{await ok("forget "+key);assert.equal((await view()).status,"inactive");assert.equal(stops.at(-1),"ruleChanged");assert.equal((await status()).command,null)}
const rollback=async (base,rev)=>call({action:"rollback",base,id:"phase",rev})
const rootId="links:A"
async function check(){
  await start(rootId);await denied("learn example detail");await preview()
  const main=await learn("badge",region),a=await learn("opening",region),b=await learn("loaded",region),end=await learn("alt",region)
  const refs=[await learn("left",[420,140,520,330]),await learn("right",[620,540,720,750])]
  const spec=makeRule(main,refs,[a,b],[]);await assert.rejects(run(makeRule(main,refs,[a,b],[a])))
  const first=await run(spec);assert.match(first.summary,/前奏 opening → loaded → badge/);safe(await status())
  const second=await run(makeRule(main,refs,[a,b],[end]),first.tag);await denied(launch(first))
  const old=await rollback(second.tag,1);assert.equal((await status()).samples.length,5)
  const restored=await rollback(old.tag,2);assert.equal((await status()).samples.length,6);log.appendAndRollback=true
  await quit();await start("links:B");const empty=await call({action:"list"});assert.equal(empty.items.length+empty.patterns.length,0)
  await assert.rejects(run(spec));log.isolated=true;await quit();await start(rootId);const saved=await status()
  assert.equal(saved.command,restored.command);log.reopened=true;await denied(launch(saved));log.previewRequired=true
  for(const action of ["start","learn","forget","react"])await assert.rejects(call({action}));log.cannotStart=true
  await preview();await denied(saved.command.slice(7));await denied(launch(saved));log.missingReaderBlocked=true
  const unregister=ctx.get("pulseObservations").registerReader(reader)
  assert.match(await ok("listen sources"),/可核对记录实例：cards/)
  assert.equal(reads,0);await ok(launch(saved));await push([1,2,0,2,4,4,4]);const before=await view();safe(before)
  assert.equal(before.rule.association.corroborated,1);assert.ok(!before.identityVerified&&!JSON.stringify(before).includes("98123"));log.bound=true
  assert.equal(before.prefaceFrames,3);assert.equal(before.ambiguousFrames,0);assert.match(await ok("rules"),/badge 或 alt/);assert.equal(before.rule.stages.hiddenHits,1);assert.equal(before.rule.stages.alternative,1);assert.equal(before.actionable,false);log.recovered=true
  assert.match(await ok("patterns"),/关联规则：phase/);safe(await call({action:"list"}));log.private=true
  assert.ok(!openSignal.aborted);await forget(end);await denied(launch(saved));await push([0,1,2,3,3]);assert.deepEqual(notes,[1]);log.alternativeRevoked=true
  assert.ok(openSignal.aborted)
  const revived=await rollback(saved.tag,1);await ok(launch(revived));await push([1,2]);await forget(a);await push([3,3]);assert.deepEqual(notes,[1]);log.prefaceRevoked=true
  const again=await learn("opening",region);assert.notEqual(again,a);await denied(launch(revived));await assert.rejects(rollback(revived.tag,2));log.staleBlocked=true
  const clean=await run(makeRule(main,refs,[again,b],[]),revived.tag);await ok(launch(clean));await push([1,2,3,3,3]);assert.deepEqual(notes,[1,1]);log.revised=true
  await push([0,1]);change++;await push([2,3,3]);assert.deepEqual(notes,[1,1]);assert.equal((await view()).rule.association.changed,1);log.replacementBlocked=true
  const last=reads;unregister();assert.equal((await view()).status,"inactive");await push([0,1,2,3,3]);assert.equal(reads,last);assert.deepEqual(notes,[1,1]);log.readerRevoked=true
  await ok("close");log.stopCount=stops.length;return log
}
try{
  await check();if(process.argv[2]==="record")await writeFile("host.json",JSON.stringify(log,null,1)+"\n",{flag:"wx"});else assert.deepEqual(log,JSON.parse(await readFile("host.json")))
  console.log(log)
}finally{if(host)await host.close();await rm(root,{recursive:true,force:true,maxRetries:4})}
