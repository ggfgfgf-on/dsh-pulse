import assert from "node:assert/strict"
import {setTimeout as delay} from "node:timers/promises"
import {mkdtemp,rm} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {fixtures} from "./fixtures.mjs"
import {panel,panelBinary} from "./panel.mjs"
import {open} from "../authoring/host.mjs"
import {liveFeed,parseListen} from "../../dsh-pulse/authoring/sense/live.js"
import {Senses} from "../../dsh-pulse/authoring/sense/hub.js"
import {Observations} from "../../dsh-pulse/authoring/streams.js"

const root=await mkdtemp(join(tmpdir(),"pulse03-"))
const host=await open(root)
const on=(e,action)=>({action,id:e.id,rev:e.head,base:e.tag})
const source=[
  "({observation, memory}) => {",
  "  const v=observation.values, n=(memory??0)+1;",
  "  return {memory:n,status:n>=3?'done':'running',",
  "    value:{n, heard:!!v.audio?.active, keys:Object.keys(v).sort()}};",
  "}"
].join("\n")
const spec={action:"draft",kind:"skill",base:"new",id:"modalities",description:"Track granted channel subset only",source,
  examples:[{name:"first",input:{observation:{values:{text:"go"}},memory:null,meta:{seq:1}},
    expected:{memory:1,status:"running",value:{n:1,heard:false,keys:["text"]}}}]}
const feeds=new Observations(),senses=new Senses(feeds)
try{
  const {call,agent}=host
  const checked=await call(on(await call(spec),"test"))
  const row=await call(on(checked,"activate"))
  await fixtures(async(exe,[a,b],native,dir)=>{
    const session=await panel(await panelBinary(dir),a)
    try {
      const signal=AbortSignal.timeout(10000)
      const direct=async (mode,channels,extra="")=>{
        await senses.command("listen app text view state"+extra,session,agent,"fixture",signal)
        const [entry]=(await senses.invoke({action:"list"},agent,"fixture",signal)).sources
        return senses.invoke({action:"sample",source:entry.source,mode,channels,durationMs:extra?1100:650,tags:!!extra},agent,"fixture",signal)
      }
      const o=await direct("once",["text"])
      assert.deepEqual(Object.keys(o.values),["text"]);assert.equal(o.values.text,"Working")
      a.write(800)
      const stimulus=await direct("event",["audio"])
      assert.equal(stimulus.reason,"event");assert.equal(stimulus.values.audio.origin,"app")
      const tagged=await direct("window",["audio"]," tags")
      assert.equal(tagged.tags.candidates.length,5);assert.equal(tagged.interpretationScope,"clip")
      const feed=liveFeed({options:parseListen("app"),session,exe,native})
      const entry=await host.ctx.get("pulseObservations").offer(agent,feed.descriptor,feed.subscribe)
      const out=await call({...on(row,"watch"),stream:{source:entry.source,durationMs:1800,limit:9}})
      assert.deepEqual(out.value,{n:3,heard:true,keys:["audio"]})
      assert.equal(out.reason,"skill")
      a.write(0);b.write(800)
      // Let the last submitted 40 ms render buffer play out. Its sound still
      // belongs to A even though the test process has been told to stop.
      await delay(100)
      const noEvent=await direct("event",["audio"])
      assert.equal(noEvent.status,"no-event",JSON.stringify(noEvent.audioHistory))
      console.log({once:o.reason,audio:stimulus.reason,tags:tagged.tags.model,watch:out.value,otherOnly:noEvent.status})
    }finally{a.write(0);b.write(0);await session.close()}
  })
}finally{feeds.close();await senses.close();await host.close();await rm(root,{recursive:true,force:true})}
