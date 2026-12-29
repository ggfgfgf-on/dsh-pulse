// One disposable process owns all application I/O. The other owns the controller.
import {fork} from "node:child_process"
import {once} from "node:events"
import {mkdtemp,rm,writeFile,mkdir} from "node:fs/promises"
import {basename,dirname,join} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {SaveGuard} from "../../authoring/business.js"
import {openService} from "./office-service.mjs"
import {fixture} from "../handoff/service.mjs"

const job=fixture()
const trials=["before-fence","settled-offline","after-fence","settled-first","partly-written","cancel-before-send","database-replaced"]
if(process.argv[2]==="--fixture"){
  const [, , ,dir,fault]=process.argv
  assert.ok(process.send&&dirname(dir)===tmpdir()&&/^pulse-stop-[A-Za-z0-9_-]+$/.test(basename(dir)))
  const app=openService(join(dir,fault==="database-replaced"?"other.db":"orders.db"))
  const service=app.business.adapter(job,{queueOnly:true,ttlMs:30000})
  process.once("disconnect",()=>{app.db.close();process.exit(0)})
  process.on("message",({n,op,args})=>{
    if(op==="requestStop"&&fault==="before-fence")process.exit(82)
    let answer
    if(op==="settle"){
      const ticket=app.business.receipt({...job,step:args,attempt:1})?.ticket
      answer=ticket?app.business.settle(ticket):"no-request"
    }else if(op==="totals"){
      answer={writes:app.count(),operations:app.db.prepare("SELECT count(*) n FROM pulse_journal").get().n,
        fences:app.db.prepare("SELECT count(*) n FROM pulse_cancelled").get().n}
    }else{
      assert.ok(["dispatch","read","resolve","requestStop","inspectStop"].includes(op))
      answer=service[op](args)
    }
    if(op==="requestStop"&&fault==="after-fence")process.exit(83)
    process.send({n,answer})
  })
  process.send({journal:service.journal,signature:service.signature})
}else{
  async function connect(dir,fault,events){
    const p=fork(new URL(import.meta.url),["--fixture",dir,fault],{windowsHide:true,execArgv:["--no-warnings"]})
    const ended=once(p,"exit"),pending=new Map();let id=0
    p.on("exit",()=>{for(const task of pending.values())task.reject(Error("peer lost"));pending.clear()})
    try{
      const [meta]=await once(p,"message",{signal:AbortSignal.timeout(5000)})
      p.on("message",({n,answer})=>pending.get(n)?.resolve(answer))
      async function send(op,args){
        assert.ok(p.connected);events.push(op);const n=++id,j=Promise.withResolvers();pending.set(n,j)
        const timer=setTimeout(()=>j.reject(Error("fixture timeout")),4000)
        try{p.send({n,op,args},err=>{if(err)j.reject(err)});return await j.promise}
        finally{clearTimeout(timer);pending.delete(n)}
      }
      function call(name){return ({signal,...args})=>{signal?.throwIfAborted();return send(name,args)}}
      const adapter={...meta,dispatch:call("dispatch"),read:call("read"),resolve:call("resolve"),requestStop:call("requestStop"),inspectStop:call("inspectStop")}
      const close=async()=>{
        if(p.connected)p.disconnect()
        const timer=setTimeout(()=>p.kill(),2500)
        try{const [code]=await ended;return code}finally{clearTimeout(timer)}
      }
      return {send,adapter,close}
    }catch(e){p.kill();await ended;throw e}
  }
  async function trial(name){
    const dir=await mkdtemp(join(tmpdir(),"pulse-stop-")),file=join(dir,"controller.db"),events=[]
    let guard,peer,prompts=0,exit,breakpoint=0
    const req=()=>({...job,adapter:peer.adapter,approve:()=>{prompts++;return true}})
    try{
      guard=new SaveGuard(file);peer=await connect(dir,name==="settled-offline"?"before-fence":["before-fence","after-fence"].includes(name)?name:"normal",events)
      if(name==="cancel-before-send"){
        const local=await guard.requestStop(req());assert.equal(local.reason,"no-reservation")
        assert.equal((await guard.run(req())).status,"stopped")
      }else{
        assert.equal((await guard.run(req())).status,"pending")
        if(["settled-first","partly-written"].includes(name))assert.equal(await peer.send("settle",1),"applied")
        if(name==="partly-written"){
          assert.equal((await guard.recover(req())).status,"advanced")
          assert.equal((await guard.run(req())).status,"pending")
        }
      }
      let initial
      if(name==="database-replaced"){guard.stop(job);initial={fenced:false}}
      else initial=await guard.requestStop(req())
      guard.close();exit=await peer.close();peer=null
      assert.equal(exit,["before-fence","settled-offline"].includes(name)?82:name==="after-fence"?83:0)
      if(exit)assert.equal(initial.fenced,false)
      if(name==="settled-offline"){
        const service=await connect(dir,"normal",events)
        try{assert.equal(await service.send("settle",1),"applied")}finally{await service.close()}
      }
      guard=new SaveGuard(file);breakpoint=events.length
      if(name==="database-replaced"){
        peer=await connect(dir,name,events);const wrong=await guard.retryStop(req())
        assert.equal(wrong.reason,"journal-changed");assert.equal(wrong.fenced,false)
        assert.equal((await peer.send("totals")).fences,0);await peer.close();peer=null
      }
      peer=await connect(dir,"normal",events)
      const probe=await guard.inspectStop(req())
      const retry=["before-fence","settled-offline","database-replaced"].includes(name)
      assert.equal(probe.status,retry?"pending":"stopped")
      if(retry)assert.equal(probe.reason,"stop-unconfirmed")
      const final=retry?await guard.retryStop(req()):probe
      const none=name==="cancel-before-send",partial=["settled-first","settled-offline","partly-written"].includes(name)
      assert.equal(final.status,"stopped");assert.equal(final.fenced,!none);assert.equal(final.completed,Number(partial))
      assert.equal((await guard.run(req())).status,"stopped")
      const late=await peer.send("settle",name==="partly-written"?2:1)
      assert.equal(late,none?"no-request":["settled-first","settled-offline"].includes(name)?"applied":"refused")
      const totals=await peer.send("totals")
      assert.equal(totals.writes,Number(partial));assert.equal(totals.operations,none?0:name==="partly-written"?2:1)
      assert.equal(prompts,totals.operations);assert.ok(!events.slice(breakpoint).includes("dispatch"))
      const recovered=await guard.inspectStop(req());assert.deepEqual(recovered,final)
      return {name,exit,firstFence:initial.fenced,probe:probe.status,retry,final:final.reason,late,approvals:prompts,
        writes:totals.writes,fences:totals.fences,operations:totals.operations,afterRestart:events.slice(breakpoint)}
    }finally{guard?.close();if(peer)await peer.close();await rm(dir,{force:true,recursive:true,maxRetries:6,retryDelay:100})}
  }
  const rows=[]
  for(const name of trials){const row=await trial(name);rows.push(row);console.log(name,row.probe,row.final,row.writes)}
  if(process.argv.includes("--record")){
    const dir=new URL("../../results/stop-transport/",import.meta.url);await mkdir(dir,{recursive:true})
    await writeFile(new URL("replay.json",dir),JSON.stringify({mode:"local IPC, isolated SQLite",rows},null,2)+"\n",{flag:"wx"})
  }
}
