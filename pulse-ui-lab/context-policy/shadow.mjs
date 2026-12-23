import {readFile,writeFile} from "node:fs/promises"
import {createHash} from "node:crypto"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
import {ContextPolicy} from "../../dsh-pulse/authoring/context-policy.js"
const read=async n=>JSON.parse(await readFile(n+".json"))
const cfg=await read("plan"),fit=await read("../../dsh-pulse/authoring/context-policy"),profiles=Object.keys(cfg.profiles)
const windows=[],groups=["first","second","drift"],modes=["baseline","guarded","candidate"]
for(const group of groups)for(const item of await read(group+"-capture")){
  const bytes=await readFile(item.file);assert.equal(createHash("sha256").update(bytes).digest("hex"),item.hash)
  const r=JSON.parse(gunzipSync(bytes)).run
  const samples=new Map(r.samples.map(x=>[x.acquired,x])),paints=new Map(r.truth.paints.map(x=>[x.serial,x]))
  const plan=new Map(r.truth.truth.map(x=>[x.token,x])),frames=r.events.slice(0,r.final.frames)
  const results={}
  for(const profile of profiles){
    const base=cfg.baselines[profile],all={};results[profile]=all
    for(const mode of modes){
      const rule=structuredClone(r.rule);delete rule.contextProfile;rule.pattern.adaptive.budgetMs=base
      if(mode!=="baseline")rule.contextProfile=profile
      const gate=new LocalReaction(rule),seen=new Set(),ordinals=[],routes=[]
      if(mode==="candidate"){
        // Isolated counterfactual: only disable the historical benefit filter, no active source or writes.
        const table=structuredClone(fit.profiles[profile])
        for(const v of Object.values(table)){v.budgetMs=v.best;v.reason=v.best===base?"same":"selected"}
        gate.context=new ContextPolicy(profile,base,table)
      }
      let bad=0,ok=0,wait=0,unknown=0,previous=0
      for(const e of frames){
        const start=Math.min(e.acquired,e.stamp),gap=e.skip!==previous;previous=e.skip
        const fire=gate.step(e.state,e.acquired-r.origin,e.received-start,undefined,e.quality,gap,e.stamp-r.origin,e.rejectedBy,e.grade,e.sent-start)
        if(!fire)continue
        ordinals.push(e.ordinal);routes.push(gate.route)
        const px=samples.get(e.acquired),paint=paints.get(px.serial),target=plan.get(paint?.mark)
        if(!px.valid||!target||!paint.display){bad++;unknown++;continue}
        if(target.mode!==1||paint.display!==1||seen.has(target.token)){bad++;continue}
        seen.add(target.token);const t=e.received+cfg.projectionMs-r.origin
        if(t<target.start||t>=target.end)continue
        wait+=Math.min(cfg.capMs,t-target.start);ok++
      }
      const context=gate.report().context??null
      if(r.method===profile&&mode==="guarded"){
        assert.deepEqual(ordinals,r.notices.map(n=>n.ordinal));assert.deepEqual(routes,r.notices.map(n=>n.route))
        assert.deepEqual(context,r.final.rule.context)
      }
      const changed=mode==="baseline"?false:JSON.stringify(ordinals)!==JSON.stringify(all.baseline.ordinals)
      all[mode]={ordinals,context,changed,bad,unknown,miss:16-ok,waitUs:Math.round(wait*1000)}
    }
  }
  windows.push({group,seed:r.seed,method:r.method,size:r.size,results})
}
assert.equal(windows.length,54)
function summarize(rows){
  const stats={}
  for(const k of profiles){
    const w=cfg.profiles[k],q={};stats[k]=q
    for(const mode of modes){
      const records=rows.map(r=>r.results[k][mode]),count=fn=>records.reduce((n,v)=>n+Number(fn(v)),0)
      const bad=count(x=>x.bad),miss=count(x=>x.miss),waitUs=count(x=>x.waitUs)
      const cost=100*(bad*w.false+miss*w.miss+waitUs*w.latency/(1000*cfg.capMs))/(rows.length*24)
      q[mode]={cost:+cost.toFixed(6),bad,miss,unknown:count(x=>x.unknown),waitUs,changed:count(x=>x.changed),
        selected:count(x=>!!x.context?.selected),reverted:count(x=>!!x.context?.revertedAt)}
    }
  }
  return stats
}
const summary=summarize(windows),batches=Object.fromEntries(groups.map(k=>[k,summarize(windows.filter(r=>r.group===k))]))
const out={summary,batches,windows}
if(process.argv[2]==="record")await writeFile("shadow.json",JSON.stringify(out,null,1)+"\n",{flag:"wx"});else assert.deepEqual(out,await read("shadow"))
for(const [k,s] of Object.entries(summary))console.log(k,modes.map(m=>[m,s[m].cost,s[m].miss,s[m].bad,s[m].selected,s[m].changed,s[m].reverted]))
