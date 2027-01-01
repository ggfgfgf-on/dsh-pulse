import assert from "node:assert/strict"
import test from "node:test"
import {installPulse} from "../index.js"
import {PanelBus} from "../authoring/sense/live.js"
import {StorySession,storyTool} from "../authoring/story.js"
import {summarize,overlay} from "../authoring/story-track.js"
import {now} from "../authoring/sense/native.js"
import {StoryAudio,soundIndex,soundLabels} from "../authoring/story-audio.js"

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

test("registered /pulse story commands arm the preview of their own session",async t=>{
  const commands=[],effects=[],starts=[],finishes=[],life=Promise.withResolvers(),agent={id:"owner"}
  let emit
  const ctx={on(){},inject(){},effect(f){effects.push(f())},tools:{register(){return ()=>{}}},
    commands:{register(c){commands.push(c);return ()=>{}}},
    get(key){if(key==="workspaceFiles")return {scopeOf:async sessionId=>({sessionId,workspaceRoot:"demo"})}
      if(key==="attachments")return {saveImage(){throw Error("Unexpected image request")}}}}
  installPulse(ctx,async(mode,receive)=>{
    assert.equal(mode,"--dsh-clock");emit=receive
    return {finished:life.promise,close:()=>life.resolve(0),send(m){
      if(m.kind==="story-finish")finishes.push(m)
      if(m.kind!=="story-start")return
      starts.push(m);queueMicrotask(()=>receive({kind:"story-started",id:m.id,source:m.source,origin:now()}))
    }}
  })
  t.after(async()=>{life.resolve(0);while(effects.length)await effects.pop()?.()})
  const command=(rawInput,owner=agent)=>commands.find(c=>c.name==="pulse").handler({rawInput,agent:owner,signal:AbortSignal.timeout(3000)})
  const open=await command("servo");assert.equal(open.kind,"success",open.text)
  assert.equal((await command("story")).kind,"error")
  for(const [i,input] of ["story","story wide continuous"].entries()){
    emit({kind:"cut",id:i+3});emit({kind:"state",mode:"window",stage:"preview",binding:{pid:49,birth:"71"}})
    assert.equal((await command(input,{id:"another"})).kind,"error")
    const reply=await command(input);assert.equal(reply.kind,"success",reply.text)
    assert.equal(starts.length,i+1);assert.equal(starts[i].id,i+3)
  }
  assert.equal(starts[1].untilFinish,true)
  assert.equal((await command("story finish",{id:"another"})).kind,"error")
  for(let i=0;i<2;i++)assert.equal((await command("story finish")).kind,"success")
  assert.deepEqual(finishes.map(m=>m.source),[starts[1].source])
})

test("model cannot arm a device, forge a ticket, or access another session",async t=>{
  const {call,out,agent,begin,ready,owner}=lab(t)
  for(const action of ["start","record","capture"])assert.throws(()=>call({action}),/Use list/)
  assert.deepEqual((await call({action:"list"})).sources,[]);assert.equal(out.length,0)
  const source=await begin();ready(source)
  assert.deepEqual((await call({action:"list"},undefined,{...agent})).sources,[])
  await assert.rejects(call({action:"zoom",source,cell:1}),/sheet/)
  assert.throws(()=>call({action:"sheet",source,window:123}),/Use list/)
  owner.workspace="B";await assert.rejects(call({action:"sheet",source}),/失效|停止/)
  assert.equal(out.at(-1).kind,"story-drop");assert.equal(out.some(s=>s.kind==="story-fetch"),false)
})

test("switch, ABA rebinding, expired native result and local cancellation reject waiting readers",async t=>{
  for(const event of ["switch","cut","expired","cancel"]){
    const {call,begin,push,ready,attachments,story}=lab(t)
    const source=await begin(),c=new AbortController()
    const nope=assert.rejects(call({action:"sheet",source},c.signal),/分镜|取消/)
    await new Promise(setImmediate)
    if(event==="switch")push({kind:"state",mode:"window",stage:"preview",binding:{pid:3,birth:"abc"}})
    if(event==="cut")push({kind:"cut",id:8})
    if(event==="expired")ready(source,now()-1)
    if(event==="cancel")c.abort()
    await nope;story.drop();ready(source)
    assert.deepEqual((await call({action:"list"})).sources,[]);assert.equal(attachments.count,0)
  }
})

