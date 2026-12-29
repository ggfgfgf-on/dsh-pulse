// Use the actual observation and Python worker with a paced set of offline Edge-rendered JPEGs.
// Only the input panel is a fixture. No desktop, user page, device, or action is accessed.
import {createRequire} from "node:module"
import {setTimeout as wait} from "node:timers/promises"
import {writeFile,mkdir} from "node:fs/promises"
import assert from "node:assert/strict"
import {LiveFollow,followTool} from "../../authoring/live-follow.js"
import {RuleBook,splitRules} from "../../authoring/rules.js"
import {Patterns,sampleTables} from "../../authoring/patterns.js"
import {PanelBus} from "../../authoring/sense/live.js"
import {now} from "../../authoring/sense/native.js"

const smoke=process.argv.includes("--smoke"),seconds=smoke?15:300,hz=12
assert.ok(!smoke||!process.argv.includes("--record"))
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PULSE_BENCH_PLAYWRIGHT||"playwright-core")
const browser=await chromium.launch({channel:"msedge",headless:true}),version=browser.version()
let material
try{
  const page=await browser.newPage({offline:true,viewport:{width:320,height:320}})
  material=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");canvas.width=canvas.height=160
    const c=canvas.getContext("2d"),frames=[];let seed=1602463
    const icons=[0,1].map(()=>Array.from({length:64},()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>31)?14:1))
    function draw(id,x,y){
      for(const [k,v] of icons[id].entries()){
        c.fillStyle="#"+v.toString(16).repeat(3);c.fillRect(x+(k%8)*4,y+Math.floor(k/8)*4,4,4)
      }
    }
    for(let i=0;i<360;i++){
      c.fillStyle="#606060";c.fillRect(0,0,160,160)
      const phase=i<180?i:359-i,x=16+Math.round(80*phase/179)
      const blank=i>=195&&i<238,hidden=blank||i>=28&&i<80,twin=i>=121&&i<135
      const positions=[[x,24],[112-x,96]]
      if(!hidden)draw(0,...positions[0]);if(!blank)draw(1,...positions[1]);if(twin)draw(0,8,24)
      frames.push({positions,hidden,blank,twin,jpeg:canvas.toDataURL("image/jpeg",.95).split(",")[1]})
    }
    const views=icons.map((icon,i)=>({box:[i?600:100,i?600:150,i?800:300,i?800:350],aspect:10000,chroma:Array(32).fill(0),
      shade:Array.from({length:1024},(_,k)=>icon[Math.floor(k/128)*8+Math.floor((k%32)/4)].toString(16)).join("")}))
    return {views,frames}
  })
}finally{await browser.close()}

