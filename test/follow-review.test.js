import test from "node:test"
import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"
import {FollowReview,parseReview,suggestion} from "../authoring/follow-review.js"
import {Programs} from "../authoring/program.js"

const signal=new AbortController().signal
const picture=Buffer.from([255,216,255,20,5,12]).toString("base64")
const candidates=[{slot:1,column:2,row:1,size:"similar",match:.83}]
async function rig(options="review=hybrid share=events",capabilities=["text"],stream){
  let time=100,valid=true,scope=true,route={provider:"session",model:"chosen"}
  const messages=[],images=[],agent={status:"idle",id:"one",model:{current:()=>route},
    inject:m=>messages.push(["inject",m]),followup:m=>messages.push(["followup",m])}
  const llm={stream,async resolveModelInfo(provider,id){return {provider,id,inputModalities:capabilities}}}
  const ctx={get:key=>({llm,agents:{get:id=>id===agent.id?agent:null},attachments:{async saveImage(input){
    const ref={attachmentId:randomUUID(),name:input.name};images.push(ref);return ref
  }}})[key]}
  const {config}=parseReview("follow recover seconds=120 "+options+" goal=只找原先的蓝色箱子")
  const review=new FollowReview({ctx,agent,config,alive:()=>valid,verify:async()=>scope,clock:()=>time})
  await review.prepare(signal)
  const advance=(by=80)=>{time+=by}
  const step=(region=null,reason="lost",visuals={current:picture,recent:picture,reference:picture})=>{
    advance();const frame={acquired:time},request=review.before(frame)
    const info=request?.event?{event:request.event,images:request.images?visuals:{},candidates}:{}
    review.after({region,reason,status:region?"following":"searching"},{state:"idle",...info},{...frame,review:request})
    return request
  }
  const trigger=()=>{for(let i=0;i<5;i++){const req=step();if(req?.event)return req.event}throw Error("event was not sent")}
  return {review,agent,messages,images,step,trigger,advance,cut(){valid=false},revoke(){scope=false},switch(){route={...route,model:"other"}}}
}

test("ordinary follow is local by default; no implicit permission to send evidence",()=>{
  assert.deepEqual(parseReview("follow recover seconds=5"),{raw:"follow recover seconds=5"})
  for(const bad of ["review=hybrid","review=hybrid share=unknown","review=model share=images via=invalid",
     "review=model share=images via=session via=direct","review=local share=images","review=hybrid share=images audio=raw"]){
    assert.throws(()=>parseReview("follow visual "+bad+" goal=小车"))
  }
  assert.equal(suggestion.safeParse({event:randomUUID(),skill:"click",box:[1,2,3,4]}).success,false)
})

test("active main Agent receives scoped event evidence only; text mode cannot submit coordinates",async()=>{
  const x=await rig("review=hybrid share=images audio=summary")
  x.agent.status="running"
  x.review.hear({usable:true,historical:true,intervals:[{kind:"tone-like",startMs:4,endMs:43,text:"private"}]})
  const event=x.trigger();await x.review.work
  assert.equal(x.images.length,0);assert.equal(x.messages[0][0],"inject")
  const text=x.messages[0][1].content[0].text
  assert.match(text,/tone-like/);assert.ok(!text.includes("private")&&!text.includes("/9j/"))
  assert.equal(x.review.summary().audioSummary,true)
  await assert.rejects(x.review.reply({event,skill:"track",box:[100,100,200,200]}))
  await assert.rejects(x.review.reply({event,skill:"pick",slot:2}))
  const accepted=await x.review.reply({event,skill:"pick",slot:1,plan:{frames:4,ms:2400,onLoss:"reference"}})
  assert.equal(accepted.dispatched,false);assert.equal(accepted.authorized,false)
  await assert.rejects(x.review.reply({event,skill:"wait"}))
  assert.equal(x.step().answer.slot,1);x.advance(5000);assert.equal(x.step(),undefined)
})

test("image session wakes only the owner and new input does not block on a pending decision",async()=>{
  const x=await rig("review=hybrid share=images",["image","text"])
  const id=x.trigger();await x.review.work
  assert.equal(x.messages[0][0],"followup");assert.equal(x.messages.length,1)
  assert.deepEqual(x.images.map(i=>i.name),["pulse-recent.jpg","pulse-reference.jpg","pulse-current.jpg"])
  for(let i=0;i<60;i++)x.step()
  assert.equal(x.messages.length,1);assert.equal(x.review.summary().pending,true)
  await assert.rejects(x.review.reply({event:randomUUID(),skill:"wait"}))
  x.switch();await assert.rejects(x.review.reply({event:id,skill:"scan",box:[1,2,100,200]}))
  assert.deepEqual(x.step(),{cancel:true})
})