test("only a matching native response commits; cached delivery cannot cross epochs",async t=>{
  const {call,begin,ready,reply,push,out,tool,attachments}=lab(t)
  const source=await begin();ready(source)
  const request={action:"sheet",source};const pending=call(request);await new Promise(setImmediate)
  push({...out.at(-1),kind:"story-image",nonce:"wrong"});await new Promise(setImmediate)
  assert.equal(attachments.count,0);reply()
  const result=await pending,blocks=tool.output.render(request,result)
  assert.equal(result.historical,true);assert.equal(blocks[1].type,"image");assert.ok(!blocks[0].text.includes("encoded"))
  await call(request);assert.equal(attachments.count,1)
  await assert.rejects(call({action:"zoom",source,cell:2}),/格号/)
  push({kind:"cut",id:8});await assert.rejects(call(request),/分镜/)
})

test("revocation while the host is saving vetoes publication of an old image",async t=>{
  const {call,begin,ready,reply,push,attachments}=lab(t)
  const source=await begin();ready(source)
  const gate=Promise.withResolvers(),entered=Promise.withResolvers()
  attachments.saveImage=()=>{entered.resolve();return gate.promise}
  const job=assert.rejects(call({action:"sheet",source}),/分镜/)
  await new Promise(setImmediate);reply();await entered.promise
  push({kind:"cut",id:8});gate.resolve({attachmentId:"too-late"});await job
})

test("native lease timeout clears a loaded sheet even when no more panel frames arrive",async t=>{
  const {call,begin,ready,out,reply,story}=lab(t)
  const source=await begin()
  t.mock.timers.enable({apis:["setTimeout"]})
  ready(source,now()+750)
  const request={action:"sheet",source};const pending=call(request);await new Promise(setImmediate)
  reply();await pending
  const previous=story.current;assert.equal(previous.saved.size,1)
  t.mock.timers.tick(800)
  assert.equal(out.at(-1).kind,"story-drop");assert.equal(previous.saved.size,0)
  assert.deepEqual((await call({action:"list"})).sources,[])
  await assert.rejects(call(request),/分镜/)
})

test("the model receives a failure reason for a cancelled native clip, never stale contents",async t=>{
  const {begin,push,call}=lab(t);const source=await begin()
  push({kind:"story-error",id:7,source,message:"窗口尺寸已变化，请重新预览。"})
  const info=await call({action:"list"});assert.equal(info.sources.length,0)
  assert.match(info.message,/尺寸/);await assert.rejects(call({action:"sheet",source}),/尺寸/)
})

test("native crop requires a detail grant and exact cell; normalized boxes do not round past the edge",async t=>{
  const {story,begin,call,push,reply,out,ready}=lab(t)
  const prior=await begin();ready(prior)
  const get=async args=>{const pending=call(args);await new Promise(setImmediate);reply();return pending}
  await get({action:"sheet",source:prior})
  await assert.rejects(call({action:"crop",source:prior,cell:1,region:[0,0,100,100]}),/detail/)
  const source=await begin(["detail"])
  push({kind:"story-ready",id:7,source,expires:now()+59000,count:5,previews:2,width:1024,height:576,trimmed:false,
    lastMs:1800,maxGapMs:96,detail:{width:1920,height:1080,bytes:8000000,omitted:1},
    cells:[{cell:1,atMs:10,readyMs:21,role:"context",hasDetail:true},{cell:2,atMs:165,readyMs:179,role:"change",hasDetail:false}]})
  assert.deepEqual((await call({action:"list"})).sources[0].detailCells,[1])
  assert.match(story.describe(),/1\/2/)
  await assert.rejects(call({action:"sheet",source:prior}),/分镜/)
  await get({action:"sheet",source})
  const request={action:"crop",source,cell:1,region:[558,655,1000,1000]}
  for(const region of [[-1,1,200,201],[0,0,1001,30],[1,1,1,2],[200,0,100,200],[1,3,4],[0,0,2.5,100]])
    assert.throws(()=>call({...request,region}),/crop/)
  await assert.rejects(call({...request,cell:2}),/未保留/)
  await assert.rejects(call({...request,region:[0,0,1000,1000]}),/1024/)
  const crop=await get(request)
  assert.deepEqual(crop.pixelBox,[1071,707,1920,1080])
  assert.equal(crop.cells[0].atMs,10);const calls=out.length
  await call(request);assert.equal(out.length,calls)
  for(let n=0;n<11;n++)await get({...request,region:[n,0,120,300]})
  await assert.rejects(call({...request,region:[430,0,540,300]}),/12/)
  await call(request);push({kind:"cut",id:8});await assert.rejects(call(request),/分镜/)
})

