import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
const {views}=JSON.parse(await readFile("main-training.json")),root=await mkdtemp(join(tmpdir(),"time-check-"))
const test={},signal=AbortSignal.timeout(16000);let host,ctx,agent,inbound,pick=0,sample=0,cut=false
async function panel(mode,emit,stop){
  inbound=emit;const close=Promise.withResolvers();stop.addEventListener("abort",()=>close.resolve(0),{once:true})
  return {finished:close.promise,send:m=>{
    if(m.kind==="follow-learn"){assert.ok(m.view&&!m.detail&&m.pickId===pick);if(cut)emit({kind:"cut",id:10})
      emit({kind:"follow-learned",source:m.source,id:m.id,patch:views[sample]})}
  }}
}
const call=args=>ctx.tools.get("pulse_rule",agent).execute(args,{agent,signal})
const cmd=rawInput=>ctx.commands.find(agent,"pulse").handler({agent,rawInput,signal})
async function start(w){host=await open(root,w,undefined,{openPanel:panel});({agent,ctx}=host)}
async function preview(){assert.equal((await cmd("uniform precise")).kind,"success");inbound({kind:"cut",id:9});inbound({kind:"state",mode:"window",stage:"preview",binding:{pid:182,birth:"444"}})}
const select=i=>{sample=i;inbound({kind:"follow-selection",region:views[i].box,pickId:++pick,id:9})}
async function save(i,name){select(i);const r=await cmd("learn "+name+" view");assert.equal(r.kind,"success",r.text);const entry=(await call({action:"list"})).views.find(q=>q.startsWith(name+"@"));assert.ok(entry&&r.text.includes(entry));return entry}
const ok=async op=>{const value=await cmd(op);assert.equal(value.kind,"success",value.text);return value.text}
const no=async op=>assert.equal((await cmd(op)).kind,"error",op)
async function quit(){await host?.close();host=null}
try{
  await start("test:visual-A");await no("learn front view");await preview();const a=await save(0,"front");await no("learn second view");const b=await save(1,"side")
  const invalidName=await cmd("learn 选中 view");assert.equal(invalidName.kind,"error");assert.match(invalidName.text,/icon_on view/);test.learnHint=true;const list=await call({action:"list"});assert.deepEqual(list.views,[a,b]);assert.ok(!/chroma|shade|jpeg/.test(JSON.stringify(list.views)));test.noFeatures=true
  const condition="星与叶持续靠近后，星进入区域(460,250,630,750)并停留300毫秒"
  const op=`follow scene 星=${a} 叶=${b} seconds=4 when=${condition}`
  const patterns=await ok("patterns");assert.ok(patterns.includes("follow scene ")&&patterns.includes("when="));test.sceneDiscoverable=true
  const names=["星","叶"],attempt={action:"eventProbe",names,condition},rows=[200,270,310,360,410,485,530,530,530,530,530]
  const tried=await call({...attempt,frames:rows.map((v,i)=>({ms:i*80,points:[[v,450],[790,450]]}))})
  assert.deepEqual(tried.ordinals,[10]);assert.ok(tried.simulation&&!tried.actionable&&tried.description.includes("星进入"));test.previewEvents=true
  assert.equal((await ctx.tools.get("pulse_follow",agent).execute({},{agent,signal})).status,"inactive")
  assert.deepEqual((await call({action:"list"})).views,list.views);test.noCapture=true
  for(const extra of [{source:"live"},{condition:"星与叶靠近并点击"},{names:["叶","叶"]},{frames:[{ms:0,points:[null,null]},{ms:0,points:[null,null]}]}])await assert.rejects(call({...attempt,...extra}));test.ambiguousDenied=true
  await no(`follow scene 星=${a} 星=${b}`);await no(`follow scene 星=${a} 叶=${a}`);test.conflictBlocked=true
  for(const action of ["learn","forget","views","follow","scene"])await assert.rejects(call({action}));test.cannotStart=true
  await quit();await start("test:visual-B");assert.deepEqual((await call({action:"list"})).views,[]);await no("forget "+a);test.isolated=true
  await quit();await start("test:visual-A");assert.deepEqual((await call({action:"list"})).views,[a,b]);test.reopened=true
  await no(op);await no("follow views "+a);test.previewRequired=true;await preview();await ok("forget "+a);await no(op);await no("follow views "+a);const fresh=await save(0,"front");assert.notEqual(fresh,a)
  await no("follow views "+a);await no("follow views "+fresh+","+fresh);await no("forget "+a);test.oldVersionDenied=true
  await no(op);test.oldSceneDenied=true
  assert.ok((await ok("patterns")).includes("follow views "+fresh));test.discoverable=true
  select(1);cut=true;await no("learn invalid view");assert.deepEqual((await call({action:"list"})).views,[fresh,b]);test.cutDenied=true
  await ok("forget "+b);await ok("forget "+fresh);assert.equal((await call({action:"list"})).views.length,0);test.removed=true
  if(process.argv[2]==="record")await writeFile("host.json",JSON.stringify(test,null,1)+"\n",{flag:"wx"});else assert.deepEqual(test,JSON.parse(await readFile("host.json")))
  console.log(test)
}finally{await quit();await rm(root,{recursive:true,force:true,maxRetries:4})}
