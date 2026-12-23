import assert from "node:assert/strict"
import {mkdtemp,rm,writeFile,readFile} from "node:fs/promises"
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
import {follow} from "./follow.mjs"
const extension=pathToFileURL(resolve(process.env.DSH_INSTALL_DIR,"../../extensions/dsh-mdl-browser/lib/index.js"))
const anchor={key:"record-a",role:"button",instance:"item-1",sourceId:"sample",revision:1,version:"1",start:[10,20,60,50]}
const data={sourceId:"sample",version:"1",revision:1,items:[{role:"button",key:"record-a",instance:"item-1",state:"ready",box:anchor.start}]}
const input={observation:{values:{structure:data}},memory:anchor,meta:{seq:1}}
const source=follow.toString(),expected=follow(input)
const report={matched:0,stopped:0,probes:[]};let active=false
try{
  await ctx.plugin(await import(extension));const info=await invoke("browser_open",{mode:"playwright",headless:true})
  active=true;assert.equal(info.url,"about:blank")
  const draft=await host.call({action:"draft",base:"new",id:"bind-layout",kind:"skill",source,
    description:"Recheck a selected item across layout changes",examples:[{name:"start",input,expected}]})
  const tested=await host.call({action:"test",id:draft.id,base:draft.tag,rev:1});assert.equal(tested.lastCheck.failed,null)
  const live=await host.call({action:"activate",id:draft.id,base:tested.tag,rev:1})
  const html=["<style>body{height:2400px;margin:0;padding-top:242px}button{display:block;width:125px;height:42px}</style>",
    "<button data-pulse-id=record-a data-pulse-instance=item-1>same</button>",
    "<button data-pulse-id=record-b data-pulse-instance=item-2>same</button>",
    "<div style=opacity:0><button data-pulse-id=private>private</button></div>"].join("")
  for(let i=0;i<8;i++){
    for(const test of ["scroll","reorder","substitute","wrong-selection","missing","clipped"]){
      await page("document.body.innerHTML="+JSON.stringify(html)+";scrollTo(0,0);document.documentElement.dataset.pulseRevision='1';true")
      const {structure:s}=(await sample(await allow("dom"))).values
      assert.equal(s.items.length,2);const selected=s.items[0]
      const initial={sourceId:s.sourceId,version:s.version,revision:s.revision,role:selected.role,key:selected.key,instance:selected.instance,start:selected.box}
      const changes={scroll:`scrollTo(0,${40+i*7})`,reorder:"document.body.append(document.querySelector('button'))",
        substitute:"document.querySelector('button').dataset.pulseInstance='new-item'",
        "wrong-selection":"true",missing:"document.querySelector('button').remove()",clipped:"scrollTo(0,800)"}
      if(test==="wrong-selection")initial.key="record-b"
      await page(changes[test]+";document.documentElement.dataset.pulseRevision='2';true")
      const sourceId=await allow("dom")
      const result=await host.call({action:"review",id:live.id,rev:1,base:live.tag,
        stream:{initial,source:sourceId,limit:2,durationMs:1200,channels:["structure"]}})
      assert.equal(result.verified,false)
      if(["scroll","reorder"].includes(test)){
        assert.equal(result.status,"done");assert.equal(result.checks,2);assert.equal(result.value.key,"record-a")
        assert.equal(result.value.moved,true);report.matched++
      }else{assert.equal(result.status,"handoff");assert.equal(result.value,null);report.stopped++}
    }
  }
  const options=(await sense("list")).clocks;assert.equal(options.length,4);assert.ok(options.every(r=>r.available))
  const extra=[]
  for(const policy of ["fixed","duplex","dual2","ct01","loop02"]){
    const frames=Array.from({length:7},(_,k)=>({atMs:k*80,vision:Array(16).fill(.05+k*.05)}))
    const row=await sense("replay",{policy,input:{frames}});assert.ok(row.sampling.interval>0)
    if(["ct01","loop02"].includes(policy)){assert.equal(row.sampling.policy,policy);extra.push({policy,interval:row.sampling.interval});continue}
    if(policy!=="fixed")assert.ok(row.sampling.forecast.length===16)
    report.probes.push({policy,interval:row.sampling.interval})
  }
  if(process.argv[2]==="record"){
    await writeFile("layout-score.json",JSON.stringify(report,null,2),{flag:"wx"})
    await writeFile("follow-example.json",JSON.stringify({action:"probe",source,input},null,2),{flag:"wx"})
  }else assert.deepEqual(JSON.parse(await readFile("layout-score.json")),report)
  console.log(report,extra)
}finally{
  if(active)await invoke("browser_close").catch(()=>{})
  await host.close();await rm(root,{recursive:true,force:true,maxRetries:4})
}