test("failed audio preparation preserves the previous story and cancellation revokes both tickets",async t=>{
  const {begin,ready,call,story,out,push}=lab(t)
  const old=await begin();ready(old)
  const attempt=()=>story.arm(AbortSignal.timeout(3100),["app"])
  story.native.build=async()=>{throw Error("No audio")}
  const failed=assert.rejects(attempt(),/应用声/);await new Promise(setImmediate)
  const req=out.at(-1);assert.equal(req.kind,"story-prepare")
  push({kind:"story-approved",id:7,source:req.source,binding:{pid:81,birth:"77"}})
  await failed;assert.equal((await call({action:"list"})).sources[0].source,old)
  const cancelled=assert.rejects(attempt(),/停止/);await new Promise(setImmediate)
  push({kind:"cut",id:8});await cancelled
  assert.deepEqual((await call({action:"list"})).sources,[])
  assert.equal(out.filter(s=>s.kind==="story-start").length,1)
})

test("audio timing cannot expose sound content, infer causality or bridge broken coverage",()=>{
  const cells=[{cell:1,atMs:200},{cell:2,atMs:320},{cell:3,atMs:850}]
  const summary={events:[120,260,740].map(at=>({startMs:at,endMs:at+16,peakHz:440,peakDb:-35})),eventCount:3}
  const output=soundIndex(summary,{complete:true},cells)
  assert.deepEqual(output.events.map(e=>e.relation),["near","ambiguous","unpaired"])
  assert.deepEqual(output.events[1].cells,[1,2])
  assert.ok(!/440|peak|dB|pcm/.test(JSON.stringify(output)))
  assert.deepEqual(soundLabels(output,cells).markers,["S1 / S2?","S2?",""])
  const gap=soundIndex(summary,{complete:false},cells)
  assert.equal(gap.status,"incomplete");assert.deepEqual(gap.events,[])
})

test("an incomplete app stream never turns into a quiet scene and PCM is released",async()=>{
  for(const kind of ["gap","short","cancelled"]){
    const clip=new StoryAudio({});const origin=now();clip.start(origin)
    const track=clip.track
    const send=i=>clip.receive({data:Buffer.alloc(1920,50),at:origin+i*10,serial:i+1,position:0,flags:0,
      sent:origin+i*10+11,received:origin+i*10+11.1})
    send(0);if(kind==="gap")send(2);clip.end(kind==="cancelled"?kind:undefined)
    const result=await clip.index([{cell:1,atMs:1}])
    assert.equal(result.status,"incomplete");assert.equal(result.events.length,0);assert.ok(track.raw.every(v=>v===0))
  }
})

test("track is opt-in, requires the delivered sheet and cannot read arbitrary frame indexes",async t=>{
  const {begin,ready,call,out,reply}=lab(t)
  const source=await begin();ready(source)
  const args={action:"track",source,cell:1,region:[5,25,120,150]}
  await assert.rejects(call(args),/sheet/)
  const sheet=call({action:"sheet",source});await new Promise(setImmediate);reply();await sheet
  await assert.rejects(call(args),/story track/)
  for(const bad of [{region:[0,5,20,5]},{sample:8},{cell:0},{path:"forged"},{track:true}])
    assert.throws(()=>call({...args,...bad}),/track/)
  assert.equal(out.some(m=>m.kind==="story-batch"),false)
})

test("track results never supply inferred locations across a break, including a hidden frame",()=>{
  const info={count:5,cells:[{cell:1,sample:1,atMs:10},{cell:2,sample:2,atMs:30},{cell:3,sample:5,atMs:90}]}
  const one=[10,20,65,90],two=[30,20,85,90]
  const row=summarize(info,2,[30,50,70,90],{reason:"ambiguous",boxes:[one,two]})
  assert.equal(row.state,"interrupted");assert.equal(row.breakAtMs,70);assert.equal(row.untilMs,50)
  assert.deepEqual(row.cells.map(v=>v.status),["before","seed","unconfirmed"])
  assert.equal(row.identityVerified,false);assert.deepEqual(overlay(row).trace,[[],one,[]])
  assert.equal(summarize(info,3,[90],{reason:"end",boxes:[one]}).state,"single")
  assert.equal(summarize(info,2,[30,50,70,90],{reason:"flat",boxes:[]}).state,"unresolved")
  assert.throws(()=>summarize(info,2,[30,180],{reason:"end",boxes:[one,two]}),/gap/)
})

