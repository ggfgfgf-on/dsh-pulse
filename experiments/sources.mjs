import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"
import {SceneRecords} from "../authoring/scene-records.js"
import {FrontEvidence} from "../authoring/sense/front-evidence.js"
const owner={pid:1,birth:"synthetic",window:"1"},binding={instance:"demo",context:"lab",version:"v1"}
const names=["star","leaf"],boxes=[[10,10,140,140],[350,180,470,300]]
const expected=names.map((name,i)=>({name,key:name,instance:"item"+i,container:"demo",generation:1}))
const life=new AbortController(),ticket={...owner,readerLife:life,origin:0,source:randomUUID()}
const reader={binding,lifetime:life.signal,motionOwner:owner,sceneTargets:expected,sceneAt({signal,...request}){
  const items=expected.map(({name,...r},i)=>({...r,box:boxes[i]}));if(request.ordinal>1)items[0].generation++
  return {...request,binding,owner,items,complete:true,revision:request.ordinal}
}}
const gate=new SceneRecords(reader,ticket,owner,names,()=>35)
const targets=boxes.map((region,i)=>({region,slot:i+1,state:"candidate"}))
const cases=[1,2,3].map(i=>gate.assess(targets,{ordinal:i,acquired:i*10,ready:i*10+1}))
assert.deepEqual(cases,["matched","changed","unavailable"]);console.log("scene:",cases.join(" / "))
const left=Float32Array.from({length:256},(_,i)=>.1*Math.sin(.7*i*i))
const verdict=[left.map(v=>.92*v),left.map((v,i)=>left[(i+253)%256]),left].map(right=>{
  const source=new FrontEvidence(100,20);for(let i=0;i<5;i++)source.observe(left,right)
  const result=source.report("usable");assert.ok(!result.speakerVerified&&!result.command);return result.status
})
assert.deepEqual(verdict,["front","off-axis","duplicated"]);console.log("audio:",verdict.join(" / "))
