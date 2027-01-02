import test from "node:test"
import assert from "node:assert/strict"
import {LiveFollow,followTool} from "../authoring/live-follow.js"
import {now} from "../authoring/sense/native.js"
import {PanelBus} from "../authoring/sense/live.js"
import {randomUUID} from "node:crypto"

function lab(t){
  const actor={id:"fixture"},workspace={root:"lab:A"},bus=new PanelBus(),life=new AbortController(),out=[]
  const session={agent:actor,bus,life,app:{send:m=>out.push(m)}}
  bus.event({kind:"cut",id:7});bus.event({kind:"state",mode:"window",stage:"preview",binding:{pid:9,birth:"101"}})
  const live=session.follow=new LiveFollow({get:()=>({scopeOf:async sessionId=>({sessionId,workspaceRoot:workspace.root})})},session)
  const tool=followTool(a=>a===actor?session:null),signal=AbortSignal.timeout(5000)
  const call=(input={},agent=actor)=>tool.execute(input,{agent,signal})
  const inject=msg=>{bus.event(msg);live.event(msg)}
  function seed(){
    const entry=live.current={id:7,pid:9,birth:"101",region:[100,220,300,420],uia:true,root:workspace.root,
      source:randomUUID(),started:Promise.withResolvers(),sent:true,done:false,origin:now()-120,received:0,processed:1,
      segments:1,paused:0,skipped:0,last:-1,child:{kill(){},stdin:{write(){}}},
      latest:{status:"following",reason:"match",region:[115,235,315,435],acquired:now()-12}}
    entry.started.promise.catch(()=>{});return entry
  }
  t.after(()=>live.close());return {live,out,call,workspace,seed,inject,signal,actor}
}

test("model can query but never start, supply pixels, switch a window or claim identity",async t=>{
  const {call,out,actor,seed}=lab(t);assert.equal((await call()).status,"inactive")
  for(const extra of [{action:"start"},{uia:true},{window:1},{jpeg:"/9j/"},{region:[1,2,3,4]},[]])await assert.rejects(call(extra))
  seed();assert.equal((await call({},{...actor})).status,"inactive")
  const value=await call();assert.equal(value.identityVerified,false);assert.equal(value.actionable,false)
  assert.ok(value.region);assert.equal(out.length,0)
})

test("fast statistics distinguish visible observations, feedback and the end of a time lease",async t=>{
  const {live,seed,call,out}=lab(t);const e=seed()
  Object.assign(e,{hz:30,seconds:4,limit:120,duration:4000,terms:[{}],processed:120,visible:0,visual:true,uia:false,origin:now()-3994,newest:e.latest.acquired,tracks:[{slot:1,visible:91,withheld:29}]})
  live.finish(e,"end","budget");assert.match(live.summary(),/帧预算用完.*反馈 120\/120.*可见 91/)
  const q=await call();assert.equal(q.feedbackHz,30);assert.ok(!q.canRecheck);assert.deepEqual(q.targets,[])
  assert.match(out.at(-1).text,/恢复常规预览/)
})

test("source revocation keeps only a redacted final statistics receipt",async t=>{
  const {live,seed,call}=lab(t),entry=seed()
  entry.processed=4;entry.skipped=2;entry.records={counts:{matched:3,missing:1,ambiguous:0,stale:0,changed:0},close(){}}
  live.finish(entry,"association");live.current=null
  const text=await live.checkedSummary()
  assert.match(text,/上次观察已结束/);assert.match(text,/同窗记录相符 3 帧/);assert.match(text,/证据不足 1/)
  assert.doesNotMatch(text,/item|card|binding|generation|source|internal-example/)
  assert.equal((await call()).status,"inactive")
})

test("a high-rate request on an ordinary preview never starts a native capture",async t=>{
  const {live,signal,out}=lab(t)
  for(const [cadence,precise] of [["fixed80",false],["adaptive",true],["periodic",true]]){
    Object.assign(live.session,{cadence,precise});await assert.rejects(live.arm("follow fast 蓝色方块 fps=30",signal),/uniform precise/)
  }
  assert.equal(out.length,0)
})

test("stale, suspended and ended observations never return earlier coordinates",async t=>{
  const {live,seed,call}=lab(t);const entry=seed();entry.latest.acquired=now()-201
  assert.equal((await call()).region,null);assert.equal((await call()).status,"stale")
  entry.latest={status:"suspended",reason:"obscured",acquired:now(),region:null}
  assert.equal((await call()).region,null);live.finish(entry,"binding");assert.equal((await call()).status,"stopped")
  assert.equal((await call()).region,null);assert.equal((await call()).reason,"binding")
})

