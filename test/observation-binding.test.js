import test from "node:test"
import assert from "node:assert/strict"
import {readStructured} from "../authoring/task-world.js"
import {adapt,transfers} from "../authoring/task-transfer.js"
import {signature,relationKey,importLessons,exportLessons} from "../authoring/task-learning.js"

function feed(key){
  const item={key:"row-1",instance:"record",role:"row",state:"ready"}
  const values={structure:{kind:"api",revision:5,sourceId:"owner",items:[item]},text:[{key:item.key,label:"ready"}]}
  const readOnce=Object.assign(async()=>({values}),{semantic:true,liveBinding:key,validUntil:()=>performance.now()+950})
  return {readOnce,values,expires:performance.now()+2000}
}

test("same label, key and revision are not the old app after re-registration",async()=>{
  const signal=AbortSignal.timeout(2400),first=await readStructured(feed("a"),signal)
  const next=await readStructured(feed("b"),signal)
  assert.notEqual(next.binding,first.binding);assert.notEqual(next.items[0].ref,first.items[0].ref)
  const changing=feed("a"),capture=changing.readOnce;let reads=0
  changing.readOnce=Object.assign(async()=>{if(++reads===2)changing.readOnce.liveBinding="b";return capture()},capture)
  await assert.rejects(readStructured(changing,signal),/变化/)
  const repeated=feed("a");repeated.values.text.push({key:"row-1",label:"other"})
  await assert.rejects(readStructured(repeated,signal),/重复/)
})

test("attesting an altered target cannot validate the original object",async()=>{
  const src=feed("a")
  src.readOnce.attest=async({target})=>{target.instance="replacement"
    const event={...target,revision:5,state:"ready"};return {number:4,events:[event,event]}
  }
  await assert.rejects(readStructured(src,AbortSignal.timeout(2000),{label:"ready",role:"row"}),/记录与两次观察/)
})

function setup(){
  const board={workspace:"fixture",reads:1,epoch:3,until:performance.now()+3000,waiting:()=>null,
    nodes:new Map(),recalled:true,plan:()=>assert.fail("adopted a changed object"),status:()=>({})}
  const row=(slot,n,label,op="fill")=>({slot,role:op==="fill"?"text":"check",label,op,key:slot+n,group:"details",
    ref:String(n).repeat(32),stable:true,enabled:true,state:op==="fill"?"visible":"off"})
  const x=row("B",1,"Receiver"),s=row("A",2,"Order-Id"),z=row("B",3,"Ready","toggle")
  const entry={updated:Date.now(),sequence:[{key:signature(board,x),state:"copy",op:"fill",slot:0,rounds:1,
    fromKey:signature(board,s),fromLayout:relationKey(board,s),fromSlot:1},{key:signature(board,z),state:"on",op:"toggle",slot:0,after:[0],rounds:1}]}
  board.patterns=[entry]
  const data=exportLessons(board);assert.equal(importLessons(board,data.payload).count,1)
  assert.ok(!data.payload.includes("Order-Id"))
  const scene={kind:"desktop",stamp:"same",binding:"live",items:[x,{...s,label:"Order Id"},z]}
  board.fresh={lease:scene.binding,stamp:scene.stamp,epoch:board.epoch,read:1,until:board.until}
  const id=transfers(board,scene).recipes[0].recipe
  const next=args=>{board.reads++;return adapt(board,scene,{recipe:id,...args},board.fresh,steps=>steps)}
  return {scene,next}
}

test("copy sources can be suggested on a changed layout but must remain unique and be previewed",()=>{
  const {scene,next}=setup(),choice=next({})
  assert.equal(choice.authorized,false);assert.equal(choice.layoutOnly,true)
  assert.equal(choice.bindings[0].from,scene.items[1].ref)
  const preview=next({bindings:choice.bindings});assert.equal(preview.dispatched,false)
  scene.items[1].role="another-kind"
  assert.throws(()=>next({changeId:preview.changeId}),/映射变化/)
})

test("a second compatible source window vetoes a recipe shortcut",()=>{
  const {scene,next}=setup();scene.items.push({...scene.items[1],slot:"C",key:"C2",ref:"6".repeat(32)})
  const proposal=next({});assert.equal(proposal.reason,"ambiguous-windows");assert.equal(proposal.bindings,undefined)
})
