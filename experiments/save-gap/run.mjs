import assert from "node:assert/strict"
import {mkdir,mkdtemp,rm,readFile,writeFile,lstat} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {createHash} from "node:crypto"
import {DatabaseSync} from "node:sqlite"
import {SaveGuard} from "../../authoring/save-guard.js"
import {withOffice,cutBeforeWitness} from "./host.mjs"

const flags=process.argv.slice(2)
if(process.platform!=="win32"||flags[0]!=="--isolated-office"||flags.length>2||
    flags[1]!==undefined&&!["--smoke","--record"].includes(flags[1]))throw Error("Expected --isolated-office [--smoke | --record]")
const smoke=flags[1]==="--smoke",record=flags[1]==="--record"
const destination=new URL("../../results/save-gap-dev/runs.json",import.meta.url)
const files=["authoring/save-guard.js","authoring/handoff-ledger.js","authoring/handoff.js","authoring/sense/structured.js",
  "experiments/flow/office.py","package-lock.json",...["run.mjs","cut.mjs","host.mjs","office.py","GapOffice.cs","PROTOCOL.zh.md"].map(n=>"experiments/save-gap/"+n)]
async function pins(){
  const out={}
  for(const n of files)out[n]=createHash("sha256").update(await readFile(new URL("../../"+n,import.meta.url))).digest("hex")
  return out
}
function snapshots(name,grid){
  const rows=grid.slice(1).map(r=>Object.fromEntries(grid[0].map((k,c)=>[k,r[c]])))
  const make=(instance,source)=>({binding:{instance,context:"gap",version:"1"},
    revision:source==="doc"&&rows.find(r=>r.key==="K2").value==="saved2"?2:1,
    rows:rows.map(({key,instance,value})=>({key,instance,value:source==="doc"?value:
      key==="K2"&&source==="right"?"saved2":"old"+key.at(-1)}))})
  return {left:make("left","left"),right:make("right","right"),target:make(name,"doc")}
}
function inspectIntent(file){
  const db=new DatabaseSync(file,{readOnly:true})
  try{
    const rows=db.prepare("SELECT state, step, attempt FROM handoff_intent").all()
    assert.equal(rows.length,1);assert.equal(rows[0].step,1);assert.equal(rows[0].attempt,1)
    return rows[0].state
  }finally{db.close()}
}
const elapsed=start=>Math.round((performance.now()-start)*1000)/1000
async function trial(ask,app,layout,condition){
  const start=performance.now(),dir=await mkdtemp(join(tmpdir(),"pulse-guard-")),file=join(dir,"handoff.sqlite")
  const trace=[]
  const note=(phase,details={})=>trace.push({phase,at:elapsed(start),...details})
  let approving=0,dispatches=0,queries=0,owner=7,saved,permit=true
  try{
    const {serial,created}=await ask("new",app+layout),name="doc"+serial
    const job={scope:"lab",operation:"op"+serial,owner,tables:snapshots(name,created)}
    const adapter={
      async read({signal}){
        const {rows}=await ask("read");signal.throwIfAborted()
        return {owner,tables:snapshots(name,rows)}
      },
      async dispatch(intent,{signal}){
        dispatches++;assert.equal(dispatches,1);signal.throwIfAborted()
        assert.equal(inspectIntent(file),"intent");note("reserved")
        saved=await ask("save",intent)
        const expected=structuredClone(created)
        const key=expected[0].indexOf("key"),column=expected[0].indexOf("value"),row=expected.findIndex(r=>r[key]==="K2")
        assert.equal(row+1,saved.row);assert.equal(column+1,saved.column)
        expected[row][column]="saved2";assert.deepEqual(saved.rows,expected)
        const disk=await ask("read");assert.deepEqual(disk.rows,expected);assert.equal(disk.witness,0)
        note("disk-before-witness",{witness:disk.witness,row:saved.row,column:saved.column})
      },
      async resolve({signal,...query}){
        queries++;const reply=await ask("receipt",query);signal.throwIfAborted();return reply
      }
    }
    function approve(intent){
      approving++;assert.equal(intent.key,"K2");assert.ok(permit);permit=false;return true
    }
    const exit=await cutBeforeWitness(dir,{...job,adapter,approve})
    note("interrupted",{exit})
    const reread=await ask("reopen")
    assert.deepEqual(reread.rows,saved.rows);assert.equal(reread.witness,0)
    assert.equal(inspectIntent(file),"intent");note("reopened",{witness:reread.witness})
    async function run(phase,request=job,recovery=true){
      const guard=new SaveGuard(file)
      try{
        const result=await guard[recovery?"recover":"run"]({...request,adapter,approve})
        note(phase,{result});assert.equal(result.dispatched,false);return result
      }finally{guard.close()}
    }
    if(condition==="lost")await ask("forget")
    const missing=await run("missing");assert.equal(missing.reason,"missing-receipt")
    // A new proposal would be a no-op by value. It must not silently bypass the old intent.
    const other={...job,operation:"new"+serial,tables:snapshots(name,saved.rows)}
    assert.equal((await run("renamed",other,false)).reason,"document-pending")
    if(condition==="wrong"){
      await ask("release","wrong")
      assert.equal((await run("mismatch")).reason,"receipt-mismatch")
      assert.equal((await run("after-mismatch",other,false)).reason,"document-pending")
    }
    if(condition!=="lost"){
      if(condition==="takeover")owner++
      await ask("release","original");note("released",{owner})
    }
    const result=await run("recheck")
    const confirmed=condition==="late"||condition==="wrong"
    assert.equal(result.status,confirmed?"done":"pending")
    assert.equal(result.reason,confirmed?"verified":condition==="lost"?"missing-receipt":"owner-changed")
    const sealed=inspectIntent(file);assert.equal(sealed,confirmed?"applied":"intent")
    if(!confirmed)assert.equal((await run("held",{...other,owner},false)).reason,"document-pending")
    const final=await ask("read");assert.deepEqual(final.rows,reread.rows)
    assert.equal(approving,1);assert.equal(dispatches,1)
    note("final",{witness:final.witness,ledger:sealed})
    return {serial,app,layout,condition,created,reopened:reread.rows,final:final.rows,trace,
      approvals:approving,dispatches,queries,elapsedMs:elapsed(start)}
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:6,retryDelay:200})}
}

if(record){
  const folder=new URL("./",destination)
  await mkdir(folder,{recursive:true})
  assert.equal((await lstat(folder)).isSymbolicLink(),false)
  const exists=await lstat(destination).then(()=>true,error=>{if(error.code==="ENOENT")return false;throw error})
  assert.equal(exists,false,"Choose a fresh results directory; the earlier trial is retained")
}
const before=await pins()
const report=await withOffice(async(versions,ask)=>{
  const rows=[]
  for(const app of ["excel","word"])for(const layout of ["A","B"])for(const c of smoke?["late"]:["lost","late","wrong","takeover"]){
    const sample=await trial(ask,app,layout,c);rows.push(sample)
    console.log(app,layout,c,sample.trace.at(-1).ledger,sample.elapsedMs)
  }
  return {schema:1,smoke,versions,scripted:true,nativeBusinessReceipt:false,files:before,rows}
})
assert.deepEqual(await pins(),before)
if(record)await writeFile(destination,JSON.stringify(report,null,1)+"\n",{flag:"wx"})
console.log("verified",report.rows.length,"trials")