test("a cut or workspace change cancels pending feedback even if an old process replies",async t=>{
  for(const change of ["scope","cut"]){
    const {live,seed,call,workspace,out,inject}=lab(t);const e=seed()
    if(change==="scope")workspace.root="lab:B";else inject({kind:"cut",id:8})
    assert.equal((await call()).status,"inactive")
    live.accept(e,JSON.stringify({status:"following",segment:1,reason:"match",region:e.region,scale:"full"}))
    assert.equal(live.current,null);assert.ok(out.every(m=>m.kind!=="follow-feedback"))
  }
})

test("missing, out-of-order and wrong-mode UIA evidence are never accepted",async t=>{
  for(const changes of [{box:null},{state:"visual"},{ordinal:2},{sent:now()+1000}]){
    const {seed,call,inject}=lab(t);const e=seed()
    inject({kind:"follow-frame",id:e.id,source:e.source,width:480,height:288,ordinal:1,acquired:now()-20,ready:now()-10,
      sent:now()-5,jpeg:"/9j/",state:"same",box:[120,120,320,320],...changes})
    assert.equal((await call()).reason,"protocol");assert.equal((await call()).region,null)
  }
})

test("no outside region, negative size, arbitrary sender or reused source can change the selection",async t=>{
  const {live,seed,out,signal,inject}=lab(t)
  for(const bad of ["follow 20,0,10,100","follow 1,0,2,1001","follow uia 3,5,3,9","follow screen","follow 10,20,30,40 submit"])
    await assert.rejects(live.arm(bad,signal))
  const e=seed();inject({kind:"follow-error",source:randomUUID(),id:7,reason:"provider"});assert.equal(e.done,false);assert.equal(out.length,0)
})

test("a stream with no frame cannot end as a successful observation",async t=>{
  const {live,seed,call}=lab(t);const e=seed();e.processed=0;e.latest=null;e.origin=now()-530
  assert.match(live.summary(),/首帧/);assert.equal((await call()).status,"noFrame")
  live.finish(e,"end");const status=await call();assert.equal(status.status,"stopped");assert.equal(status.reason,"noFrame")
})

test("the panel summary withholds an old candidate, then reports a stalled stream",async t=>{
  const {live,seed,call}=lab(t);const e=seed();e.latest.acquired=now()-197
  assert.match(live.summary(),/超时/);assert.equal((await call()).region,null)
  e.latest.acquired=now()-280;assert.match(live.summary(),/断流/);assert.equal((await call()).status,"gap")
  live.finish(e,"end");assert.equal((await call()).reason,"gap")
})

test("an old visual result cannot reappear after a newer acquisition, even inside the age limit",async t=>{
  const {live,seed,call,inject,out}=lab(t);const e=seed()
  Object.assign(e,{visual:true,uia:false,newest:e.latest.acquired,duration:12000,limit:144,seconds:12})
  const old=e.newest;e.pending={acquired:old,ordinal:1}
  inject({kind:"follow-replace",source:e.source,id:7,acquired:now()})
  assert.equal((await call()).region,null);assert.match(live.summary(),/暂无位置/)
  live.accept(e,JSON.stringify({status:"following",reason:"match",region:e.region,scale:"small",segment:1,switches:1}))
  assert.equal((await call()).region,null);assert.equal(e.skipped,1);assert.equal(out.length,0)
})

test("a visual reappearance stays provisional and its location expires independently of the summary",async t=>{
  const {live,seed,call,out}=lab(t);const e=seed()
  Object.assign(e,{visual:true,uia:false,newest:now()-4,duration:30000,limit:360,seconds:30})
  for(const [status,reason] of [["candidate","reappeared"],["following","match"]]){
    e.pending={acquired:e.newest,ordinal:2};live.accept(e,JSON.stringify({status,reason,segment:2,switches:2,region:e.region,scale:"full"}))
    const value=await call();assert.equal(value.appearanceOnly,true);assert.ok(!value.identityVerified&&!value.actionable)
    assert.match(out.at(-1).text,/外观候选.*未确认/);assert.match(live.summary(),/候选/)
  }
  e.newest=e.latest.acquired=now()-125;assert.equal((await call()).region,null)
  live.finish(e,"timeout");const v=await call();assert.equal(v.switches,2);assert.equal(v.region,null)
})

