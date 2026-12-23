// Reuse an archived, self-drawn clip in memory. No window, audio client or network.
import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {StorySession,storyTool} from "../../dsh-pulse/authoring/story.js"
import {PanelBus} from "../../dsh-pulse/authoring/sense/live.js"
import {now} from "../../dsh-pulse/authoring/sense/native.js"
const data=JSON.parse(gunzipSync(await readFile(new URL("paired01.json.gz",import.meta.url))))
const row=data.log.find(s=>s.scenario==="occlusion"),{frames,sheet}=row
const marker=sheet.cells.find(c=>c.atMs>1350 && c.atMs<1700)
assert.ok(marker)
const agent={id:"own"},bus=new PanelBus(),life=new AbortController()
let saves=0,deliveries=0,unexpected=0,firstRead,regionBefore
const scope={workspaceRoot:"lab",sessionId:agent.id}
const ctx={get:name=>name==="workspaceFiles"?{scopeOf:async()=>scope}:{saveImage:async()=>({attachmentId:String(++saves)})}}
const session={agent,bus,life,feed:{},app:{send:out=>queueMicrotask(()=>{
  const {source,id,nonce}=out
  if(out.kind==="story-start"){
    assert.equal(out.track,true);assert.equal(out.audio,false)
    accept({kind:"story-started",source,id,origin:now()})
    accept({...sheet,kind:"story-ready",source,id,expires:now()+59700})
  }else if(out.kind==="story-batch"){
    deliveries++;firstRead??=out.sample
    accept({...out,rows:frames.slice(out.sample-1,out.sample+11)})
  }else if(out.kind==="story-fetch"){
    if(out.trace)regionBefore=out.trace
    accept({kind:"story-image",source,id,cell:out.cell,nonce,trace:!!out.trace,encoded:sheet.image})
  }else if(out.kind!=="story-drop")unexpected++
})}}
const story=session.story=new StorySession(ctx,session),signal=AbortSignal.timeout(20000)
function accept(m){bus.event(m);story.event(m)}
const tool=storyTool(a=>a===agent?session:null)
const invoke=async(args)=>tool.execute(args,{agent,signal})
accept({kind:"cut",id:2});accept({kind:"state",mode:"window",stage:"preview",binding:{pid:88,birth:"7"}})
async function open(){await story.arm(signal,["track"]);return (await invoke({action:"list"})).sources[0].source}
const send=(source,action="sheet",more={})=>invoke({source,action,...more})
const chosen={cell:1,region:data.region}
const original=await open()
try{
  await send(original)
  const before=await send(original,"track",chosen);assert.equal(before.track.state,"interrupted")
  assert.ok(before.cells.filter(c=>c.atMs>=before.track.breakAtMs).every(c=>!c.region))
  const framesSent=deliveries
  assert.deepEqual((await send(original,"track",chosen)).track,before.track);assert.equal(deliveries,framesSent)
  const again=await send(original,"track",{cell:marker.cell,region:[595,270,698,445]})
  assert.equal(again.track.fromCell,marker.cell);assert.equal(again.track.state,"consistent")
  assert.equal(again.track.identityVerified,false);assert.equal(again.track.path[0].sample,marker.sample)
  assert.deepEqual((await send(original,"track",chosen)).track,before.track)
  // Explicit new selection, derived from the observed image for this test clip.
  const current=await open();assert.notEqual(original,current)
  await assert.rejects(send(original,"track",chosen),/分镜/)
  await assert.rejects(send(current,"track",chosen),/sheet/)
  await send(current)
  firstRead=null
  const fresh=await send(current,"track",{cell:marker.cell,region:[595,270,698,445]})
  assert.equal(firstRead,marker.sample);assert.equal(fresh.track.state,"consistent")
  assert.equal(fresh.track.identityVerified,false);assert.equal(fresh.track.path[0].sample,marker.sample)
  assert.ok(fresh.cells.slice(0,marker.cell-1).every(c=>c.status==="before"&&!c.region))
  assert.ok(regionBefore.slice(0,marker.cell-1).every(box=>box.length===0))
  assert.equal(saves,5);assert.equal(unexpected,0)
  console.log(JSON.stringify({breakAt:before.track.breakAtMs,cell:marker.cell,resumeAt:fresh.track.path[0].atMs,firstRead,matched:fresh.track.matched,identity:fresh.track.identityVerified}))
}finally{await story.close()}
