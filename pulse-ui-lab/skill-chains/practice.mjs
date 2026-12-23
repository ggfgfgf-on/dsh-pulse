// A separate, read-only SQLite connection supplies receipts. State transitions
// are committed by the fixture before opening the host; pages cannot attest.
import {DatabaseSync} from "node:sqlite"
import assert from "node:assert/strict"
import {join} from "node:path"
import {spawnSync} from "node:child_process"
import {fileURLToPath} from "node:url"
import {readFile,writeFile} from "node:fs/promises"
import {hostAt,withTemp,twoSkills,steps,action,sample} from "./support.mjs"

const [mode,dir]=process.argv.slice(2)
const dbfile=tmp=>join(tmp,"independent.sqlite")
const anchor=number=>({key:"fixture-private-"+number,instance:"instance-"+number,role:"row"})
const unit=tmp=>join(tmp,"workspace-16")
function build(tmp){
  const db=new DatabaseSync(dbfile(tmp))
  try{
    db.exec(`CREATE TABLE screen (run INTEGER, revision INTEGER, state TEXT, PRIMARY KEY (run,revision));
      CREATE TABLE log (run INTEGER, revision INTEGER, key TEXT, instance TEXT, role TEXT, state TEXT, PRIMARY KEY (run,revision));`)
    const render=db.prepare("INSERT INTO screen VALUES(?,?,?)")
    const attest=db.prepare("INSERT INTO log VALUES(?,?,?,?,?,?)")
    for(let n=1;n<=16;n++){
      const t=anchor(n)
      db.exec("BEGIN IMMEDIATE")
      for(const [i,value] of ["loading","ready"].entries()){
        render.run(n,i+1,value)
        if(n===2&&i===1)continue
        attest.run(n,i+1,n===3?"foreign":t.key,t.instance,t.role,n===4&&i===1?"rejected":value)
      }
      db.exec("COMMIT")
    }
  }finally{db.close()}
}
async function exercise(tmp,stage){
  const host=await hostAt(unit(tmp),"workspace-A")
  const db=new DatabaseSync(dbfile(tmp),{readOnly:true})
  const cfg={run:1,version:"1",account:"space",generation:1}
  const service=host.ctx.get("pulseObservations")
  const remove=service.registerReader({name:"inventory",open:async()=>{
    const n=cfg.run,binding={instance:"app-"+process.pid,context:cfg.account,version:cfg.version}
    const generation=cfg.generation;let cursor=0
    return {generation,operation:"inspect",binding,
      async read(){
        const row=db.prepare("SELECT revision,state FROM screen WHERE run=? AND revision=?").get(n,++cursor)
        return {binding,revision:row.revision,items:[{...anchor(n),state:row.state}]}
      },
      async audit({after}){return {generation,binding,after,events:[]}},
      async attest({signal}){
        signal.throwIfAborted()
        const events=db.prepare("SELECT key,instance,role,state,revision FROM log WHERE run=? ORDER BY revision").all(n)
        return {binding:n===5?{...binding,context:"wrong"}:binding,generation:n===6?99:generation,number:n,events}
      }
    }
  }})
  const issue=async(n,record=true)=>{
    cfg.run=n;const ticket=await host.grant("api inventory"+(record?" history":""))
    assert.equal(ticket.practice,record)
    return {scene:ticket.scene,stream:{source:ticket.source,initial:anchor(n),durationMs:1800,limit:3}}
  }
  const perform=async n=>host.chain({action:"practice",steps,...await issue(n)})
  const list=()=>host.chain({action:"list"})
  try{
    assert.equal((await list()).sources.length,0)
    if(stage==="prepare"){
      await twoSkills(host)
      await assert.rejects(host.chain({action:"practice",steps,...await issue(1,false)}))
      await assert.rejects(host.chain({action:"practice",steps,...await issue(1),verified:true}))
      const one=await perform(1);assert.equal(one.practice.accepted,1)
      const dup=await perform(1);assert.equal(dup.practice.duplicates,1)
      for(const n of [2,3,4,5,6]){
        const bad=await perform(n);assert.equal(bad.value,null);assert.equal(bad.status,"handoff");assert.equal(bad.practice.streak,0)
      }
      for(const n of [7,8,9])assert.equal((await perform(n)).practice.eligible,false)
      assert.equal((await list()).proposals.length,0)
      const held=await issue(10);assert.ok(held.stream.source)
      // Terminate with an unconsumed grant. The next process must have no such source.
      process.exit(39)
    }
    if(stage==="adopt"){
      const earned=await perform(10);assert.equal(earned.practice.eligible,true);assert.equal(earned.practice.accepted,5)
      const offered=await list();assert.equal(offered.proposals.length,1);assert.equal(offered.total,0)
      const proposal=offered.proposals[0].proposal
      const draft=await host.chain({action:"draft",id:"inventory-check",description:"Read item readiness",base:"new",proposal})
      assert.equal(draft.active,null);assert.equal(draft.runnable,false)
      await assert.rejects(host.chain(action(draft,"activate")))
      const checked=await host.chain(action(draft,"test"));assert.equal(checked.lastCheck.passed,3)
      const active=await host.chain(action(checked,"activate"));assert.equal(active.active,1)
      const first=await host.chain(action(active,"review",{stream:(await issue(11)).stream}))
      assert.equal(first.practice.accepted,1);assert.equal(first.verified,false)
      const explicit=await host.chain(action(active,"review",{stream:sample()}))
      assert.equal(explicit.mode,"replay");assert.ok(!explicit.practice)
      await host.chain({action:"dismiss",proposal});assert.equal((await list()).proposals.length,0)
      return
    }
    const current=await host.chain({action:"read",id:"inventory-check"})
    assert.equal(current.active,1);assert.equal(current.version.stats.accepted,1)
    const reused=await host.chain(action(current,"review",{stream:(await issue(12)).stream}))
    assert.equal(reused.practice.accepted,2);assert.equal(reused.practice.distinctSessions,"2+")
    const checkKind=await issue(13,false)
    const noStats=await host.chain(action(current,"review",{stream:checkKind.stream}))
    assert.equal(noStats.status,"done");assert.ok(!noStats.practice)
    for(const [field,extra] of [["account","other"],["generation",2],["version","2"]]){
      const saved=cfg[field];cfg[field]=extra
      const wrong=await issue(14);assert.notEqual(wrong.scene,current.scene)
      await assert.rejects(host.chain(action(current,"review",{stream:wrong.stream})))
      await host.command("stop");cfg[field]=saved
    }
    assert.equal((await host.chain({action:"read",id:current.id})).version.stats.accepted,2)
    const table=host.ctx.storageDomain.get("pulse_review_chains")
    const stored=JSON.stringify([...[...table.table("plans").entries()].map(r=>r[1]),...[...table.table("practice").entries()].map(r=>r[1])])
    assert.doesNotMatch(stored,/fixture-private-|instance-|"source"|"observation"|"frames"|"revisions"/)
    assert.ok(!stored.includes(checkKind.stream.source))
    return {freshAfterExit:true,conflicts:5,duplicates:1,verifiedDemos:5,eligibleAfterSessions:2,adopted:1,
      activeEvidence:reused.practice.accepted,foreignBindingsStopped:3,rawTargetRetained:false,practiceReplays:0}
  }finally{remove();db.close();await host.close()}
}
if(mode==="prepare"||mode==="adopt")await exercise(dir,mode)
else await withTemp(async tmp=>{
  build(tmp)
  for(const [kind,status] of [["prepare",39],["adopt",0]]){
    const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),kind,tmp],{stdio:"inherit",timeout:26000})
    assert.equal(child.status,status)
  }
  const result=await exercise(tmp,"resume")
  const other=await hostAt(unit(tmp),"workspace-B")
  try{const blocked=await other.chain({action:"list"});assert.equal(blocked.total,0);assert.equal(blocked.proposals.length,0)}
  finally{await other.close()}
  const file="practice.json"
  if(mode==="record")await writeFile(file,JSON.stringify(result,null,2)+"\n",{flag:"wx"})
  else assert.deepEqual(JSON.parse(await readFile(file)),result)
  console.log(result)
})