test("a dragged selection expires or is cleared by a cut, even for the same PID",async t=>{
  const {live,inject,signal}=lab(t)
  inject({kind:"follow-selection",id:7,pickId:3,region:[130,330,230,530]});live.selection.expires=now()-1
  await assert.rejects(live.arm("follow visual",signal),/拖框/)
  inject({kind:"follow-selection",id:7,pickId:4,region:[130,330,230,530]});inject({kind:"cut",id:8})
  await assert.rejects(live.arm("follow visual",signal),/仅预览所选窗口/)
  inject({kind:"state",mode:"window",stage:"preview",binding:{pid:9,birth:"101"}})
  await assert.rejects(live.arm("follow visual",signal),/拖框/)
  for(const raw of ["follow visual 130,333,300,500 seconds=86401","follow recover 130,333,300,500 seconds=301 segment=301","follow recover 130,333,300,500 seconds=12 segment=15","follow uia 130,333,300,500 segment=4","follow uia 130,333,300,500 seconds=5","follow visual uia","follow visual 1,0,1002,30"])
    await assert.rejects(live.arm(raw,signal))
})

test("find accepts constrained Chinese descriptors and fails closed on unknown intent",async()=>{
  const {parseFind}=await import("../authoring/find.js")
  const v=parseFind("follow find 最左边的红色圆形、蓝色方块右边的绿色圆形、文字“保存和关闭” seconds=30")
  assert.equal(v.terms.length,3);assert.equal(v.seconds,30);assert.equal(v.terms[0].extreme,"left")
  assert.equal(v.terms[1].anchor.shape,"square");assert.equal(v.terms[1].side,"right");assert.equal(v.terms[2].text,"保存和关闭")
  assert.equal(parseFind("follow find 红、绿、蓝、紫、粉、青、橙、黄").terms.length,8)
  for(const raw of ["find","find 蓝色、蓝色","find 文字“保存”、“关闭”","find 左右的红色","find 红色 点击","find 红、绿、蓝、紫、粉、青、橙、黄、红色圆形","find 且","find 红色 seconds=61","again seconds=1"])assert.throws(()=>parseFind("follow "+raw))
})

test("numbered targets cannot survive a new preview, cross agents or enter old single-region callers",async t=>{
  const {live,call,seed,out,inject,actor}=lab(t),e=seed()
  Object.assign(e,{terms:[{},{}],uia:false,visual:true,seconds:4,duration:4000,limit:48,newest:now()-1})
  const data={status:"following",reason:"match",targets:[{slot:1,segment:1,state:"following",region:e.region},{slot:2,segment:1,state:"ambiguous",region:null}]}
  e.pending={acquired:e.newest,ordinal:1};live.accept(e,JSON.stringify(data))
  const v=await call();assert.equal(v.region,null);assert.equal(v.targets[1].region,null);assert.equal(v.targets.length,2)
  assert.match(out.at(-1).text,/2 号.*冲突/);v.targets[0].region[0]=900;assert.notEqual((await call()).targets[0].region[0],900)
  assert.equal((await call({},{...actor})).status,"inactive")
  inject({kind:"follow-replace",id:7,source:e.source,acquired:now()});assert.deepEqual((await call()).targets,[])
  e.pending={acquired:e.newest,ordinal:2};data.targets[1].region=e.region;live.accept(e,JSON.stringify(data))
  assert.equal((await call()).reason,"protocol");assert.deepEqual((await call()).targets,[])
})

test("recheck requires a current, complete, unexpired observation in the very same workspace",async t=>{
  const {live,signal,inject,seed,workspace}=lab(t)
  for(const reason of ["expired","cross","cut","occluded"]){
    const e=seed();Object.assign(e,{terms:[{}],memo:"Zm9v",visible:reason==="occluded"?0:1,newest:e.latest.acquired,visual:true,uia:false,again:false})
    live.finish(e,"end");if(reason==="expired")e.recallUntil=now()-1
    if(reason==="cross")workspace.root="lab:B"
    if(reason==="cut")inject({kind:"cut",id:8})
    await assert.rejects(live.arm("follow again",signal));live.drop();workspace.root="lab:A"
    if(reason==="cut"){inject({kind:"cut",id:7});inject({kind:"state",mode:"window",stage:"preview",binding:{pid:9,birth:"101"}})}
  }
})