test("an in-flight history batch cannot outlive a panel change",async t=>{
  const {call,out,begin,reply,push,story,attachments}=lab(t)
  const source=await begin(["track"])
  push({kind:"story-ready",id:7,source,expires:now()+59900,count:3,previews:1,
    width:480,height:270,lastMs:80,maxGapMs:40,trimmed:false,cells:[
      {cell:1,sample:1,atMs:1,readyMs:2,role:"context"},{cell:2,sample:3,atMs:80,readyMs:85,role:"context"}]})
  const sheet=call({action:"sheet",source});await new Promise(setImmediate);reply();await sheet
  const retired=story.current
  const queries=Array.from({length:4},(_,i)=>`track:1:0,0,${150+i},130`)
  for(const key of queries)retired.traces.set(key,{})
  const args={action:"track",source,cell:1,region:[10,20,170,200]}
  await assert.rejects(call(args),/4 个/);retired.traces.clear()
  if(process.platform!=="win32")return
  const waiting=Promise.withResolvers(),send=story.session.app.send
  story.session.app.send=m=>{send(m);if(m.kind==="story-batch")waiting.resolve(m)}
  const pending=assert.rejects(call(args),/分镜/)
  const request=await waiting.promise
  push({...request,nonce:"late",rows:[]});push({kind:"cut",id:8});await pending
  assert.ok(retired.retired.signal.aborted);assert.equal(retired.traces.size,0)
  assert.equal(attachments.count,1);assert.equal(out.at(-1).kind,"story-drop")
})

test("wide is explicitly requested, remains read-only and binds its duration to the window",async t=>{
  const {story,begin,out,push,call,attachments}=lab(t)
  for(const options of [["priority=0"],["priority=17"],["priority=1","priority=1"],["wide","app"],["track","wide"],["wide","motion"],["wide","seconds=0"],
    ["wide","cells=0"],["wide","seconds=2.5"],["wide","continuous","seconds=12"],["wide","cells=9007199254740992"],["wide","seconds=4","seconds=5"]])
    await assert.rejects(story.arm(AbortSignal.timeout(1500),options),/用法/)
  assert.equal(out.length,0)
  const source=await begin(["wide","cells=16","seconds=12","priority=12"])
  assert.equal(out[0].priority,12)
  assert.equal(out[0].durationMs,12000);assert.equal(out[0].cellLimit,16)
  assert.equal(out[0].audio||out[0].track||out[0].detail,false)
  assert.equal((await call({action:"list"})).sources[0].durationMs,12000)
  const cells=Array.from({length:16},(_,i)=>({cell:i+1,atMs:i*785,readyMs:i*785+3,role:i&&i<15?"change":"context"}))
  cells[15].changeRegion=[610,580,690,660]
  push({kind:"story-ready",id:7,source,expires:now()+59000,count:320,candidates:181,previews:0,width:800,height:450,
    durationMs:12000,cellLimit:16,lastMs:cells.at(-1).atMs,maxGapMs:44,trimmed:false,cells})
  await assert.rejects(call({action:"zoom",source,cell:16}),/sheet/)
  for(const action of ["sheet","zoom"]){
    const pending=call({action,source,...(action==="zoom"?{cell:16}:{})});await new Promise(setImmediate)
    const sent=out.at(-1);assert.equal(sent.cell,action==="sheet"?0:16)
    push({...sent,kind:"story-image",encoded:Buffer.from(action==="sheet"?[137,80,78,71]:[255,216,255,217]).toString("base64")})
    const read=await pending;assert.equal(read.cells.at(-1).cell,16);assert.equal(read.durationMs,12000)
    assert.deepEqual(read.cells.at(-1).changeRegion,[610,580,690,660])
  }
  await assert.rejects(call({action:"track",source,cell:1,region:[10,10,120,120]}),/长分镜/)
  assert.equal(attachments.count,2);push({kind:"cut",id:8})
  await assert.rejects(call({action:"zoom",source,cell:16}),/分镜/)
})

test("reject results outside the requested profile, even for valid tickets",async t=>{
  const {begin,push,call,out}=lab(t)
  for(const [opts,mod] of [[[],{lastMs:2001}],[["wide"],{cellLimit:16}],[["wide"],{lastMs:8500}],[["wide"],{candidates:241}]]){
    const source=await begin(opts),m=out.at(-1)
    if(opts.length){assert.equal(m.durationMs,8000);assert.equal(m.cellLimit,12)}
    push({...m,kind:"story-ready",expires:now()+50000,count:300,candidates:124,previews:0,width:800,height:480,
      lastMs:7000,maxGapMs:40,trimmed:false,cells:[{cell:1,role:"context",atMs:7000,readyMs:7001}],...mod})
    assert.deepEqual((await call({action:"list"})).sources,[])
  }
})

