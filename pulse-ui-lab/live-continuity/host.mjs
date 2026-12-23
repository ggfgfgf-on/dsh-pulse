import {open} from "../authoring/host.mjs"
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import assert from "node:assert/strict"
import {now} from "../../dsh-pulse/authoring/sense/native.js"

const root=await mkdtemp(join(tmpdir(),"pulse23-host-"))
const state={}
const fake=async(mode,push,signal)=>{
  state.mode=mode;state.push=push;state.sent=[]
  const done=Promise.withResolvers();state.done=done
  signal.addEventListener("abort",()=>done.resolve(0),{once:true})
  return {send:m=>state.sent.push(m),finished:done.promise}
}
const host=await open(root,"experimental:clocks","pulse21-test",{openPanel:fake})
const {ctx,agent}=host,signal=AbortSignal.timeout(25000)
const command=async rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
const sense=args=>ctx.tools.get("pulse_sense",agent).execute(args,{agent,signal})
const pcm=Buffer.alloc(16000);for(let i=0;i<8000;i++)pcm.writeInt16LE(Math.round(3500*Math.sin(i*Math.PI/24)),2*i)
const clip={atMs:0,origin:"app",pcm16:pcm.toString("base64")}
const evidence={}
try{
  const missing=await command("story inspect");assert.equal(missing.kind,"error");assert.match(missing.text,/discover precise.*story inspect/)
  const liveMissing=await command("follow 130,333,280,555");assert.equal(liveMissing.kind,"error");assert.match(liveMissing.text,/uniform precise/)
  const followTool=ctx.tools.get("pulse_follow",agent);const follow=args=>followTool.execute(args,{agent,signal:AbortSignal.timeout(3000)})
  assert.equal((await follow({})).status,"inactive");await assert.rejects(follow({action:"start"}))
  const unavailable=await command("story motion api nonexistent");assert.equal(unavailable.kind,"error");assert.match(unavailable.text,/motion/)
  const catalog=await sense({action:"list"})
  assert.equal(catalog.clocks.length,4);assert.deepEqual(catalog.liveAdvisors.map(r=>r.policy),["periodic","event","auto","discover"])
  assert.equal(catalog.liveAdvisors[2].hintTiming,"replay-only")
  assert.ok(catalog.liveAdvisors.every(r=>r.available));assert.deepEqual(catalog.sources,[])
  assert.equal((await command("open")).kind,"success")
  for(const name of ["periodic precise","event precise","auto cell=10 precise","discover precise"]){
    const switchResult=await command(name);assert.equal(switchResult.kind,"error")
    assert.ok(switchResult.text.includes("/pulse close")&&switchResult.text.includes("/pulse "+name))
  }
  await command("close");await state.done.promise;await Promise.resolve()
  for(const invalid of ["auto cell=0","auto cell=17","auto cell=5 cell=12","auto precise cell=1"])assert.equal((await command(invalid)).kind,"error")
  for(const policy of ["periodic","event","auto"]){
    const started=await command(policy==="auto"?"auto cell=10 precise":policy+" precise");assert.equal(started.kind,"success",started.text)
    if(policy==="auto"){
      assert.match(started.text,/第 10 格/);assert.equal((await command("auto cell=2 precise")).kind,"error")
      assert.match((await command("stats")).text,/^自动采样.*仅预览所选窗口/)
      await state.push({kind:"state",mode:"window",stage:"preview",mic:false,binding:{pid:9981,birth:11}})
      assert.match((await command("status")).text,/^自动采样.*第 10 格.*pulse stats/)
    }
    assert.match(started.text,/仅预览所选窗口.*pulse stats/)
    assert.equal(state.mode,"--dsh-precise");assert.equal((await command("duplex")).kind,"error")
    const grid=Array(16).fill(.122),t=now()
    await state.push({kind:"cut",id:1});await state.push({kind:"observe",id:1,seq:1,acquired:t-2,sent:t,workMs:2,grid,precise:true})
    const packets=state.sent.filter(s=>s.kind==="period");assert.equal(packets.length,1)
    assert.deepEqual(Object.keys(packets[0]).sort(),["id","interval","kind","seq"])
    const message=(await command("stats")).text;assert.match(message,policy==="auto"?/第 10 格.*累计建议 1.*固定 1/:/本面板累计建议 1.*非回退建议/)
    const replay=await sense({action:"replay",policy,input:{frames:[{atMs:0,vision:grid},{atMs:80,vision:grid.map(v=>v+.2)}]}})
    assert.equal(replay.sampling.policy,policy)
    await command("stop");await command("close");await state.done.promise;await Promise.resolve()
    evidence[policy]={command:started.text,stats:message,interval:packets[0].interval,source:replay.source}
  }
  const started=await command("discover precise");assert.equal(started.kind,"success");assert.match(started.text,/自动找格.*pulse stats/)
  const unbound=await command("story inspect");assert.equal(unbound.kind,"error");assert.match(unbound.text,/story inspect/);assert.doesNotMatch(unbound.text,/track detail/)
  const noMotion=await command("story motion");assert.equal(noMotion.kind,"error");assert.match(noMotion.text,/motion/)
  const noPreview=await command("follow uia 130,333,280,555");assert.equal(noPreview.kind,"error");assert.match(noPreview.text,/预览/)
  const badArea=await command("follow 450,200,200,600");assert.equal(badArea.kind,"error");assert.match(badArea.text,/千分/)
  evidence.live={missing:liveMissing.text,noPreview:noPreview.text,invalid:badArea.text,noAuthority:true}
  evidence.motion={unavailable:unavailable.text,unbound:noMotion.text}
  assert.equal((await command("auto precise")).kind,"error");assert.equal((await command("discover cell=8")).kind,"error")
  const targetFrames=[]
  for(let j=0;j<18;j++){
    const atMs=80*j,p=atMs%193/193,vision=Array(16).fill(.12)
    for(let n=0;n<4;n++)vision[n]+=.42*Math.min(1,Math.max(0,p*4-n))
    vision[15]=p<.3 ? .62 : .22;targetFrames.push({atMs,vision})
  }
  const example=await sense({action:"replay",policy:"discover",input:{frames:targetFrames}})
  assert.equal(example.sampling.cell,16);assert.equal(example.sampling.route,"periodic")
  await assert.rejects(sense({action:"replay",policy:"discover",input:{frames:targetFrames,cell:9}}))
  await assert.rejects(sense({action:"replay",policy:"discover",input:{frames:[{atMs:0,text:"ignored"}]}}))
  const pre=(await command("stats")).text;assert.match(pre,/自动找格.*预览/)
  await state.push({kind:"state",mode:"window",stage:"preview",mic:false,binding:{pid:9981,birth:11}})
  const status=(await command("status")).text;assert.match(status,/自动找格.*pulse stats/)
  const stages={}
  for(const [stage,pattern] of [["timer-fallback",/普通预览/],["review",/等待核对/],["expired",/过期/],["error",/出错/],["stopped",/仍在预览/]]){
    await state.push({kind:"state",mode:"window",stage,mic:false,binding:{pid:9981,birth:11}})
    stages[stage]=(await command("status")).text;assert.match(stages[stage],pattern)
  }
  evidence.discover={missing:missing.text,unbound:unbound.text,command:started.text,pre,status,replay:example.sampling,stages}
  await command("close");await state.done.promise;await Promise.resolve()
  const grid=Array(16).fill(.14),changed=grid.slice();changed[9]+=.106
  const frames=[{atMs:0,vision:grid},{atMs:55,text:"changed"},{atMs:80,vision:changed}]
  const target=await sense({action:"replay",policy:"auto",input:{cell:10,frames}})
  const away=await sense({action:"replay",policy:"auto",input:{cell:3,frames}})
  assert.equal(target.sampling.route,"event");assert.equal(away.sampling.route,"fixed")
  assert.equal((await sense({action:"replay",policy:"auto",input:{frames}})).sampling.route,"event")
  await assert.rejects(sense({action:"replay",policy:"event",input:{cell:10,frames}}))
  await assert.rejects(sense({action:"replay",policy:"auto",input:{cell:21,frames}}))
  await assert.rejects(sense({action:"replay",policy:"auto",input:{cell:10,frames:[{atMs:0,text:"new"}]}}),/vision/)
  await assert.rejects(sense({action:"replay",policy:"auto",channels:["text"],input:{cell:10,frames}}),/vision/)
  evidence.focus={target:target.sampling.interval,unrelated:away.sampling.interval,cells:16}
  await assert.rejects(sense({action:"sample",input:{voiceHint:true}}))
  await assert.rejects(sense({action:"replay",input:{voiceHint:true,frames:[clip]}}),/tags/)
  const plain=await sense({action:"replay",input:{frames:[clip]},tags:true})
  const rich=await sense({action:"replay",input:{frames:[clip],voiceHint:true},tags:true})
  assert.equal(plain.tags.voiceHint,undefined);assert.equal(rich.tags.voiceHint.command,false)
  assert.equal(rich.tags.voiceHint.scope,"clip")
  const {voiceHint:extra,...preserved}=rich.tags
  assert.equal(extra.enhanced,undefined)
  await assert.rejects(sense({action:"replay",tags:true,input:{frames:[clip],enhance:true}}),/voiceHint/)
  await assert.rejects(sense({action:"sample",input:{enhance:true}}))
  const enhanced=await sense({action:"replay",input:{frames:[clip],voiceHint:true,enhance:true},tags:true})
  await assert.rejects(sense({action:"sample",input:{vad:true}}))
  await assert.rejects(sense({action:"replay",input:{frames:[clip],vad:true},tags:true}),/voiceHint/)
  await assert.rejects(sense({action:"sample",input:{steady:true}}))
  await assert.rejects(sense({action:"replay",input:{frames:[clip],voiceHint:true,steady:true},tags:true}),/vad/)
  const combined=await sense({action:"replay",input:{frames:[clip],vad:true,voiceHint:true},tags:true})
  const {vad,...remainder}=combined.tags.voiceHint;assert.deepEqual(remainder,extra)
  assert.equal(vad.verified,false);assert.equal(vad.command,false);assert.ok(vad.available)
  const {enhanced:opt,comparison,...unchanged}=enhanced.tags.voiceHint;assert.deepEqual(unchanged,extra)
  assert.equal(opt.command,false);assert.equal(opt.verified,false);assert.equal(opt.sufficient,true)
  assert.equal(comparison,"both-negative")
  const tiny={...clip,pcm16:pcm.subarray(0,3200).toString("base64")}
  const short=await sense({action:"replay",input:{frames:[tiny],voiceHint:true,enhance:true},tags:true})
  assert.equal(short.tags.voiceHint.comparison,"insufficient")
  const brief=await sense({action:"replay",input:{frames:[tiny],vad:true,voiceHint:true},tags:true})
  const low=await sense({action:"replay",input:{frames:[tiny],voiceHint:true,vad:true,steady:true},tags:true})
  assert.equal(low.tags.voiceHint.steady.sufficient,false);assert.deepEqual(low.tags.voiceHint.steady.segments,[])
  assert.equal(low.tags.voiceHint.steady.verified,false);evidence.background={shortWithheld:true,command:low.tags.voiceHint.steady.command}
  assert.equal(brief.tags.voiceHint.vad.sufficient,false);evidence.vad={available:vad.available,short:false,command:vad.command,verified:vad.verified}
  assert.ok(!JSON.stringify(enhanced).includes(clip.pcm16.slice(0,80)))
  assert.equal(extra.activity.command,false);assert.equal(extra.activity.verified,false)
  assert.equal(extra.activity.scope,"clip");assert.ok(Array.isArray(extra.activity.segments))
  assert.deepEqual(extra.activity.refined,[]);assert.equal(extra.activity.speechCandidate,false)
  assert.deepEqual(preserved,plain.tags)
  assert.ok(!JSON.stringify(rich).includes(clip.pcm16.slice(0,80)))
  evidence.voice={optional:true,enhanced:comparison,short:short.tags.voiceHint.comparison,activityScope:extra.activity.scope,negativeClipIntervals:extra.activity.segments.length,currentLabelPreserved:true,command:false,rawReturned:false}
  assert.equal((await host.call({action:"list"})).total,0)
  console.log(evidence)
  if(process.argv[2]==="record")await writeFile("host-final.json",JSON.stringify(evidence,null,2),{flag:"wx"})
  else assert.deepEqual(JSON.parse(await readFile("host-final.json")),evidence)
}finally{pcm.fill(0);await host.close();await rm(root,{recursive:true,force:true,maxRetries:3})}