test("a fully recovered group reports candidate, carries no coordinates into its summary, and expires",async t=>{
  const {live,call,seed,out}=lab(t),e=seed()
  Object.assign(e,{terms:[{}],uia:false,visual:true,seconds:4,duration:4000,limit:48,newest:now()-2,processed:0})
  for(const [i,state] of ["following","missing","confirming","candidate","candidate"].entries()){
    e.pending={acquired:e.newest,ordinal:i+1}
    const region=["candidate","following"].includes(state)?e.region:null
    live.accept(e,JSON.stringify({status:region?"following":"searching",reason:region?"match":"uncertain",targets:[{slot:1,segment:i>=3?2:1,state,region}],...(i===0?{memory:"Zm9v"}:{})}))
  }
  assert.equal((await call()).status,"candidate");assert.match(out.at(-1).text,/1 号候选/)
  live.finish(e,"end");const v=await call();assert.equal(v.canRecheck,true);assert.deepEqual(v.targets,[])
  assert.deepEqual(v.summary,[{slot:1,segment:2,lastState:"candidate",visible:3,withheld:2,recoveries:1}])
  assert.ok(out.at(-1).recallUntil>now());e.recallUntil=now()-1;assert.equal((await call()).canRecheck,false)
  assert.doesNotMatch(live.summary(),/follow again/)
})

test("missing text, ambiguous text and failed OCR are distinct; late recognition cannot re-arm a cut",async t=>{
  const {live,seed,call,inject,out}=lab(t)
  for(const [hits,reason] of [[[],"textMissing"],[[[1,2,3,4],[5,6,7,8]],"textTwin"],[null,"ocr"]]){
    const e=seed();Object.assign(e,{terms:[{text:"原文"}],phrase:"原文",visual:true,uia:false,ocr:{read:async()=>hits}})
    await live.locatePhrase(e,{});assert.equal((await call()).reason,reason);assert.doesNotMatch(out.at(-1).text,/原文|补充方位/);live.drop()
  }
  const late=Promise.withResolvers(),e=seed();e.ocr={read:()=>late.promise};const task=live.locatePhrase(e,{})
  inject({kind:"cut",id:8});late.resolve([[1,2,3,4]]);await task;assert.ok(!e.seed);assert.equal((await call()).status,"inactive")
})

test("high cadence needs an explicit native request and an unambiguous color for every slot",async t=>{
  const {parseFast}=await import("../authoring/find.js")
  const {live,signal,out}=lab(t)
  const q=parseFast("follow fast 蓝色方块、红色圆形 seconds=12 fps=60")
  assert.deepEqual([q.hz,q.seconds,q.terms.length],[60,12,2]);assert.equal(parseFast("follow find 红色"),null)
  const d=parseFast("follow fast 红色");assert.deepEqual([d.hz,d.seconds],[30,4])
  for(const v of ["","蓝色 fps=0","红色 fps=60 fps=12","红色 seconds=13","红色 seconds=2","红色 fps=120","文字“保存”","最左边的红色圆形","蓝色方块右边的红色","蓝色、蓝色圆形","红色 uia"])
    assert.throws(()=>parseFast("follow fast "+v))
  await assert.rejects(live.arm("follow fast 红色",signal),/uniform precise/);assert.equal(out.length,0)
})

test("native results observe budget, new acquisition, strict message type and stop",async t=>{
  const {live,call,inject,out,seed}=lab(t)
  function native(){const e=seed();Object.assign(e,{terms:[{}],uia:false,visual:true,hz:60,seconds:4,duration:4000,limit:240,processed:0,newest:now()-3,latest:null});return e}
  function packet(e){return {kind:"follow-colors",id:e.id,source:e.source,acquired:e.newest,ready:e.newest+1,sent:e.newest+2,ordinal:1,
    result:{status:"following",reason:"match",targets:[{slot:1,region:e.region,segment:1,state:"following"}]}}}
  const e=native();const p=packet(e);inject(p);const v=await call();assert.equal(v.mode,"fast");assert.equal(v.budget,240);assert.equal(v.targets.length,1)
  assert.ok(!v.identityVerified&&!v.actionable&&!v.canRecheck);inject({kind:"follow-replace",source:e.source,id:7,acquired:now()});assert.deepEqual((await call()).targets,[])
  inject({...p,ordinal:2,acquired:p.acquired+.1});assert.equal(e.skipped,1);live.drop();inject(p);assert.equal((await call()).status,"inactive")
  for(const change of [{ordinal:241},{jpeg:"must not accept"},{ready:Infinity},{kind:"follow-frame"}]){
    const a=native();inject({...packet(a),...change});assert.equal((await call()).reason,"protocol");live.drop()
  }
  const a=native();a.origin=now()-200;a.newest=now()-121;inject(packet(a));assert.equal((await call()).reason,"stale");assert.equal(out.filter(x=>x.kind==="follow-feedback").length,1)
})