const store=()=>{const map=new Map();map.put=(k,v)=>map.set(k,v);return map}
const book=new RuleBook(splitRules(store(),store()),new Patterns(sampleTables(store(),store(),store())))
const root="scene-fixture",agent={id:"scene-test"},bus=new PanelBus(),life=new AbortController()
bus.event({kind:"cut",id:1});bus.event({kind:"state",mode:"window",stage:"preview",binding:{pid:555,birth:"666"}})
const ready=Promise.withResolvers(),done=Promise.withResolvers()
const actual={frames:0,expectedVisible:0,found:0,absent:0,ambiguous:0,wrong:0,leaks:0,early:0,staleReturn:0,relationsDuringLoss:0}
const lastSegment=[0,0],lost=[false,false],latency=[]
let origin,source,feedback=0,firstFrame,finalFrame
function accept(m){
  if(m.kind==="follow-start"){ready.resolve(m);return}
  if(m.kind==="follow-stop"){done.resolve(m.reason);return}
  if(m.kind!=="follow-feedback")return
  feedback=m.ordinal;firstFrame??=feedback;finalFrame=feedback
  const f=material.frames[(m.ordinal-1)%360];actual.frames++;latency.push(now()-m.acquired)
  if((f.hidden||f.twin)&&m.relations?.length)actual.relationsDuringLoss++
  for(const [i,t] of m.targets.entries()){
    const ambiguous=i===0&&f.twin,absent=i===0?f.hidden:f.blank
    if(ambiguous||absent){
      if(absent)actual.absent++;else actual.ambiguous++
      if(t.region)actual.leaks++;lost[i]=true;continue
    }
    actual.expectedVisible++
    if(!t.region)continue
    if(lost[i]&&t.segment<=lastSegment[i])actual.staleReturn++
    const previous=material.frames[(m.ordinal-1+359)%360]
    if(i===0?(previous.hidden||previous.twin):previous.blank)actual.early++
    lost[i]=false;lastSegment[i]=t.segment
    const [l,u,r,b]=t.region,[x,y]=f.positions[i]
    if(Math.hypot((l+r)*.08-x-16,(u+b)*.08-y-16)>4)actual.wrong++;else actual.found++
  }
}
const session={bus,life,agent,app:{send:accept},cadence:"fixed80",precise:true}
const live=new LiveFollow({get:()=>({scopeOf:async id=>({sessionId:id,workspaceRoot:root})})},session)
const read=()=>followTool(()=>({follow:live})).execute({},{agent,signal:AbortSignal.timeout(800)})
let sampled=0
try{
  const keys=[]
  for(const [i,patch] of material.views.entries())keys.push(await book.patternCommand(root,"learn "+["a","b"][i],async()=>({patch,current(){}}),()=>{}))
  const op=`follow scene A=${keys[0]} B=${keys[1]} pace=even seconds=${seconds}`
  await live.prepareScene(AbortSignal.timeout(6000))
  const pin=await book.pin(root,op),begin=live.arm(op,AbortSignal.timeout(6000),pin)
  const setup=await Promise.race([ready.promise,begin.then(()=>{throw Error("no native handshake")})])
  assert.equal(setup.seconds,seconds);assert.ok(setup.scene&&setup.even&&setup.visual&&setup.find&&!setup.uia)
  source=setup.source;origin=now();const post=m=>live.event({...m,id:1,source})
  post({kind:"follow-started",origin})
  for(let i=0;i<seconds*hz&&!live.current.done;i++){
    const due=origin+i*1000/hz,delay=due-now();if(delay>0)await wait(Math.ceil(delay))
    if(live.current.done)break
    const acquired=now(),f=material.frames[i%360]
    post({kind:"follow-replace",acquired})
    post({kind:"follow-frame",ordinal:i+1,acquired,ready:now(),sent:now(),width:160,height:160,state:"visual",box:null,jpeg:f.jpeg})
    if(!i)assert.match(await begin,/已开始观察/)
    if(i%360===0){
      const snapshot=await read();assert.ok(!snapshot.actionable&&!snapshot.identityVerified);sampled++
      console.log(JSON.stringify({second:i/hz,feedback,frames:actual.frames,invalid:actual.leaks+actual.wrong,history:snapshot.scene.windows?.length}))
    }
  }
  const reason=await done.promise,wallMs=Math.round(now()-origin),r=await read()
  const {windows,history}=r.scene;latency.sort((a,b)=>a-b)
  const output={input:"offline Edge JPEG cycle, generated targets, fixture panel",version,seconds,hz,wallMs,status:r.status,reason,endedBy:r.endedBy,
    firstFrame,finalFrame,sampled,skipped:r.skipped,afterLongLoss:history.map(q=>q.afterLongLoss),segments:history.map(q=>q.newSegments),
    events:r.scene.time.history.events.length,positionAtEnd:r.targets.length,retainedRelations:r.scene.relations.length,
    onTimeP95Ms:+latency[Math.ceil(.95*latency.length)-1]?.toFixed(2),actual,windows}
  console.log(JSON.stringify({...output,windows:windows?.length}))
  assert.ok(!r.actionable&&!r.identityVerified&&r.status==="ended"&&reason==="end")
  assert.ok(wallMs>=seconds*1000-150&&wallMs<seconds*1000+500)
  assert.ok(!r.targets.length&&!r.scene.relations.length&&r.scene.time.history.events.length<=64)
  assert.equal(actual.leaks+actual.wrong+actual.early+actual.staleReturn+actual.relationsDuringLoss,0)
  assert.ok(actual.found>=.93*actual.expectedVisible&&actual.frames>=.95*hz*seconds&&actual.frames===r.frames)
  assert.equal(actual.frames*2,actual.expectedVisible+actual.absent+actual.ambiguous)
  if(!smoke){
    assert.equal(windows.length,10);assert.equal(windows.reduce((a,w)=>a+w.frames,0),actual.frames)
    assert.ok(windows.every(w=>w.complete+w.mixed+w.withheld===w.frames&&w.withheld>30&&w.mixed>40))
    assert.ok(history[0].afterLongLoss>=20&&history[1].afterLongLoss>=10)
  }
  if(process.argv.includes("--record")){
    const folder=new URL("../../results/field-63/",import.meta.url);await mkdir(folder,{recursive:true})
    await writeFile(new URL("scene-duration.json",folder),JSON.stringify(output,null,2)+"\n",{flag:"wx"})
  }
}finally{life.abort();await live.close();await book.close()}
