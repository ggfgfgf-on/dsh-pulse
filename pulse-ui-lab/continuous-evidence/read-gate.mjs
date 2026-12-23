// Fixture adapter: all reads come from a disposable application, never a user-selected file.
import {createInterface} from "node:readline"
import {DatabaseSync} from "node:sqlite"
import {join,basename} from "node:path"
import assert from "node:assert/strict"
import {hostAt,withTemp,adopt,action,child} from "../skill-chains/support.mjs"

const app=process.argv[2];assert.ok(basename(app).startsWith("pulse22-check-"))
const expected="synthetic-record-A"
const steps=[{id:"exact-row",rev:1,expect:"identified"},{id:"ready-editor",rev:1,expect:"editable"}]
let fixture
const serve=async dir=>{
  const host=await hostAt(dir,"fixture:isolated-prefill");let row,db,kind
  const binding={instance:"lab",version:"22",context:"disposable"}
  const drop=host.ctx.get("pulseObservations").registerReader({name:"safe-form",open:async()=>{
    let seq=0
    return {binding,async read({signal}){
      signal.throwIfAborted();seq++
      const sentMs=performance.now()
      const results=db.prepare("SELECT record,instance,writable,ready,capability FROM panel ORDER BY record").all()
      const items=results.map(r=>({key:r.record,instance:r.instance,role:"row",
        state:seq===1?"identified":r.writable&&r.ready&&r.capability==="value"?"editable":"blocked"}))
      if(kind==="reorder"&&seq===2)items.reverse()
      if(kind==="same-pixel"&&seq===2)items.find(x=>x.key===expected).instance="different"
      if(kind==="duplicate"&&seq===2)items.push({...items.find(x=>x.key===expected)})
      if(kind==="missing"&&seq===2)items.splice(items.findIndex(r=>r.key===expected),1)
      const clock={sentMs,receivedMs:performance.now(),remoteMs:2000,sampleMs:kind==="expired"&&seq===2?1550:2000}
      return {binding:kind==="wrong-window"&&seq===2?{...binding,instance:"different"}:binding,revision:seq,items,clock}
    }}
  }})
  try{
    await adopt(host.call,child("exact-row","identified"))
    await adopt(host.call,child("ready-editor","editable","identified"))
    const start=await host.grant("api safe-form")
    row=await adopt(host.chain,{action:"draft",base:"new",id:"prefill-review",scene:start.scene,description:"Read isolated form",steps})
    await host.command("stop")
    const inbox=createInterface({input:process.stdin})
    for await(const line of inbox){
      const request=JSON.parse(line)
      if(request.select!==undefined){assert.match(request.select,/^round-[A-Za-z0-9_-]+$/);fixture=join(app,request.select,"form.db");continue}
      kind=request.kind
      db=new DatabaseSync(fixture,{readOnly:true})
      try{
        const grant=await host.grant("api safe-form")
        const initial={key:expected,instance:request.instance,role:"row"}
        const out=await host.chain(action(row,"review",{stream:{source:grant.source,limit:2,durationMs:1700,initial}}))
        assert.equal(out.verified,false);assert.ok(!out.practice)
        if(out.status==="done")assert.deepEqual(out.value,{...initial,state:"editable",revision:2})
        else assert.equal(out.value,null)
        process.stdout.write(JSON.stringify({status:out.status,reason:out.reason,checks:out.checks,instance:out.value?.instance??null})+"\n")
      }finally{db.close()}
    }
  }finally{drop();await host.close()}
}
await withTemp(serve)