test("cut and workspace change cannot leave a fast slot or old result in a new preview",async t=>{
  const {live,call,seed,workspace,inject}=lab(t);const e=seed()
  Object.assign(e,{hz:30,visual:true,uia:false,terms:[{}],duration:4000,limit:120});workspace.root="different"
  assert.equal((await call()).status,"inactive");assert.equal(live.current,null)
  inject({kind:"cut",id:9});assert.equal((await call()).status,"inactive")
})

test("auto is explicit, supports one minute and cannot expand a fixed authorization",async t=>{
  const {parseFast}=await import("../authoring/find.js")
  const v=parseFast("follow fast 红色圆形、绿色方块 fps=auto seconds=60")
  assert.equal(v.hz,60);assert.equal(v.adaptive,true);assert.equal(v.seconds,60)
  assert.equal(parseFast("follow fast 绿色方块").adaptive,false)
  for(const op of ["红色 fps=60 seconds=60","红色 fps=auto seconds=61","红色 seconds=auto","红色 fps=auto fps=30","红色 fps=60 fps=auto","红色 fps=auto fps=auto","红色、红色圆形 fps=auto","文字“确认” fps=auto"])assert.throws(()=>parseFast("follow fast "+op))
})

test("live pacing is scoped to the observation, keeps summary counters and rejects forged rate changes",async t=>{
  const {live,seed,call,inject}=lab(t)
  function fresh(auto=true){const e=seed();Object.assign(e,{terms:[{}],visual:true,uia:false,adaptive:auto,hz:60,limit:auto?3600:720,seconds:auto?60:12,
    counts:{15:0,30:0,60:0},switchCount:0,limited:0,processed:0,latest:null,newest:now()-10,received:0});return e}
  function packet(e,policy){return {kind:"follow-colors",source:e.source,id:e.id,ordinal:e.received+1,acquired:e.newest,ready:e.newest+.1,sent:e.newest+.2,
    ...(policy?{policy}:{}),result:{status:"following",reason:"match",targets:[{slot:1,state:"following",segment:1,region:e.region}]}}}
  const e=fresh();e.received=720
  for(const [rate,reason]of [[15,"idle"],[60,"motion"],[30,"load"]]){e.newest+=1;inject(packet(e,{rate,reason}));const q=await call();assert.equal(q.scheduledHz,rate);assert.equal(q.paceReason,reason);assert.equal(q.budget,3600)}
  const q=await call();assert.deepEqual(q.paceCounts,{15:1,30:1,60:1});assert.equal(q.paceSwitches,2);assert.equal(q.loadLimited,1)
  q.paceCounts[15]=0;assert.equal((await call()).paceCounts[15],1);live.finish(e,"end");const closed=await call();assert.equal(closed.scheduledHz,null);assert.deepEqual(closed.targets,[]);live.drop()
  for(const [adaptive,policy]of [[true,null],[true,{rate:60,reason:"idle"}],[true,{rate:120,reason:"motion"}],[false,{rate:60,reason:"motion"}]]){const bad=fresh(adaptive);inject(packet(bad,policy));assert.equal((await call()).reason,"protocol");live.drop()}
})

test("auto feedback separates a lost target from a change of speed and a load ceiling",async t=>{
  const {live,out,seed,call,inject}=lab(t),e=seed()
  Object.assign(e,{terms:[{}],adaptive:true,hz:60,limit:360,seconds:6,duration:6000,visual:true,uia:false,counts:{15:0,30:0,60:0},
    switchCount:0,limited:0,processed:0,newest:now()-5,latest:null,received:0})
  for(const [rate,reason]of [[60,"motion"],[15,"load"]]){
    e.newest+=1;inject({kind:"follow-colors",id:7,source:e.source,ordinal:e.received+1,acquired:e.newest,ready:e.newest+.1,sent:e.newest+.2,policy:{rate,reason},
      result:{status:"searching",reason:"uncertain",targets:[{slot:1,segment:1,state:"missing",region:null}]}})
    assert.match(out.at(-1).text,/正在重找/);assert.doesNotMatch(out.at(-1).text,/运动/)
    assert.equal((await call()).targets[0].region,null)
  }
  assert.match(out.at(-1).text,/负载限速/);assert.match(live.summary(),/限速建议 1 次.*全程上限 360.*平均反馈计算中/)
})

