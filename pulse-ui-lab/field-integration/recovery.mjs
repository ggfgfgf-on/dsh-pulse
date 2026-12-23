// Deliberate process exit after the application commits, before Pulse can read.
import assert from "node:assert/strict"
import {spawnSync} from "node:child_process"
import {mkdtemp,rm,writeFile,readFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {DatabaseSync} from "node:sqlite"
import {open} from "../authoring/host.mjs"

const [mode,tmp]=process.argv.slice(2)
const appPath=dir=>join(dir,"disposable.sqlite")
function commit(db,number,ok){
  db.exec("BEGIN IMMEDIATE")
  const key="row-"+number
  db.prepare("INSERT INTO jobs(id,value) VALUES(?,?)").run(key,"before")
  db.prepare("INSERT INTO requests VALUES(?,?,1)").run(number,key)
  if(ok)db.prepare("UPDATE jobs SET value='after' WHERE id=?").run(key)
  db.prepare("INSERT INTO receipts VALUES (?,?,?)").run(number,key,ok?"applied":"refused")
  db.exec("COMMIT")
}
function app(dir){
  const db=new DatabaseSync(appPath(dir));db.exec(`
    CREATE TABLE jobs(id TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE requests(id INTEGER PRIMARY KEY,target TEXT UNIQUE,attempts INTEGER);
    CREATE TABLE receipts(id INTEGER PRIMARY KEY,target TEXT,result TEXT);
    CREATE TABLE changes(target TEXT);
    CREATE TRIGGER record AFTER UPDATE OF value ON jobs BEGIN INSERT INTO changes VALUES(NEW.id); END;`)
  for(let i=1;i<=16;i++)commit(db,i,true)
  db.close()
}
async function session(dir,workspace,fn){
  const host=await open(join(dir,"domain"),workspace),{ctx,agent}=host
  const signal=AbortSignal.timeout(10000),binding={instance:"process-"+process.pid,version:"v1",context:"accountA"}
  const db=new DatabaseSync(appPath(dir),{readOnly:true})
  const cfg={epoch:1,binding,readLog:[],fault:null}
  const dispose=ctx.get("pulseObservations").registerReader({name:"inbox",open:async()=>({
    binding:{...binding},generation:cfg.epoch,operation:"update",
    async read(){return {binding,items:[],revision:0}},
    async audit({after,limit,signal}){
      cfg.readLog.push(after);signal.throwIfAborted()
      const rows=db.prepare(`SELECT r.id number,r.target,r.attempts,j.value final,a.target owner,a.result,
        (SELECT count(*) FROM changes c WHERE c.target=j.id) changes
        FROM requests r JOIN jobs j ON r.target=j.id LEFT JOIN receipts a ON a.id=r.id
        WHERE r.id>? ORDER BY r.id LIMIT ?`).all(after,limit)
      const events=rows.map(({owner,result,...r})=>({...r,receipt:result?{target:owner,result,number:r.number}:null}))
      if(cfg.fault)cfg.fault(events)
      return {binding,generation:cfg.epoch,after,events}
    }
  })})
  const call=arg=>ctx.tools.get("pulse_sense",agent).execute(arg,{agent,signal})
  const command=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
  const read=async(history=true)=>{
    const grant=await command("listen api inbox"+(history?" history":""));assert.equal(grant.kind,"success",grant.text)
    const source=(await call({action:"list"})).sources[0].source
    const r=await call({action:"sample",mode:"once",source,durationMs:1800});assert.equal(r.verified,false)
    return r.history
  }
  try{
    assert.deepEqual((await call({action:"list"})).sources,[])
    assert.match((await command("listen sources")).text,/inbox/)
    assert.equal(await read(false),undefined);assert.deepEqual(cfg.readLog,[])
    return await fn(cfg,read)
  }finally{dispose();db.close();await host.close()}
}
if(mode==="interrupted"){
  await session(tmp,"A",async(cfg,read)=>{
    const s=await read();assert.equal(s.applied,16);assert.equal(s.estimate,17/18)
    const db=new DatabaseSync(appPath(tmp));for(let i=17;i<=32;i++)commit(db,i,false)
    process.exit(37)
  })
}else{
  const dir=await mkdtemp(join(tmpdir(),"pulse-journal-"))
  try{
    app(dir)
    const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),"interrupted",dir],{stdio:"inherit",timeout:20000})
    assert.equal(result.status,37)
    const report={}
    await session(dir,"A",async(cfg,read)=>{
      for(const patch of [ev=>{ev[2].changes=2},ev=>{ev[2].attempts=2},ev=>{ev[2].receipt.target="other"},
        ev=>{ev[2].number++},ev=>{ev[2].final="after"}]){cfg.fault=patch;await assert.rejects(read())}
      assert.deepEqual(cfg.readLog,Array(5).fill(16));report.rejected=5
      cfg.fault=ev=>{ev[3].receipt=null};const partial=await read()
      assert.equal(partial.reason,"pending");assert.equal(partial.estimate,null);assert.equal(partial.refused,3)
      cfg.fault=null;const fresh=await read();assert.equal(cfg.readLog.at(-1),19)
      assert.equal(fresh.applied,16);assert.equal(fresh.refused,16);assert.equal(fresh.drift,true);assert.equal(fresh.estimate,null)
      assert.deepEqual(await read(),fresh);assert.equal(cfg.readLog.at(-1),32)
      report.recovered=fresh;report.cursors=cfg.readLog.slice()
      cfg.binding.context="accountB";await read();assert.equal(cfg.readLog.at(-1),0)
      cfg.binding.context="accountA";cfg.binding.version="v2";cfg.epoch=2;cfg.fault=ev=>{ev.length=0}
      const upgraded=await read();assert.equal(cfg.readLog.at(-1),0);assert.equal(upgraded.applied,0)
      cfg.epoch=1;cfg.binding.version="v1";await assert.rejects(read(),/过期/);report.retired=true
    })
    await session(dir,"B",async(cfg,read)=>{await read();assert.deepEqual(cfg.readLog,[0]);report.workspaceIsolated=true})
    const db=new DatabaseSync(appPath(dir),{readOnly:true})
    report.writes=db.prepare("SELECT count(*) n FROM changes").get().n;assert.equal(report.writes,16)
    assert.equal(db.prepare("SELECT sum(attempts) n FROM requests").get().n,32);db.close()
    if(mode==="record")await writeFile("recovery.json",JSON.stringify(report,null,2)+"\n",{flag:"wx"})
    else assert.deepEqual(JSON.parse(await readFile("recovery.json")),report)
    console.log(report)
  }finally{await rm(dir,{force:true,recursive:true,maxRetries:4})}
}
