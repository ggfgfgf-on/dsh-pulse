import test from "node:test"
import {strict as assert} from "node:assert"
import {parseTracks,VisualTracks,RecoveryTracks,trackFrame} from "../authoring/visual-tracks.js"
import {parseFast} from "../authoring/find.js"
import {LiveFollow,followTool} from "../authoring/live-follow.js"
import {now} from "../authoring/sense/native.js"

const blob=(x,s="4",y=260)=>({box:[x-30,y-30,x+30,y+30],shade:s.repeat(64)})
const run=(t,ms,...items)=>t.step(ms,items).targets
const a=x=>blob(x,"3"),b=x=>blob(x,"a")

test("a new singleton waits for another measurement, rejects competition and cannot inherit a group identity",()=>{
  assert.throws(()=>new VisualTracks(1));assert.throws(()=>new RecoveryTracks(1))
  const t=new VisualTracks(1,"candidate")
  assert.equal(run(t,0,a(260))[0].region,null)
  assert.equal(run(t,5,a(261))[0].region,null)
  const sample=run(t,42,a(262))[0]
  assert.equal(sample.state,"candidate");assert.deepEqual(sample.region,a(262).box)
  assert.equal(run(t,90,a(262),a(510))[0].region,null)
  assert.equal(run(t,130,a(262))[0].region,null)
  assert.equal(run(t,180,a(262))[0].segment,2)
  assert.equal(t.step(500,[a(260)]).reason,"gap")
  t.reset();assert.equal(run(t,600,a(260))[0].region,null)
  assert.equal(run(t,650,b(260))[0].region,null)
})

test("tracking requires an explicit short, same-hue opt-in; fast remains distinct",()=>{
  assert.equal(parseTracks("follow tracks 红色方块 count=3").terms.length,3)
  assert.equal(parseTracks("follow tracks 蓝色圆形 count=4 fps=60 seconds=12").hz,60)
  assert.equal(parseTracks("follow tracks 蓝色圆形 count=8").terms.length,8)
  for(const bad of ["红色方块","红色方块 count=1","蓝色圆形 count=9","蓝色方块 count=3 fps=auto","红色方块 count=2 seconds=13","红色方块 count=3 api a","红色方块 count=2\n"])assert.throws(()=>parseTracks("follow tracks "+bad))
  assert.throws(()=>parseFast("follow fast 红色圆形、红色方块"));assert.equal(parseTracks("follow fast 蓝色方块"),null)
})

test("initial slot order ignores detection order; texture guards crossing without drawing into a gap",()=>{
  const t=new VisualTracks(2)
  for(let i=0;i<6;i++)assert.deepEqual(run(t,i*40,b(650-24*i),a(350+24*i)).map(x=>x.region?.[0]),[320+24*i,620-24*i])
  for(const time of [240,280,320])assert.ok(run(t,time).every(v=>!v.region))
  assert.ok(run(t,360,b(434),a(566)).every(v=>v.state==="confirming"&&!v.region))
  const after=run(t,400,a(590),b(410));assert.deepEqual(after.map(v=>v.region[0]),[560,380]);assert.ok(after.every(v=>v.state==="candidate"&&v.segment===2))
})

test("same appearance through a joint occlusion cannot be resolved by velocity alone",()=>{
  const t=new VisualTracks(2);for(let i=0;i<6;i++)run(t,i*40,a(350+24*i),a(650-24*i))
  for(let time=240;time<=520;time+=40)assert.ok(run(t,time,...(time<=320?[]:[a(500-(time-240)*.5),a(500+(time-240)*.5)])).every(v=>!v.region))
  assert.ok(t.stats.ambiguous>0)
})

test("long occlusion expires only the missing slot and never publishes extrapolations",()=>{
  const t=new VisualTracks(2);run(t,0,a(200),b(740))
  for(let ms=50;ms<=500;ms+=50){const row=run(t,ms,b(740));assert.equal(row[0].region,null);assert.ok(row[1].region)}
  for(const ms of [540,570])assert.equal(run(t,ms,a(200),b(740))[0].state,"expired")
})

test("ambiguity is local to a competing slot and a pending restart requires fresh evidence",()=>{
  const t=new VisualTracks(2);run(t,0,a(220),b(750));const conflict=run(t,33,a(217),a(223),b(750))
  assert.equal(conflict[0].state,"ambiguous");assert.ok(conflict[1].region)
  assert.equal(run(t,66,a(222),b(750))[0].region,null);assert.equal(run(t,72,a(223),b(750))[0].region,null)
  assert.equal(run(t,85,a(225),b(750))[0].segment,2)
})

