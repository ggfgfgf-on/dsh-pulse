import {open} from "../authoring/host.mjs"
import {suggest} from "../../dsh-pulse/authoring/sense/history.js"
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {randomUUID} from "node:crypto"
import assert from "node:assert/strict"
const plan=JSON.parse(await readFile("plan.json")),cfg=plan.history
function event(number,delta=-42){
  const target="disposable-"+number,uniformMs=64,candidateMs=64+delta
  return {number,target,attempts:1,changes:1,final:"after",receipt:{number,target,result:"applied"},
    comparison:{number,target,policy:"discover",uniformMs,candidateMs,budget:13,uniformReads:13,candidateReads:13}}
}
const dir=await mkdtemp(join(tmpdir(),"pulse21-history-")),logs=[]
async function test(workspace,fn){
  const host=await open(dir,workspace,randomUUID()),{agent,ctx}=host,control=AbortSignal.timeout(18000)
  let binding={instance:"fixture",context:"desk-A",version:"1"},generation=1,events=[],operation="prefill",calls=0
  const drop=ctx.get("pulseObservations").registerReader({name:"history-lab",async open(){return {
    binding:{...binding},generation,operation,read:async()=>({binding:{...binding},revision:1,items:[]}),
    audit:async({after,limit})=>{calls++;return {binding:{...binding},generation,after,events:events.slice(after,after+limit)}}
  }}})
  const sense=args=>ctx.tools.get("pulse_sense",agent).execute(args,{agent,signal:control})
  async function sample(allow=true){
    const opened=await ctx.commands.find(agent,"pulse").handler({rawInput:"listen api history-lab"+(allow?" history":""),agent,signal:control})
    assert.equal(opened.kind,"success",opened.text)
    const state=await sense({action:"list"}),source=state.sources[0].source
    const row=await sense({action:"sample",source,mode:"once",durationMs:850});assert.equal(row.verified,false)
    assert.equal(JSON.stringify(row).includes("disposable-"),false);return row.history
  }
  try{await fn({sample,set:x=>{events=x},newVersion:()=>{binding.version="2";generation=2},task:x=>{operation=x},calls:()=>calls})}
  finally{drop();await host.close()}
}
const good=Array.from({length:16},(_,i)=>event(i+1))
const record=(k,res)=>{logs.push([k,res?.reason??"absent",res?.suggested??null,res?.count??0])}
try{
  await test("fixture:a",async t=>{
    t.set(good.slice(0,9));assert.equal(await t.sample(false),undefined);assert.equal(t.calls(),0)
    const first=await t.sample();assert.equal(first.strategy.suggested,null);record("small",first.strategy)
    t.set(good);const full=await t.sample();assert.equal(full.strategy.suggested,"discover");record("complete",full.strategy)
    assert.deepEqual((await t.sample()).strategy,full.strategy)
  })
  await test("fixture:a",async t=>{
    t.set(good);const prior=await t.sample();assert.equal(prior.strategy.count,16);record("reopened",prior.strategy)
    t.set([...good,{...event(17),receipt:null}]);const delayed=await t.sample();assert.equal(delayed.strategy.suggested,null);record("pending",delayed.strategy)
    const bad=event(17);bad.comparison.number=18;t.set([...good,bad]);await assert.rejects(t.sample(),/无效/)
    const wrong=event(17);wrong.comparison.candidateReads=14;t.set([...good,wrong]);await assert.rejects(t.sample(),/无效/)
    const gap=event(18);t.set([...good,gap]);await assert.rejects(t.sample(),/不连续/)
    t.set([...good,...Array.from({length:6},(_,i)=>event(17+i,40))]);const drift=await t.sample()
    assert.equal(drift.strategy.reason,"drift");record("drift",drift.strategy)
    t.task("check");t.set([]);assert.equal((await t.sample()).strategy,undefined);record("other-operation")
    t.task("prefill");t.newVersion();t.set([event(1)]);const next=await t.sample();assert.equal(next.strategy.count,1);record("revision",next.strategy)
  })
  await test("fixture:b",async t=>{t.set([]);assert.equal((await t.sample()).strategy,undefined);record("other-workspace")})
  await test("fixture:c",async t=>{
    t.set(Array.from({length:64},(_,i)=>event(i+1,38)));const batch=await t.sample();assert.equal(batch.strategy.suggested,null);record("more",batch.strategy)
    const quiet=await t.sample();assert.equal(quiet.strategy.suggested,"uniform");assert.equal(quiet.strategy.count,32);record("uniform",quiet.strategy)
    const plain=event(65);delete plain.comparison;t.set([...Array(64),plain]);assert.equal((await t.sample()).strategy,undefined);record("legacy")
  })
}finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}

function scenario(seed){
  let x=seed,groups=[];function random(){x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296}
  for(let g=0;g<cfg.groups;g++){
    const kind=["stable","shift","opposite","unpredictable"][g%4],win={policy:"discover",delta:[],timely:[]}
    const group={kind,fixed:0,last:0,history:0,always:0,advised:0,withheld:0}
    for(let i=0;i<cfg.cycles;i++){
      const recommendation=suggest(win);const history=recommendation.suggested==="discover"
      const last=(win.delta.at(-1)??0)<0
      if(recommendation.suggested)group.advised++;else group.withheld++
      const direction=kind==="stable"?1:kind==="opposite"?-1:kind==="shift"?(i<24?1:-1):random()<.5?1:-1
      const base=38+Math.floor(57*random()),offset=Math.round(30*random()-15-24*direction)
      const fixed=random()<.07?300:base,adaptive=random()<(direction>0 ? .03 : .11)?300:Math.max(5,base+offset)
      group.fixed+=fixed;group.last+=last?adaptive:fixed;group.history+=history?adaptive:fixed;group.always+=adaptive
      win.delta.push(adaptive-fixed);win.timely.push(Number(adaptive<=50)-Number(fixed<=50))
      if(win.delta.length>32){win.delta.shift();win.timely.shift()}
    }
    groups.push(group)
  }
  return groups
}
const results={logs,cohorts:cfg.seeds.map(scenario)};console.log(logs,results.cohorts.map(r=>r.reduce((a,s)=>a+s.advised,0)))
if(process.argv[2]==="record")await writeFile("history.json",JSON.stringify(results,null,2),{flag:"wx"})
else assert.deepEqual(results,JSON.parse(await readFile("history.json")))
