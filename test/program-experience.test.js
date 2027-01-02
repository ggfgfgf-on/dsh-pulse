import assert from "node:assert/strict"
import test from "node:test"
import {rankTemplates,taskShape,analyzeExperience} from "../authoring/program-experience.js"

test("completed shapes break ties, never turn an unrelated request into a match or supply an old location",()=>{
  const first={zones:{box:[0,0,50,50]},watch:{blue:["color","box","#00f"]},code:[["frame"]]}
  const moved={...first,zones:{box:[100,100,200,200]}}
  const other={...first,code:[["frame"],["frame"]]}
  const initial=analyzeExperience(first,{elapsedMs:11},null,JSON.stringify).row
  const recent=analyzeExperience(moved,{elapsedMs:16},initial,JSON.stringify).row
  const lessons=new Map([[taskShape(first),recent]])
  const prior=p=>lessons.get(taskShape(p))
  const rows=[other,first].map((p,i)=>({title:"蓝色目标",id:i?"z":"a",tag:"v",source:JSON.stringify(p)}))
  const ranked=rankTemplates(rows,{query:"蓝色目标"},prior)
  assert.equal(ranked[0].id,"z");assert.deepEqual(ranked[0].experience,{runs:2,recheck:[],vary:["zones.box"],needsFreshFrame:true})
  assert.equal(rankTemplates(rows,{query:"蓝色目标"})[0].id,"a")
  assert.equal(rankTemplates(rows,{query:"工作表"},prior).length,0)
  assert.equal(JSON.stringify(ranked).includes("100,100"),false)
})
