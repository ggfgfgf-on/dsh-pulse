import {open} from "../authoring/host.mjs"
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import {join,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
const root=await mkdtemp(join(tmpdir(),"pulse44-host-"));let host,opened=0
const bytes=await readFile("formal-records.json.gz");assert.equal(createHash("sha256").update(bytes).digest("hex"),JSON.parse(await readFile("formal-capture.json")).sha)
const records=JSON.parse(gunzipSync(bytes)),results=[],totals={}
const project=(row,request)=>{
  const bind={operation:request.operation,instance:request.operation==="a"?row.firstKey:row.key,step:request.step,epoch:request.epoch,token:request.token,attempt:request.attempt}
  const stages={queued:"queued",accepted:"accepted",published:"committed",refused:"denied",cancelled:"denied",timeout:"timeout",stop:row.case.startsWith("change")?"changed":"stop",version:"stop",crash:"exit",receipt:"receipt"}
  const events=[]
  for(const v of row.trace){
    if(v.op!==request.operation||v.step!==request.step||v.attempt!==request.attempt)continue
    const kind=stages[v.stage];if(!kind)continue
    const e={ms:Math.round(v.at),kind}
    if(!["timeout","stop","changed","exit"].includes(kind))e.binding=bind
    if(kind==="committed"||kind==="receipt")e.value="ok"
    if(kind==="receipt"){const proof=row.proof.find(q=>q.token===request.token);assert.ok(proof);e.binding={...bind,operation:proof.operation,epoch:proof.epoch,step:proof.step,attempt:proof.attempt}}
    events.push(e)
    if(kind==="committed"){
      const copy=row.published.find(t=>t.token===request.token);assert.ok(copy);const sheet=copy.rows,cols=sheet[0],index=(a,b)=>Math.max(cols.indexOf(a),cols.indexOf(b))
      const selected=sheet.slice(1).filter(x=>x[index("Key","Record")]===bind.instance);assert.equal(selected.length,1)
      const col=request.step===1?index("Note","Comment"):index("Label","Tag")
      const valid=selected[0][col]===`OK-${row.seed}-${request.epoch}-${request.step}`&&selected[0][index("Receipt","Stamp")]===`P43-${bind.token}`
      events.push({ms:e.ms,kind:"observed",binding:bind,value:valid?"ok":"conflict"})
    }
  }
  return {action:"receiptProbe",sample:{binding:bind,expected:"ok",events}}
}
const expected=(r,q)=>{
  if(q.operation==="a"&&["changeQueue","stopQueue","priorRev"].includes(r.case)||r.case==="retry"&&q.step===1&&q.attempt===1)return "not_applied"
  if(["crashQueue","expired"].includes(r.case))return "unresolved"
  if(r.case==="wrongReceipt")return "conflict"
  if(r.case==="lateLock")return "in_flight"
  if(r.case==="changeAccepted")return "changed_effect"
  if(["stopAccepted","stopPublished"].includes(r.case)||r.case==="staleAfter"&&q.step===2)return "stopped_effect"
  return "corroborated"
}
try{
  host=await open(root,"fixture:receipt44",undefined,{openPanel:async()=>{opened++;throw Error("must not capture")}})
  const {ctx,agent}=host,signal=AbortSignal.timeout(45000),call=(n,args)=>ctx.tools.get(n,agent).execute(args,{agent,signal})
  const list=await call("pulse_rule",{action:"list"});assert.ok(list.guide.includes("receiptProbe"))
  for(const r of records)for(const q of r.requests){
    const input=project(r,q),v=await call("pulse_rule",input);assert.equal(v.result,expected(r,q),r.case);assert.equal(v.simulation,true);assert.ok(!v.actionable&&!v.canResend)
    assert.equal(v.late,r.case==="stopAccepted"||r.case==="changeAccepted"||r.case==="staleAfter"&&q.step===2)
    assert.ok(!JSON.stringify(v).includes(q.token));totals[v.result]=(totals[v.result]??0)+1
    results.push({case:r.case,seed:r.seed,op:q.operation,step:q.step,attempt:q.attempt,result:v.result,late:v.late,review:v.review})
  }
  const r=records.find(t=>t.case==="normal"),sample=project(r,r.requests[0])
  let blocked=0;for(const field of Object.keys(sample.sample.binding)){const mutant=structuredClone(sample);const rec=mutant.sample.events.find(e=>e.kind==="receipt");rec.binding[field]=typeof rec.binding[field]==="number"?2:"mismatch";const v=await call("pulse_rule",mutant);assert.equal(v.result,"conflict");blocked++}
  for(const v of [{...sample,source:"live"},{...sample,execute:true},{...sample,sample:{...sample.sample,events:sample.sample.events.toReversed()}}])await assert.rejects(call("pulse_rule",v))
  assert.deepEqual(await call("pulse_rule",{action:"list"}),list);assert.equal((await call("pulse_follow",{})).status,"inactive");assert.equal(opened,0)
  const data={calls:results.length,totals,blocked,opened,results};console.log(data.calls,totals,blocked,opened)
  if(process.argv[2]==="record")await writeFile("projection.json",JSON.stringify(data,null,1)+"\n",{flag:"wx"});else assert.deepEqual(data,JSON.parse(await readFile("projection.json")))
}finally{await host?.close();assert.equal(dirname(root),tmpdir());assert.match(basename(root),/^pulse44-host-[a-zA-Z0-9]{6}$/);await rm(root,{recursive:true,force:true,maxRetries:5})}
