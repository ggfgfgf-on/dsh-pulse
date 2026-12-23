import test from "node:test"
import assert from "node:assert/strict"
import {AppearanceReview,compareCells} from "../authoring/appearance.js"
import {suggest} from "../authoring/sense/history.js"
import {StorySession,storyTool} from "../authoring/story.js"
import {PanelBus} from "../authoring/sense/live.js"
import {now} from "../authoring/sense/native.js"

function stamp(slot,twin=0,flip=false){
  const buf=Buffer.alloc(48*36*16,36)
  for(const n of [slot,twin].filter(Number))for(let i=0;i<48*36;i++){
    buf[(n-1)*48*36+i]=90+(i%48<24?86:0)+((i%2===0)!==flip?48:-48)
  }
  return buf.toString("base64")
}

test("coarse alias is rejected by fine comparison, and its replacement cannot reconnect",()=>{
  const fine=new AppearanceReview(8),coarse=new AppearanceReview(8,false)
  for(const a of [fine,coarse]){
    a.push(stamp(8),1,5);a.push(stamp(15),31,34);a.push(stamp(15,0,true),60,62);a.push(stamp(15),80,82)
  }
  assert.equal(fine.result().matched,2);assert.equal(fine.result().moves,1);assert.equal(fine.result().lastCell,null)
  assert.equal(coarse.result().lastCell,15);assert.equal(fine.result().breakMs,60)
})

test("a clone, a gap, or missing original pixels end a trace even at the previous location",()=>{
  for(const [tile,t,expected] of [[stamp(4,5),16,"ambiguous"],[null,16,"missing-detail"],[stamp(4),100,"gap"],[stamp(0),16,"appearance"]]){
    const state=new AppearanceReview(4);state.push(stamp(4),1,3);state.push(tile,t,t+1);state.push(stamp(4),130,135)
    assert.equal(state.result().reason,expected);assert.equal(state.result().lastCell,null);assert.equal(state.anchor,null)
  }
})

test("no look-ahead: frames before the discovered start cannot seed the review",async()=>{
  const rows=[{atMs:1,readyMs:5,texture:stamp(9)},{atMs:45,readyMs:50,texture:stamp(3)},{atMs:63,readyMs:68,texture:stamp(4)}]
  const info={count:3,cells:[],lastMs:63}
  const result=await compareCells(info,{cell:3,atMs:30},async()=>rows,AbortSignal.timeout(800))
  assert.equal(result.fromMs,45);assert.equal(result.matched,2);assert.equal(result.moves,1)
  assert.equal(result.reason,"incomplete");assert.equal(result.lastCell,null)
  await assert.rejects(compareCells(info,{cell:3,atMs:30},async()=>[rows[1],rows[1]],AbortSignal.timeout(800)),/time/)
})

function lab(t){
  const agent={id:"local"},bus=new PanelBus(),life=new AbortController(),out=[]
  const owner={workspace:"A"},attachments={count:0,async saveImage(){this.count++;return {attachmentId:"ready"}}}
  const ctx={get:key=>key==="attachments"?attachments:{scopeOf:async sessionId=>({sessionId,workspaceRoot:owner.workspace})}}
  const panel={agent,bus,life,feed:{},app:{send:m=>out.push(m)}}
  const story=new StorySession(ctx,panel);panel.story=story
  const tool=storyTool(actor=>agent===actor?panel:null)
  const call=(args,signal=AbortSignal.timeout(3200),actor=agent)=>tool.execute(args,{agent:actor,signal})
  const push=m=>{bus.event(m);story.event(m)}
  push({kind:"cut",id:7});push({kind:"state",mode:"window",stage:"preview",binding:{pid:81,birth:"77"}})
  const begin=async(options=[])=>{
    const pending=story.arm(AbortSignal.timeout(1200),options)
    await new Promise(setImmediate)
    const {source}=out.at(-1)
    push({kind:"story-started",id:7,source,origin:now()})
    await pending;return source
  }
  const ready=(source,expires=now()+59900)=>push({kind:"story-ready",id:7,source,expires,count:3,previews:1,
    width:480,height:270,lastMs:200,maxGapMs:90,trimmed:false,cells:[{cell:1,atMs:1,readyMs:2,role:"context"}]})
  const reply=()=>push({...out.at(-1),kind:"story-image",crop:!!out.at(-1).box,encoded:Buffer.from([137,80,78,71,13,10]).toString("base64")})
  t.after(()=>story.drop())
  return {owner,agent,life,bus,panel,call,push,begin,ready,reply,out,story,attachments,tool}
}

function issue(push,source){
  push({kind:"story-ready",source,id:7,expires:now()+40000,inspect:true,count:2,previews:1,width:480,height:270,trimmed:false,lastMs:53,maxGapMs:48,
   detail:{width:480,height:270,bytes:4000,omitted:0},cells:[{cell:1,sample:1,atMs:5,readyMs:8,role:"context",hasDetail:true},
   {cell:2,sample:2,atMs:53,readyMs:56,role:"context",hasDetail:true}]})
}

test("review requires inspect and an already delivered sheet; no caller-injected patches",async t=>{
  const {call,out,begin,push,reply,ready}=lab(t)
  const prior=await begin();ready(prior)
  await assert.rejects(call({action:"compare",source:prior,focus:8}),/inspect/)
  const source=await begin(["inspect"]);issue(push,source);const args={action:"compare",source}
  await assert.rejects(call(args),/sheet/)
  for(const extra of [{region:[1,2,3,4]},{focus:0},{focus:17},{texture:"untrusted"},{sample:1}])assert.throws(()=>call({...args,...extra}),/compare/)
  const sheet=call({action:"sheet",source});await new Promise(setImmediate);reply();await sheet
  await assert.rejects(call(args),/自动起点/);assert.ok(!out.some(m=>m.kind==="story-texture"))
})

test("revoked and superseded comparison requests never publish a cached result",async t=>{
  // A cut clears the binding, so each cancellation path must start with its own preview.
  for(const change of ["revoked","cancelled","workspace"]){
    const {begin,push,call,reply,owner,out}=lab(t)
    const source=await begin(["inspect"]);issue(push,source)
    const sheet=call({action:"sheet",source});await new Promise(setImmediate);reply();await sheet
    const abort=new AbortController(),res=call({action:"compare",source,focus:8},abort.signal)
    const fails=assert.rejects(res);await new Promise(setImmediate)
    const message=out.at(-1);assert.equal(message.kind,"story-texture")
    if(change==="revoked")push({kind:"cut",id:7})
    if(change==="cancelled")abort.abort()
    if(change==="workspace")owner.workspace="changed"
    push({...message,rows:[{atMs:5,readyMs:8,texture:stamp(8)},{atMs:53,readyMs:56,texture:stamp(8)}]})
    await fails;assert.notEqual(out.at(-1).kind,"story-fetch")
  }
})

test("history recommendation stops on drift or incomplete evidence and never acts",()=>{
  const window={policy:"discover",delta:Array(12).fill(-24),timely:Array(12).fill(1)}
  const benefit=suggest(window);assert.equal(benefit.suggested,"discover");assert.equal(benefit.verified,false)
  assert.equal(suggest(window,false).suggested,null)
  window.delta.fill(25,6);assert.equal(suggest(window).reason,"drift")
  window.delta.fill(20);assert.equal(suggest(window).suggested,null)
  window.timely.fill(-1);assert.equal(suggest(window).suggested,"uniform")
})