function sendPage(env,source,n,options={}){
  const startMs=(n-1)*8000,offset=12*(n-1)
  env.push({kind:"story-page",id:7,source,page:n,offset,startMs,endMs:startMs+8000,
    firstMs:startMs,lastMs:startMs+7700,cellLimit:12,width:800,height:450,count:240,candidates:57,maxGapMs:55,
    cells:Array.from({length:12},(_,i)=>({cell:offset+i+1,atMs:startMs+i*700,readyMs:startMs+i*700+6,role:"change"})),...options})
}

test("paged window: read while recording, seek by time, zoom global cells and rewind",async t=>{
  const env=lab(t),{begin,out,call,push,story}=env
  const source=await begin(["wide","seconds=184","cells=276"])
  const page=(args={})=>call({action:"sheet",source,...args})
  assert.equal(out.at(-1).durationMs,184000);assert.equal(out.at(-1).cellLimit,276)
  await assert.rejects(page(),/就绪/)
  const pull=async(p,expectedPage,cell=0)=>{
    await new Promise(setImmediate)
    const req=out.at(-1);assert.equal(req.page,expectedPage);assert.equal(req.cell,cell)
    push({...req,kind:"story-image",encoded:Buffer.from(cell?[255,216,255,217]:[137,80,78,71]).toString("base64")})
    return p
  }
  sendPage(env,source,1)
  assert.equal((await pull(page(),1)).complete,false)
  for(let i=2;i<=23;i++)sendPage(env,source,i)
  assert.equal((await call({action:"index",source})).nextPage,21)
  const end=await call({action:"index",source,atMs:160000});assert.equal(end.entries[0].page,21)
  await assert.rejects(call({action:"zoom",source,cell:250}),/sheet/)
  const read=await pull(page({atMs:160000}),21);assert.equal(read.cells[0].cell,241)
  const zoom=await pull(call({action:"zoom",source,cell:250}),21,10)
  assert.equal(zoom.cells[0].cell,250);assert.equal(zoom.cells[0].atMs,166300)
  push({kind:"story-complete",id:7,source,pages:23,expires:now()+59800})
  assert.equal((await page({page:1})).complete,true)
  await assert.rejects(page({page:24}),/超出/)
  await assert.rejects(page({page:2,atMs:8000}),/只传一个/)
  story.drop();await assert.rejects(page(),/分镜/)
})

test("continuous window: finish keeps the last partial page, revocation rejects outstanding images",async t=>{
  const env=lab(t),{begin,out,call,push,story}=env
  const source=await begin(["wide","continuous"])
  assert.equal(out.at(-1).untilFinish,true);assert.equal(out.at(-1).durationMs,0)
  sendPage(env,source,1);story.finish();story.finish()
  assert.equal(out.filter(m=>m.kind==="story-finish").length,1)
  sendPage(env,source,2,{lastMs:8200,endMs:8280,cells:[{cell:13,atMs:8200,readyMs:8210,role:"context"}]})
  push({kind:"story-complete",id:7,source,pages:2,expires:now()+59800})
  assert.equal((await call({action:"list"})).sources[0].cells,13)
  const pending=assert.rejects(call({action:"sheet",source,page:2}),/分镜/)
  await new Promise(setImmediate);push({kind:"cut",id:8});await pending
  assert.equal((await call({action:"list"})).sources.length,0)
})

test("reject stale page origins, non-monotonic cells, forged budgets and wrong image page",async t=>{
  for(const modification of [{offset:1},{page:3},{lastMs:8001},{cellLimit:17},{candidates:2}]){
    const env=lab(t),source=await env.begin(["wide","seconds=16"])
    sendPage(env,source,1,modification);assert.equal((await env.call({action:"list"})).sources.length,0)
  }
  const env=lab(t),source=await env.begin(["wide","continuous"])
  sendPage(env,source,1);const request=assert.rejects(env.call({action:"sheet",source,page:1}),/分镜/)
  await new Promise(setImmediate);env.push({...env.out.at(-1),page:2,kind:"story-image",encoded:"iVBORw0K"})
  await request;assert.equal(env.attachments.count,0)
})