test("slow or revoked replies cannot cross a cut, scope, or the event lifetime",async()=>{
  for(const op of ["cut","revoke","stop","timeout"]){
    const x=await rig();const event=x.trigger();await x.review.work
    if(op==="stop")x.review.stop();else if(op==="timeout")x.advance(25000);else x[op]()
    await assert.rejects(x.review.reply({event,skill:"reference"}))
    assert.equal(x.step()?.answer,undefined)
  }
})

test("direct route pins provider, model, session, rejecting incomplete replies",async()=>{
  for(const finish of ["stop","length"]){
    const x=await rig("review=model share=events via=direct",["text"],async function*(options){
      assert.equal(options.sessionId,"one");assert.equal(options.model,"chosen");assert.equal(options.provider,"session")
      const event=JSON.parse(options.messages[0].content[0].text).event
      yield {type:"text-delta",index:0,text:JSON.stringify({event,skill:"reference"})}
      yield {type:"finish",reason:{kind:finish}}
    })
    x.trigger();await x.review.work
    const next=x.step()
    if(finish==="stop")assert.equal(next.answer.skill,"reference");else assert.equal(next.cancel,true)
  }
})

test("a missing current image cannot leave an isolated reference crop in the message",async()=>{
  const x=await rig("review=model share=images",["image"])
  x.step(null,"lost",{reference:picture});await x.review.work
  assert.equal(x.images.length,0);assert.equal(x.messages.length,1)
  assert.equal(x.review.summary().counts.images,0);assert.equal(x.review.summary().lastShared,"events")
})

test("program bridge requires one scoped active follow and cannot accept an input program",async()=>{
  const x=await rig();const event=x.trigger();await x.review.work
  const programs=new Programs({},{}),review={event,skill:"reference"}
  const call=(data,session)=>programs.invoke(data,{agent:x.agent,session,workspace:"scope",verify:async()=>{}},signal)
  await assert.rejects(call({action:"followReview",review},null))
  const session={follow:{reviewReply:(value,agent,root)=>{assert.equal(agent,x.agent);assert.equal(root,"scope");return x.review.reply(value)}}}
  await assert.rejects(call({action:"followReview",review,program:{code:[]}},session))
  const result=await call({action:"followReview",review},session);assert.equal(result.dispatched,false)
  await programs.close()
})

test("sharing options cannot be swallowed by the goal text",()=>{
  assert.throws(()=>parseReview("follow recover review=hybrid share=events goal=找车 via=session"),/目标写在最后/)
  assert.throws(()=>parseReview("follow recover review=model share=images goal=找车 share=events"),/之前/)
})

test("recovery while the session is deliberating invalidates the old selection",async()=>{
  const x=await rig("review=hybrid share=events");const event=x.trigger();await x.review.work
  x.step([110,300,270,450],"match")
  await assert.rejects(x.review.reply({event,skill:"reference"}))
  assert.equal(x.review.summary().counts.stale,1);assert.equal(x.review.summary().pending,false)
})

test("template advice shares just matching titles and rechecks id and tag",async()=>{
  for(const changed of [false,true]){
    const x=await rig("review=hybrid share=events skills=match")
    const tag=randomUUID();let current=tag
    x.review.match=async()=>[{id:"secret_local_id",title:"对照表格",tag:current,source:"do_not_send_source"}]
    const event=x.trigger();await x.review.work
    const text=x.messages[0][1].content[0].text
    assert.match(text,/对照表格/);assert.ok(!text.includes(tag)&&!text.includes("secret_local_id")&&!text.includes("do_not_send_source"))
    if(changed)current=randomUUID()
    const reply=x.review.reply({event,skill:"wait",template:1})
    if(changed)await assert.rejects(reply)
    else{
      const data=await reply;assert.equal(data.recommendation.preview,true);assert.equal(data.recommendation.base,tag)
      assert.equal(data.dispatched,false);assert.equal(x.step().answer.template,undefined)
    }
  }
})

test("grant changes during attachment admission never deliver the collected evidence",async()=>{
  const x=await rig("review=model share=images",["image"])
  const prior=x.review.ctx.get.bind(x.review.ctx),latch=Promise.withResolvers(),start=Promise.withResolvers()
  x.review.ctx.get=name=>name==="attachments"?{saveImage:async()=>{start.resolve();return latch.promise}}:prior(name)
  x.trigger();await start.promise;x.review.stop();latch.resolve({attachmentId:"revoked"});await x.review.work
  assert.equal(x.messages.length,0);assert.equal(x.review.summary().counts.sent,0)
})

test("a single interrupted direct call cannot be revived by a grammatically valid late answer",async()=>{
  const latch=Promise.withResolvers(),start=Promise.withResolvers()
  const x=await rig("review=model via=direct share=events",["text"],async function*(o){
    const event=JSON.parse(o.messages[0].content[0].text).event
    start.resolve();await latch.promise
    yield {type:"text-delta",index:0,text:JSON.stringify({event,skill:"reference"})}
    yield {type:"finish",reason:{kind:"stop"}}
  })
  x.trigger();await start.promise;x.review.stop();latch.resolve();await x.review.work
  assert.equal(x.review.summary().counts.accepted,0);assert.deepEqual(x.step(),{cancel:true})
})

