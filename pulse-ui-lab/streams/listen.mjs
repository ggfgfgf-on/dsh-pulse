import assert from "node:assert/strict"
import {createHash,randomUUID} from "node:crypto"
import {mkdtemp,readFile,rm} from "node:fs/promises"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {createInterface} from "node:readline"
import {open} from "../authoring/host.mjs"

const read=async name=>JSON.parse(await readFile(new URL(name,import.meta.url),"utf8"))
const digest=s=>createHash("sha256").update(s).digest("hex")
async function frozen() {
  const files=await read("release.json")
  for(const [name,expected] of Object.entries(files)){
    const text=await readFile(new URL("../../dsh-pulse/"+name,import.meta.url),"utf8")
    assert.equal(digest(text.replaceAll("\r\n","\n").replace(/\n$/,"")),expected,name)
  }
}
const model=await read("model.json")
const send=value=>process.stdout.write(JSON.stringify(value)+"\n")
const ref=(row,action)=>({action,id:row.id,rev:row.head,base:row.tag})
const root=await mkdtemp(join(tmpdir(),"pulse-wgc-watch-"))
let host,trial
try {
  await frozen()
  host=await open(root)
  const {ctx,agent,call}=host
  const hub=ctx.get("pulseObservations")
  async function prepare(spec){
    const row=await call(spec)
    return call(ref(row,"test"))
  }
  const driver=await prepare(model.driver)
  await call(ref(driver,"activate"))
  const original=await call(model.initial)
  const failure=await call({...ref(original,"test"),checks:[model.negative]})
  assert.deepEqual(failure.feedback,model.observedFailure)
  const checked=await prepare({...model.revision,base:failure.tag})
  const active=await call(ref(checked,"activate"))
  const lib=await call({action:"read",id:active.id})
  assert.equal(lib.version.source,model.revision.source)
  const baseline=JSON.stringify(lib)
  send({ready:true})
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    const event=JSON.parse(line)
    if(event.kind==="subscribe"){
      assert.ok(!trial)
      const state=trial={epoch:event.epoch,started:performance.now(),events:[],disposals:0}
      const grant=await hub.offer(agent,{label:"private WGC",fields:"44 x 26 packed RGB",
        maxAgeMs:75,maxGapMs:165,leaseMs:3600},push=>{
          state.push=push
          send({ready:true,epoch:event.epoch})
          return ()=>{state.push=null;state.disposals++}
        })
      state.job=call({...ref(active,"watch"),stream:{source:grant.source,limit:11,durationMs:1000}})
        .then(result=>({result}),err=>({error:err.message.slice(0,150)}))
        .then(result=>({...result,returned:performance.now()}))
      continue
    }
    const state=trial
    assert.equal(event.epoch,state.epoch)
    if(event.kind==="frame"){
      const arrival=performance.now()
      const at=arrival-(event.sent-event.arrived)/10000
      const accepted=!!state.push
      state.events.push({seq:event.seq,arrival,at,accepted,hash:digest(JSON.stringify(event.observation))})
      state.push?.({seq:event.seq,at,observation:event.observation})
    }else if(event.kind==="stop"){
      state.stop=performance.now()
      const stop=await ctx.tools.execute({calls:[{type:"tool-call",id:randomUUID(),name:"pulse_control",
        arguments:JSON.stringify({action:"stop"})}],agent,signal:new AbortController().signal})
      assert.equal(stop.results[0].result.isError,false)
      state.signalled=performance.now()
    }else if(event.kind==="finish"){
      const {job,push,...summary}=state
      const result=await job
      assert.equal(state.disposals,1)
      assert.equal(state.push,null)
      assert.equal((await call({action:"list"})).sources.length,0)
      assert.equal(JSON.stringify(await call({action:"read",id:active.id})),baseline)
      send({...summary,disposals:state.disposals,...result})
      trial=null
    }else throw Error("bad event")
  }
  await frozen()
}finally{
  if(host)await host.close()
  await rm(root,{recursive:true,force:true})
}
