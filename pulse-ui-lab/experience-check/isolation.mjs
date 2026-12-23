import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {Experience,estimate} from "./experience.mjs"

const get=async name=>JSON.parse(await readFile(name+".json"))
const unpack=async file=>JSON.parse(gunzipSync(await readFile(file+".json.gz")))
const prior=(await get("prior")).rates
const report={}
for(const name of ["first","second"]){
  const views=(await unpack(name+"-inputs")).records,proofs=(await unpack(name+"-audit")).records
  const records=(await unpack(name+"-replay")).logs
  const stats={rows:0,compared:0,pairedIDs:0,wrongApp:0,oldVersion:0,deduplicated:0,unlearned:0,blockedFuture:0,upgradeReset:0}
  for(const [series,rounds] of views.entries()){
    // Play each application alone. Other applications and future groups cannot participate.
    for(const app of ["form","queue"]){
      const bank=new Experience(),pending=[]
      for(const [t,requests] of rounds.entries()){
        const rows=requests.filter(r=>r.scope.app===app),scope=rows[0].scope
        bank.begin(t,[scope])
        for(const entry of pending.filter(e=>e.proof.available===t)){
          const {obs,proof}=entry
          const status=bank.accept(obs,proof)
          if(obs.scope.version!==scope.version){assert.equal(status,"retired");stats.oldVersion++}
          else if(proof.verdict==="unknown"){assert.equal(status,"unresolved");stats.unlearned++}
          else assert.equal(status,"accepted")
          assert.equal(bank.accept(obs,proof),"unbound");stats.deduplicated++
        }
        const profile=bank.profile(scope)
        if(app==="form" && t===12){assert.equal(profile.latest,-1);assert.equal(profile.bins.flat().reduce((s,n)=>s+n,0),0);stats.upgradeReset++}
        const actual=estimate({prior,batches:[{scope,rows,round:t,profile}]}).results[0]
        for(const [j,obs] of rows.entries()){
          const i=requests.indexOf(obs)
          const other=requests.findIndex(r=>r.request===obs.request && r.scope.app!==app)
          assert.ok(other>=0);stats.rows++
          if(app==="form")stats.pairedIDs++
          assert.deepEqual(actual[j],records[series].timeline[t].results[i]);stats.compared++
          if(obs.notification!==null)continue
          const proof=proofs[series][t][i]
          bank.register(obs,actual[j]);const snapshot=bank.snapshot()
          assert.equal(bank.accept(obs,proofs[series][t][other]),"identity");stats.wrongApp++
          assert.equal(bank.accept(obs,proof),"timing");stats.blockedFuture++
          assert.deepEqual(bank.snapshot(),snapshot);pending.push({obs,proof})
        }
      }
    }
  }
  report[name]=stats
}
if(process.argv[2]==="record")await writeFile("isolation.json",JSON.stringify(report,null,2)+"\n",{flag:"wx"})
else assert.deepEqual(report,await get("isolation"))
console.log(report)
