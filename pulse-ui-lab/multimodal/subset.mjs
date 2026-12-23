// A single-use panel grant narrows to one channel before any device is opened.
import assert from "node:assert/strict"
import {Observations} from "../../dsh-pulse/authoring/streams.js"
import {Senses} from "../../dsh-pulse/authoring/sense/hub.js"
import {Library} from "../../dsh-pulse/authoring/library.js"
import {fixtures} from "./fixtures.mjs"
import {panel,panelBinary} from "./panel.mjs"
const table=new Map();table.put=async(k,v)=>table.set(k,v)
const library=new Library(table),feeds=new Observations(),senses=new Senses(feeds)
const agent={id:"scope"},workspace="fixture",signal=AbortSignal.timeout(15000)
const call=req=>library.call(workspace,req,signal,{feeds,owner:agent,workspace})
const sample={observation:{values:{vision:{}}},meta:{seq:1},memory:null}
const expected={status:"done",memory:null,value:["vision"]}
const on=(r,action)=>({action,id:r.id,rev:r.head,base:r.tag})
try{
  const draft=await call({action:"draft",base:"new",id:"subset",kind:"skill",description:"only the requested channels",
    source:"x=>({status:'done',memory:null,value:Object.keys(x.observation.values)})",examples:[{name:"subset",input:sample,expected}]})
  const row=await call(on(await call(on(draft,"test")),"activate"))
  await fixtures(async(exe,[a],native,dir)=>{
    const session=await panel(await panelBinary(dir),a)
    try {
      await senses.command("listen app view text state",session,agent,workspace,signal)
      const [entry]=(await call({action:"list"})).sources
      const report=await call({...on(row,"watch"),stream:{source:entry.source,channels:["vision"],durationMs:1000,limit:5}})
      assert.deepEqual(report.value,["vision"])
      assert.equal(session.stats.labels,0)
      assert.equal((await call({action:"list"})).sources.length,0)
      assert.equal(session.bus.listeners.size,0)
      console.log("Granted app + view + text + state; observed vision only. PASS")
    }finally{await session.close()}
  })
}finally{feeds.close();await library.close();await senses.close()}