test("single-track loss reasons and elapsed recheck are historical, not authorization",async t=>{
  const {live,seed,call,signal}=lab(t),e=seed()
  Object.assign(e,{visual:true,uia:false,duration:25000,limit:300,seconds:25})
  const start=now()-75
  for(const [i,reason] of ["match","motion","ambiguous","reappeared"].entries()){
    e.newest=start+20*i;e.pending={acquired:e.newest,ordinal:i+1}
    const region=i===0||i===3?e.region:null
    live.accept(e,JSON.stringify({status:i===0?"following":region?"candidate":"searching",reason,region,scale:"full",segment:i===3?2:1}))
    const result=await call({},undefined,signal)
    if(!region)assert.equal(result.region,null)
    assert.equal(result.identityVerified,false);assert.equal(result.actionable,false)
  }
  const stats=(await call()).observation
  assert.deepEqual([stats.breaks,stats.reacquired,stats.visible,stats.withheld,stats.lastRecoveryMs],[1,1,2,2,40])
  assert.deepEqual(stats.reasons,{motion:1,ambiguous:1})
  live.finish(e,"end");assert.equal((await call()).region,null)
})

test("single-object follow rolls over after the old 3600-frame ceiling within one lease",async t=>{
  const {live,seed,inject,call,out}=lab(t),e=seed(),clock=now()
  Object.assign(e,{uia:false,visual:true,recover:true,seconds:900,duration:900000,limit:10800,
    received:3600,processed:3600,origin:clock-300020,last:299920,newest:clock-4,scopeAt:clock-90,
    intervals:{seconds:900,span:300,total:3,index:1,recent:[],visible:3590,withheld:10}})
  e.latest.acquired=clock-100
  const frame={kind:"follow-frame",id:e.id,source:e.source,ordinal:3601,acquired:clock-4,ready:clock-3,sent:clock-2,
    width:240,height:120,state:"visual",box:null,jpeg:"/9j/"}
  inject(frame)
  assert.equal(e.pending.ordinal,3601)
  live.accept(e,JSON.stringify({status:"candidate",reason:"candidateOnly",segment:2,renewals:4,rejected:2,region:e.region,scale:"full"}))
  const view=await call()
  assert.deepEqual([view.observation.renewals,view.observation.rejected],[4,2])
  assert.equal(view.intervals.index,2);assert.equal(view.intervals.visible,1)
  assert.deepEqual(view.intervals.recent,[{index:1,visible:3590,withheld:10}])
  assert.equal(view.identityVerified,false);assert.equal(view.actionable,false)
  assert.equal(out.filter(m=>m.kind==="follow-start").length,0)
  inject({kind:"cut",id:8});inject({...frame,ordinal:3602})
  assert.equal((await call()).status,"inactive")
})

test("stale scope blocks a time slice and user stop always wins",async t=>{
  const {live,seed,inject,call}=lab(t),e=seed(),clock=now()
  Object.assign(e,{uia:false,visual:true,seconds:120,duration:120000,limit:1440,origin:clock-60020,
    last:59920,newest:clock-4,scopeAt:clock-650,intervals:{seconds:120,span:60,total:2,index:1,recent:[],visible:5,withheld:0}})
  const frame={kind:"follow-frame",id:e.id,source:e.source,ordinal:1,acquired:clock-4,ready:clock-3,sent:clock-2,
    width:240,height:120,state:"visual",box:null,jpeg:"/9j/"}
  inject(frame);assert.equal(e.done,true);assert.equal(e.reason,"gap")
  assert.equal((await call()).region,null)
  live.drop();inject(frame);assert.equal((await call()).status,"inactive")
})

test("single visual follow keeps bounded history, and fails if an entire slice is skipped",async()=>{
  const {followIntervals,nextInterval}=await import("../authoring/follow-intervals.js")
  const h=followIntervals([null,"recover",null,"86400","30"])
  const e={intervals:h,origin:0,latest:{}}
  for(let n=1;n<=20;n++){
    const at=30000*n;e.scopeAt=at-100;e.latest.acquired=at-80
    assert.ok(nextInterval(e,at))
  }
  assert.equal(h.recent.length,12);assert.equal(h.index,21)
  assert.equal(nextInterval(e,660000),false)
})
