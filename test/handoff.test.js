import test from "node:test"
import assert from "node:assert/strict"
import {planHandoff,inspectHandoff} from "../authoring/handoff.js"

const view=(name,values)=>({binding:{instance:name,version:"v1",context:"work"},revision:1,
  rows:values.map((value,i)=>({key:"key"+i,instance:"row-"+i,value}))})
function sample(){
  const left=view("left",["same","old","other","a"])
  const right=view("right",["same","new","ready","b"])
  const target=view("target",["leave","pending","ready",""])
  left.rows.reverse();target.rows.push(target.rows.shift())
  return {left,right,target}
}

test("join by stable record, exclude equal sources and preserve already matched targets",()=>{
  const tables=sample(),copy=structuredClone(tables)
  const plan=planHandoff(tables)
  assert.deepEqual(plan,{matched:1,already:1,changes:[
    {key:"key1",instance:"row-1",before:"pending",wanted:"new"},
    {key:"key3",instance:"row-3",before:"",wanted:"b"},
  ]})
  const normalized=inspectHandoff(tables);normalized.left.rows[1].value="mutated"
  plan.changes[0].wanted="mutated";assert.deepEqual(tables,copy)
})

test("fail closed before proposing a partial transfer for missing, duplicated or replaced records",()=>{
  for(const key of ["left","right","target"])for(const alter of [
    t=>t.rows.pop(),t=>t.rows[0].instance="replacement",t=>t.rows[0].key=t.rows[1].key,
    t=>t.rows[1].key="local:private",t=>t.rows[2].value="private\nline",t=>t.rows[2].value="private\u202E",
    t=>t.rows[0].value="x".repeat(161),t=>t.revision=Number.MAX_SAFE_INTEGER+1,t=>t.truncated=true,
    t=>Object.defineProperty(t,"rows",{get(){throw Error("private")}}),
  ]){
    const tables=sample();alter(tables[key])
    assert.throws(()=>planHandoff(tables),e=>e.message.includes("交接来源")&&!e.message.includes("private"))
  }
  const t=sample();t.left.binding=t.target.binding;assert.throws(()=>planHandoff(t))
})
