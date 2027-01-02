import test from "node:test"
import {BrowserPorts} from "../authoring/program-ports.js"
import {SessionJournals} from "../authoring/stage-journal.js"
import {PixelCompiler} from "../bridge.js"
import assert from "node:assert/strict"
import {EventEmitter} from "node:events"
import {deflateSync,crc32} from "node:zlib"
import * as sdk from "../authoring/sdk.js"

// A positive local lamp and a later independent end state. Real native
// interpreter, generated pixels only, no external page or input device.
function png(state,crop={x:0,y:0,width:160,height:100}){
  const {width,height}=crop
  function chunk(type,data){
    const b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);b.write(type,4);data.copy(b,8)
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=2
  const rgb=Buffer.alloc((width*3+1)*height)
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=i+crop.x,y=j+crop.y,at=j*(width*3+1)+1+i*3
    if(x<40&&x%2===1)rgb.set([255,255,255],at)
    if(state&&x>=120&&y<50)rgb.set([51,204,102],at)
    if(state===2&&x>=120&&y>=50)rgb.set([17,102,255],at)
  }
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",header),chunk("IDAT",deflateSync(rgb)),chunk("IEND",Buffer.alloc(0))])
}
const prog={ms:1600,limit:1,anchor:"fixed",zones:{fixed:[5,5,200,200],button:[300,200,560,700],lamp:[780,50,980,450],final:[780,570,980,920]},watch:{lit:["color","lamp","#33cc66",35,30],done:["color","final","#1166ff",30,35]},code:[["frame",20],["send","tap","button",120],["ack","lit",1,500]],finish:["done",1,550,45],proof:[2,40],tick:12,gap:1400}

test("pause drains the original proof; an unanswered page blocks aliases, not another page",
  {skip:process.platform!=="win32",timeout:35000},async()=>{
  const owner=new AbortController(),signal=owner.signal,runner=sdk.browserRunner()
  const agent={id:"test"},scope={workspaceFiles:{scopeOf:async()=>({sessionId:agent.id,workspaceRoot:"test"})},get:()=>new Map([[agent.id,agent]])},compiler=new PixelCompiler(),journals=new SessionJournals(),host=new BrowserPorts(scope,compiler,journals)
  const ctx={agent,workspace:"test",verify:async()=>{},attachments:{saveImage:async()=>({attachmentId:"test"})}}
  function bind(page){return sdk.pageSource(page,{clip:{x:0,y:0,width:160,height:100},signal,gestures:["tap"],limit:1,check:()=>true,approve:()=>true})}
  function fixture(pause=false,fail=false){
    let at=null
    return Object.assign(new EventEmitter(),{viewportSize:()=>({width:160,height:100}),isClosed:()=>false,
      screenshot:async({clip})=>png(!at||fail?0:performance.now()-at<70?1:2,clip),
      mouse:{move:()=>{},down:()=>{if(pause)runner.pause()},up:()=>{at=performance.now()}}})
  }
  async function offer(page){
    const handle=await host.attach(agent,bind(page));const {frame}=await host.frame({source:handle.id},ctx,signal)
    const start=()=>host.start({pages:[{frame,source:handle.id,program:prog}]},ctx,signal,sdk.checkPrograms)
    return {handle,start}
  }
  async function settle(start){
    const run=await start();assert.ok(run.attempt,JSON.stringify(run));
    return host.request({action:"pageStatus",attempt:run.attempt,waitMs:9000},ctx,signal,sdk.checkPrograms)
  }
  try{
    const pause=await runner.run({sources:[bind(fixture(true))],stages:[{program:prog,slot:0}],signal})
    assert.equal(pause.visualVerified,true,JSON.stringify({reason:pause.reason,issues:pause.issues,report:pause.report?.failure}))
    const page=fixture(false,true),a=await offer(page),first=await settle(a.start)
    assert.equal(first.result.reason,"feedback-timeout");assert.equal(first.requiresReview,true)
    assert.equal(journals.read(agent,"test").page.pending,1)
    const alias=await offer(page);await assert.rejects(alias.start)
    const b=await offer(fixture()),second=await settle(b.start)
    const prior=await host.request({action:"pageStatus",attempt:first.attempt},ctx,signal,sdk.checkPrograms)
    assert.equal(prior.requiresReview,true);assert.equal(second.result.visualVerified,true);assert.equal(prior.attempt,first.attempt)
    assert.equal(journals.read(agent,"test").page.actions,1)
    assert.equal(journals.read(agent,"other").page.stages,0)
    assert.equal(a.handle.reviewed(second.attempt),false);assert.equal(a.handle.reviewed(first.attempt),true);assert.equal(host.unreviewed(agent),false)
  }finally{owner.abort();await runner.close();await host.close();await compiler.close()}
  })
