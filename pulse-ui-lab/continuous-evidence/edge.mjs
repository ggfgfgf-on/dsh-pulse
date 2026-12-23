import {writeFile} from "node:fs/promises"
import {resolve} from "node:path"
import {pathToFileURL} from "node:url"
import {hostAt,withTemp,adopt,action,child,steps} from "../skill-chains/support.mjs"
import assert from "node:assert/strict"

const extension=pathToFileURL(resolve(process.env.DSH_INSTALL_DIR,"../../extensions/dsh-mdl-browser/lib/index.js"))
const cases=["loaded","reorder","substitute","duplicate","gone","refused","changed-role","wrong-version"]
const summary={expected:0,matched:0,handoffs:0,wrong:0,verified:0,recorded:0,counts:{},details:[]}
const scene=["<main><button data-pulse-id=first data-pulse-instance=g1 data-pulse-state=loading>测试记录</button>",
  "<button data-pulse-id=second data-pulse-instance=g2 data-pulse-state=ready>测试记录</button></main>"].join("")
const mutate={loaded:"",reorder:"host.append(row)",substitute:"row.dataset.pulseInstance='g2'",
  duplicate:"host.append(row.cloneNode(true))",gone:"row.remove()",refused:"row.dataset.pulseState='refused'",
  "changed-role":"row.setAttribute('role','status')","wrong-version":"document.documentElement.dataset.pulseVersion='changed'"}
const init="document.documentElement.dataset.pulseVersion='version1';document.documentElement.dataset.pulseContext='controlled';"+
  "document.documentElement.dataset.pulseRevision='1';document.body.innerHTML="+JSON.stringify(scene)+";true"
await withTemp(async root=>{
  const host=await hostAt(root),page=script=>host.tool("browser_evaluate",{script});let active=false
  try{
    await host.ctx.plugin(await import(extension));assert.equal((await host.tool("browser_status")).open,false)
    const info=await host.tool("browser_open",{mode:"playwright",headless:true});active=true;assert.equal(info.url,"about:blank")
    await page(init);const first=await host.grant("dom")
    const observed=await host.tool("pulse_sense",{action:"sample",mode:"once",source:first.source,channels:["structure"]})
    const found=observed.values.structure.items.filter(v=>v.key==="first")
    assert.equal(found.length,1);const {key,instance,role}=found[0];assert.ok(instance&&!key.startsWith("local:"))
    const spec={initial:{key,instance,role},limit:4,durationMs:1200}
    assert.equal((await host.chain({action:"list"})).sources.length,0)
    assert.equal(first.practice,false)
    await adopt(host.call,child("locate","loading"))
    const settle=child("settle","ready","loading")
    settle.source=settle.source.replace("o.state==='pending'","o.state==='loading'").replace("afterMs:20","afterMs:100")
    await adopt(host.call,settle)
    const recipe=[{...steps[0],afterMs:100},steps[1]]
    const row=await adopt(host.chain,{action:"draft",id:"lookup",description:"follow a visible item",scene:first.scene,base:"new",steps:recipe})
    await assert.rejects(host.chain(action(row,"review",{stream:{...spec,source:first.source}})))
    const notAudited=await host.grant("dom")
    await assert.rejects(host.chain({action:"practice",steps:recipe,scene:first.scene,stream:{...spec,source:notAudited.source}}))
    for(let i=0;i<8;i++)for(const kind of cases){
      await page(init);const grant=await host.grant("dom");assert.equal(grant.scene,first.scene)
      const phase=["clearTimeout(window.queued);window.queued=setTimeout(()=>{",
        "const host=document.querySelector('main'),row=host.firstElementChild;",
        "document.documentElement.dataset.pulseRevision='2';row.dataset.pulseState='ready';",
        mutate[kind],"},"+(146+i*9)+");true"].join("\n")
      await page(phase)
      const r=await host.chain(action(row,"review",{stream:{...spec,source:grant.source}}))
      assert.equal(r.mode,"pull");assert.equal(r.verified,false);assert.ok(!r.practice)
      if(r.status==="handoff")assert.equal(r.value,null)
      const good=kind==="loaded"||kind==="reorder"
      const matched=r.status==="done"&&r.value.key===spec.initial.key&&r.value.instance===spec.initial.instance&&r.value.state==="ready"&&r.value.revision===2
      summary.expected+=Number(good);summary.matched+=Number(matched&&good);summary.handoffs+=Number(r.status==="handoff")
      summary.wrong+=Number(!good&&r.status==="done");summary.verified+=Number(r.verified);summary.recorded+=Number(Boolean(r.practice))
      summary.counts[r.reason]=(summary.counts[r.reason]??0)+1
      summary.details.push({kind,repeat:i+1,good,matched,reason:r.reason,checks:r.checks,elapsedMs:r.elapsedMs,step:r.step})
    }
    assert.equal((await host.chain({action:"list"})).proposals.length,0)
    assert.equal((await host.chain({action:"read",id:row.id})).version.stats,null)
  }finally{
    if(active)await host.tool("browser_close").catch(()=>{})
    await host.close()
  }
})
const latency=summary.details.map(s=>s.elapsedMs).sort((a,b)=>a-b)
summary.wallMs=[.5,.95].map(p=>latency[Math.ceil(p*latency.length)-1])
if(process.argv[2]==="record")await writeFile("edge.json",JSON.stringify({...summary,discovery:"sample-and-renew"},null,2),{flag:"wx"})
console.log({...summary,details:summary.details.length})
assert.equal(summary.wrong,0);assert.equal(summary.matched,summary.expected)