test("undeclared vision never sends a crop, and disabled audio sends no burst",async()=>{
  const x=await rig("review=model share=images",[])
  x.review.hear({usable:true,historical:true,intervals:[{kind:"tone-like",startMs:0,endMs:20}]})
  x.trigger();await x.review.work;assert.equal(x.images.length,0)
  assert.doesNotMatch(x.messages[0][1].content[0].text,/tone-like/)
  assert.match(x.review.notice(),/仅发事件摘要/)
})

test("decisions cannot use frames acquired before the reply or bypass cancellation",async()=>{
  const r=await rig("review=model share=events")
  const event=r.trigger();await r.review.work
  r.advance(800);await r.review.reply({event,skill:"reference"})
  assert.equal(r.review.before({acquired:810}),undefined)
  assert.equal(r.step().answer.skill,"reference")
  const deadline=await rig("review=model share=events")
  const id=deadline.trigger();await deadline.review.work
  await assert.rejects(deadline.review.reply({event:id,skill:"wait"},"session",AbortSignal.abort()))
  assert.equal(deadline.review.summary().counts.accepted,0)
})

test("an explicit sound cue is used once and a new scene invalidates the pending event",async()=>{
  const r=await rig("review=hybrid share=events audio=summary")
  r.review.hear({usable:true,historical:true,intervals:[{kind:"transient",startMs:5,endMs:9}]})
  const old=r.trigger();await r.review.work
  r.review.after({region:null,reason:"lost"},{changed:true,state:"idle"},{})
  await assert.rejects(r.review.reply({event:old,skill:"reference"}))
  const current=r.step();await r.review.work;assert.notEqual(current.event,old)
  assert.ok(!r.messages[1][1].content[0].text.includes("transient"))
})

test("a returning picture is verified locally before another request can interrupt that check",async()=>{
  const x=await rig();const event=x.trigger();await x.review.work
  await x.review.reply({event,skill:"reference"})
  x.advance();const answer=x.review.before({acquired:570})
  assert.equal(answer.answer.skill,"reference")
  x.review.after({region:null,reason:"lost"},{state:"checking",newlyVisible:true},{review:answer})
  assert.equal(x.review.before({acquired:650}),undefined)
  x.review.after({region:[101,122,282,298],reason:"reviewed"},{state:"verified"},{})
  assert.equal(x.review.summary().counts.verified,1);assert.equal(x.messages.length,1)
  x.review.stop()
})

test("the model may pace duplicate reviews, but a scene change wakes the next frame",async()=>{
  const x=await rig();const event=x.trigger();await x.review.work
  x.advance(1000);await x.review.reply({event,skill:"wait",repeatMs:9000});x.step()
  x.review.trigger("scene-change")
  const next=x.step();assert.ok(next.event);await x.review.work
  assert.equal(x.messages.length,2);x.review.stop()
})

test("recovered capture does not send an obsolete picture and the event cannot be answered",async()=>{
  const x=await rig("review=hybrid share=images",["image"])
  for(let i=0;i<3;i++)x.step()
  const request=x.review.before({acquired:340})
  x.review.after({region:[50,50,160,160],status:"candidate"},{state:"idle",event:request.event,superseded:true},{review:request})
  await assert.rejects(x.review.reply({event:request.event,skill:"reference"}))
  assert.equal(x.review.summary().counts.superseded,1);assert.equal(x.images.length+x.messages.length,0)
})

test("static loss cannot keep restarting a review that fails before delivery",async()=>{
  const x=await rig("review=model share=events")
  x.revoke()
  for(let i=0;i<12;i++){
    x.advance(4000)
    const request=x.review.before({acquired:100+(i+1)*4000})
    x.review.after({region:null,reason:"lost",status:"searching"},
      {event:request?.event,state:i?"expired":"idle"},{review:request})
    await x.review.work
  }
  assert.equal(x.review.summary().counts.failed,2)
  assert.equal(x.messages.length,0)
  x.review.after({region:null,reason:"lost"},{state:"expired",changed:true},{})
  assert.ok(x.review.before({acquired:48100})?.event)
  x.review.stop()
})

test("read-only capability check creates neither an attachment nor a model request",async()=>{
  const r=await rig("review=hybrid share=images",["image"])
  const programs=new Programs(r.review.ctx,{})
  const out=await programs.invoke({action:"followReview"},{agent:r.agent},signal)
  assert.equal(out.images,true);assert.equal(out.session,true);assert.equal(out.dispatched,false)
  assert.deepEqual([r.images.length,r.messages.length],[0,0]);await programs.close()
})