test("excess candidates, unknown fields and backwards clocks fail closed",()=>{
  const tracker=new VisualTracks(2);assert.equal(tracker.step(0,[a(120)]).reason,"missing")
  assert.equal(new VisualTracks(2).step(1,[a(150),b(720)],true).status,"stopped")
  const t=new VisualTracks(2);run(t,0,a(150),b(750));assert.equal(t.step(260,[a(150),b(750)]).reason,"gap")
  assert.equal(trackFrame.safeParse({kind:"follow-blobs",ordinal:1,source:"s",id:1,acquired:3,ready:5,sent:7,blobs:[{...a(260),identity:"spoof"}],overflow:false}).success,false)
})

test("a different texture at the same point cannot inherit a slot",()=>{
  const t=new VisualTracks(2);run(t,1,a(120),b(700));for(let ms=35;ms<310;ms+=35){const q=run(t,ms,blob(120,"e"),b(700));assert.ok(!q[0].region);assert.ok(q[1].region)}
})

test("a shared blob never starts a pending restart for one of two differently textured tracks",()=>{
  const t=new VisualTracks(2)
  for(let i=0;i<6;i++)run(t,i*40,a(350+24*i),b(650-24*i))
  for(const [ms,x] of [[240,506],[280,482],[320,458]]){
    const rows=run(t,ms,b(x));assert.ok(rows.every(v=>v.region===null&&v.state!=="confirming"))
  }
  assert.ok(run(t,360,b(434),a(566)).every(v=>v.state==="confirming"))
  assert.ok(run(t,400,b(410),a(590)).every(v=>v.segment===2&&v.region))
})

test("sparse samples cannot resolve identical targets that cross between observations",()=>{
  const narrow=x=>({box:[x-15,235,x+15,285],shade:"6".repeat(64)})
  for(const reversed of [false,true]){
    const t=new VisualTracks(2)
    for(const [ms,positions] of [[0,[381,521]],[33,[401,501]],[66,[]],[165,[421,481]],[198,[401,501]]]){
      const obs=positions.map(narrow);if(reversed&&ms>66)obs.reverse()
      const result=run(t,ms,...obs);if(ms>=66)assert.ok(result.every(c=>!c.region))
    }
  }
})

function replayPanel(t){
  const session={agent:{id:"tracks-test"},life:new AbortController(),cadence:"fixed80",precise:true,
    bus:{epoch:3,binding:{pid:4,birth:"11"}},app:{send:m=>messages.push(m)}}
  const messages=[],ctx={get:()=>({scopeOf:async sessionId=>({sessionId,workspaceRoot:"A"})})}
  const live=session.follow=new LiveFollow(ctx,session),signal=AbortSignal.timeout(2500)
  const status=followTool(a=>a===session.agent?session:null)
  const read=(args={})=>status.execute(args,{agent:session.agent,signal})
  const push=data=>live.event({source:messages[0].source,id:3,...data})
  const frame=(ordinal,blobs,at)=>{push({kind:"follow-replace",acquired:at});push({kind:"follow-blobs",ordinal,acquired:at,ready:at,sent:at,blobs,overflow:false})}
  t.after(()=>live.close());return {live,signal,messages,read,push,frame}
}

test("only a matching first frame resolves the command; no reader, features or old positions escape",async t=>{
  const {live,signal,messages,read,push,frame}=replayPanel(t)
  let opened=false;const start=live.arm("follow tracks 红色方块 count=2",signal).then(v=>{opened=true;return v})
  await new Promise(setImmediate);const origin=now()-60
  assert.equal(messages[0].uia,false);assert.equal(messages[0].tracks,true);assert.equal(messages[0].colors.length,1)
  push({kind:"follow-started",origin});await new Promise(setImmediate);assert.equal(opened,false)
  frame(1,[a(200),b(750)],origin+10);assert.match(await start,/首帧已编号/)
  const result=await read();assert.equal(result.mode,"tracks");assert.equal(result.targets.length,2)
  assert.ok(!result.actionable&&!result.identityVerified);assert.doesNotMatch(JSON.stringify(result),/shade|blobs|pid|birth/)
  await assert.rejects(read({count:3}));push({kind:"follow-replace",acquired:origin+40});assert.deepEqual((await read()).targets,[])
  const ref=live.current.tracker;live.drop();assert.equal(ref.slots.length,0);assert.equal((await read()).status,"inactive")
})

test("mismatched first-frame count cannot announce a track and never sends a box",async t=>{
  const {live,signal,messages,push,frame}=replayPanel(t)
  const start=assert.rejects(live.arm("follow tracks 红色方块 count=3",signal),/count/)
  await new Promise(setImmediate);const origin=now()-15;push({kind:"follow-started",origin});frame(1,[a(300),b(700)],origin+5)
  await start;assert.ok(!messages.some(t=>t.kind==="follow-feedback"));assert.equal(messages.at(-1).reason,"missing")
})
