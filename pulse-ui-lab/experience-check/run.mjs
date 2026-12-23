import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises"
import assert from "node:assert/strict"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {gzipSync,gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import {open} from "../authoring/host.mjs"
import {estimate,Experience} from "./experience.mjs"

const [split,mode]=process.argv.slice(2)
const load=async n=>JSON.parse(await readFile(n+".json"))
const read=async n=>JSON.parse(gunzipSync(await readFile(split+"-"+n+".json.gz")))
const hash=async n=>createHash("sha256").update(await readFile(n)).digest("hex")
const plan=await load("plan"),prior=(await load("prior")).rates
assert.ok(Object.hasOwn(plan.streams,split)&&["run","verify"].includes(mode))
const views=await read("inputs"),ledger=await read("audit")
assert.equal(views.records.length,plan.streams[split]);assert.equal(ledger.seal,views.seal)
if(split!=="pilot"){
  assert.equal(await hash("seal.json"),views.seal)
  for(const [n,h] of Object.entries((await load("seal")).files))assert.equal(await hash(n),h,n)
}
const source=estimate.toString();assert.ok(source.length<=8192)
const temp=await mkdtemp(join(tmpdir(),"pulse-scope-"));let host,example
const logs=[],latencies=[]
const out=split+"-replay.json.gz"
const clean=({workspace,app,version,operation,schema})=>({workspace,app,version,operation,schema})
async function episode(stream,feedback){
  const bank=new Experience(),deliveries=new Map(),timeline=[]
  for(const [round,requests] of stream.entries()){
    const scopes=plan.apps.map(name=>clean(requests.find(r=>r.scope.app===name).scope))
    bank.begin(round,scopes)
    for(const [key,proof] of deliveries.get(round)??[]){
      const status=bank.accept(key,proof)
      assert.ok(["retired","unresolved","accepted"].includes(status))
      assert.equal(bank.accept(key,proof),"unbound")
    }
    const batches=scopes.map(scope=>({scope,round,profile:bank.profile(scope),rows:requests.filter(q=>q.scope.app===scope.app)}))
    const input={prior,batches},expected=estimate(input)
    if(!example&&round===10)example={action:"probe",source,input}
    if(host){
      const begin=performance.now(),actual=await host.call({action:"probe",source,input})
      latencies.push(performance.now()-begin);assert.deepEqual(actual.value,expected)
    }
    const results=expected.results.flat()
    assert.equal(results.length,requests.length)
    timeline.push({results,experience:bank.snapshot()})
    // No audit from this round is even routed before the prediction is frozen.
    for(const [i,obs] of requests.entries()){
      if(obs.notification!==null)continue
      bank.register(obs,results[i])
      const {decision,arrival,...proof}=feedback[round][i]
      const {scope,round:stamp,request,target}=obs
      if(!deliveries.has(proof.available))deliveries.set(proof.available,[])
      deliveries.get(proof.available).push([{scope,round:stamp,request,target},proof])
    }
  }
  return {timeline,tally:bank.tally}
}
const meta={inputs:await hash(split+"-inputs.json.gz"),ledger:await hash(split+"-audit.json.gz"),seal:views.seal}
assert.equal(plan.priorStrength,6);assert.equal(plan.halfLife,4);assert.equal(plan.maxIdle,8)
assert.deepEqual(plan.apps,["form","queue"])
const stamp=await hash("experience.mjs")
const early=mode==="verify"?await read("replay"):null
try{
  if(mode==="run")host=await open(temp,"fixture:experience-read-only")
  for(const [i,events] of views.records.entries())logs.push(await episode(events,ledger.records[i]))
  if(host){
    assert.equal((await host.call({action:"list"})).total,0)
    await writeFile(out,gzipSync(JSON.stringify({meta,stamp,logs,latencies})),{flag:"wx"})
    if(split==="first")await writeFile("probe.json",JSON.stringify(example,null,2),{flag:"wx"})
  }else{assert.deepEqual(early.meta,meta);assert.equal(early.stamp,stamp);assert.deepEqual(early.logs,logs)}
  console.log(split,mode,logs.length,latencies.length,"host requests")
}finally{if(host)await host.close();await rm(temp,{recursive:true,force:true,maxRetries:3})}
