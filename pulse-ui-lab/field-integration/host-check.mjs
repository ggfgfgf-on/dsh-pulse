import assert from "node:assert/strict"
import {mkdtemp,rm,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join,resolve} from "node:path"
import {pathToFileURL} from "node:url"
import {randomUUID} from "node:crypto"
import {open} from "../authoring/host.mjs"

const root=await mkdtemp(join(tmpdir(),"pulse-integration-"))
const host=await open(root,"fixture:structured"),{ctx,agent}=host
const signal=AbortSignal.timeout(60000)
const command=rawInput=>ctx.commands.find(agent,"pulse").handler({rawInput,agent,signal})
async function invoke(name,args={},who=agent){
  const calls=[{type:"tool-call",id:randomUUID(),name,arguments:JSON.stringify(args)}]
  const reply=(await ctx.tools.execute({agent:who,signal,calls})).results[0].result
  if(reply.isError)throw Error(reply.error?.message??"rejected")
  return reply.value
}
const sense=(action,more={},who)=>invoke("pulse_sense",{action,...more},who)
const sample=(source,more={})=>sense("sample",{mode:"once",durationMs:400,source,...more})
const page=script=>invoke("browser_evaluate",{script})
async function allow(cmd){
  const result=await command("listen "+cmd);assert.equal(result.kind,"success",result.text)
  const rows=(await sense("list")).sources;assert.equal(rows.length,1);assert.equal(rows[0].reviewMode,"pull")
  return rows[0].source
}
const binding={instance:"app-1",version:"1",context:"sample"}
let revision=1,items=[{key:"task-a",role:"button",state:"busy",label:"Start"}]
const api={name:"jobs",async open(){return {binding,async read({signal}){
  signal.throwIfAborted();return {binding:{...binding},revision,items:structuredClone(items)}
}}}}
const records=[]
let active=false,dispose
async function example(kind,source,expected){
  const draft=await host.call({action:"draft",id:kind,base:"new",kind:"skill",description:"read sample",source,
    examples:[{name:"fixture",input:{observation:{values:{structure:{items}}},memory:null,meta:{seq:1}},expected}]})
  const checked=await host.call({action:"test",id:kind,base:draft.tag,rev:1});assert.equal(checked.lastCheck.failed,null)
  return host.call({action:"activate",id:kind,base:checked.tag,rev:1})
}
async function readSkill(kind,model,cmd){
  const source=await allow(cmd)
  return host.call({action:kind,id:model.id,base:model.tag,rev:1,stream:{source,limit:2,durationMs:1100,channels:["structure"]}})
}
const fixture=()=>page("document.documentElement.dataset.pulseVersion='1';document.documentElement.dataset.pulseContext='sample';document.documentElement.dataset.pulseRevision='1';document.body.innerHTML='<button data-pulse-id=task-a data-pulse-state=busy>Start</button><input value=excluded><button hidden>Hidden</button><a data-pulse-private href=/hidden>Private</a><div data-pulse-id=outer style=display:none>off</div>';true")
const trace=async(name,fn)=>{await fn();records.push(name);console.log("ok",name)}
const extension=pathToFileURL(resolve(process.env.DSH_INSTALL_DIR,"../../extensions/dsh-mdl-browser/lib/index.js"))
try{
  await ctx.plugin(await import(extension))
  assert.equal((await invoke("browser_status")).open,false)
  const info=await invoke("browser_open",{mode:"playwright",headless:true});active=true;assert.equal(info.url,"about:blank")
  await fixture()
  const initial=await sense("list");assert.equal(initial.structured.browser,true);assert.deepEqual(initial.sources,[])
  dispose=ctx.get("pulseObservations").registerReader(api)
  assert.deepEqual((await sense("list")).structured.adapters,["jobs"])
  const review=await example("read-summary","({observation:o})=>({status:'done',value:o.values.structure.items[0].state})",{status:"done",value:"busy"})
  const watch=await example("observe-queue","({observation:o})=>({status:'done',memory:null,value:o.values.structure.items[0].key})",{status:"done",memory:null,value:"task-a"})
  for(const cmd of ["dom","api jobs"]){
    await trace(cmd+" limits",async()=>{
      const ticket=await allow(cmd)
      await assert.rejects(sample(ticket,{channels:["text","structure"]}))
      await assert.rejects(sample(ticket,{tags:true}))
      await assert.rejects(sense("sample",{mode:"once",source:ticket},{id:"other"}))
      const r=await sample(ticket);assert.equal(r.verified,false);assert.equal(r.values.structure.items.length,1)
      const item=r.values.structure.items[0];assert.equal(item.key,"task-a");assert.equal(item.state,"busy");assert.ok(!item.label)
      assert.ok(!JSON.stringify(r).match(/Start|Private|hidden|excluded|about:blank/))
      await assert.rejects(sample(ticket))
    })
    await trace(cmd+" labels",async()=>{
      const ticket=await allow(cmd+" text");const r=await sample(ticket)
      assert.deepEqual(r.values.text,[{key:"task-a",label:"Start"}])
      const minimal=await sample(await allow(cmd+" text"),{channels:["structure"]});assert.ok(!minimal.values.text)
    })
    await trace(cmd+" review",async()=>{const r=await readSkill("review",review,cmd);assert.equal(r.value,"busy");assert.equal(r.mode,"pull")})
    await trace(cmd+" watch",async()=>{const r=await readSkill("watch",watch,cmd);assert.equal(r.value,"task-a")})
    await trace(cmd+" stop",async()=>{const t=await allow(cmd);await command("stop");await assert.rejects(sample(t))})
  }
  await trace("document reordering",async()=>{
    const ticket=await allow("dom");await page("document.body.insertAdjacentHTML('afterbegin','<button data-pulse-id=task-b>Start</button>');true")
    const items=(await sample(ticket)).values.structure.items;assert.deepEqual(items.map(i=>i.key),["task-b","task-a"])
    await fixture()
  })
  await trace("DOM duplicate identity",async()=>{
    const t=await allow("dom");await page("document.body.append(document.querySelector('button').cloneNode(true));true")
    await assert.rejects(sample(t));await fixture()
  })
  await trace("app binding and unload",async()=>{
    const t=await allow("api jobs");binding.version="2";await assert.rejects(sample(t));binding.version="1"
    const old=await allow("api jobs");dispose();await assert.rejects(sample(old));dispose=ctx.get("pulseObservations").registerReader(api)
  })
  await trace("navigation and version",async()=>{
    for(const code of ["document.documentElement.dataset.pulseVersion='2'","document.documentElement.dataset.pulseContext='changed'","location.hash='switched'"]){
      await fixture();const t=await allow("dom");await page(code);await assert.rejects(sample(t))
    }
  })
  await page("history.replaceState(null,'','about:blank');true")
  await trace("provider unavailable",async()=>{const t=await allow("dom");await invoke("browser_close");active=false;await assert.rejects(sample(t))})
  assert.deepEqual((await sense("list")).sources,[])
  if(process.argv[2]==="record")await writeFile("host-check.json",JSON.stringify({version:1,records},null,2),{flag:"wx"})
}finally{
  dispose?.();if(active)await invoke("browser_close").catch(()=>{})
  await host.close();await rm(root,{recursive:true,force:true,maxRetries:4})
}
