import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"

const base="../adaptive-review/",digest=b=>createHash("sha256").update(b).digest("hex")
const save=async(name,v)=>{
  const data=JSON.stringify(v,null,1)+"\n"
  if(process.argv[2]==="record")await writeFile(name,data,{flag:"wx"})
  else assert.equal(digest(data),digest(await readFile(name)),name)
}
const plan=JSON.parse(await readFile("plan.json")),old=await readFile(base+"release.json");assert.equal(digest(old),plan.trainRelease)
const ref=JSON.parse(old),inputs={}
async function verified(name){
  const b=await readFile(base+name);assert.equal(digest(b),ref.evidence[name],name);inputs[name]=digest(b);return b
}
for(const name of ["authoring/reaction.js","authoring/review-budget.js","authoring/patterns.js"])assert.equal(digest(await readFile("../../dsh-pulse/"+name)),ref.files[name])
const records=[]
for(const batch of ["first","second","check"]){
  const lock=digest(await verified(batch==="check"?"check-lock.json":"live-lock.json"))
  for(const item of JSON.parse(await verified(batch+"-capture.json"))){
    if(item.variant!==(batch==="check"?10:0)||!["fast","careful"].includes(item.method))continue
    assert.match(item.file,/^(first|second|check)-[0-2]-(fast|careful)-(0|10)[.]run[.]gz$/)
    const b=await verified(item.file);assert.equal(digest(b),item.hash)
    const v=JSON.parse(gunzipSync(b)),r=v.run;assert.equal(v.lock,lock)
    assert.equal(r.final.status,"ended");assert.equal(r.late+r.other+r.cpu.users+r.truth.inputs,0)
    const pixels=new Map(r.samples.map(p=>[p.acquired,p])),paint=new Map(r.truth.paints.map(p=>[p.serial,p]))
    const plans=new Map(r.truth.truth.map(t=>[t.token,t]));assert.equal(plans.size,24)
    let skipped=0
    const rows=r.events.slice(0,r.final.frames).map(e=>{
      const p=pixels.get(e.acquired),s=paint.get(p.serial),gap=e.skip!==skipped;skipped=e.skip
      const start=Math.min(e.stamp,e.acquired);assert.ok(e.grade)
      return {ordinal:e.ordinal,args:[e.state,e.acquired-r.origin,e.received-start,undefined,e.quality,gap,e.stamp-r.origin,e.rejectedBy,e.grade,e.sent-start],
        token:p.valid&&s?.mark&&s.display?s.mark:0,display:s?.display,at:e.received-r.origin+plan.projectionMs}
    })
    const replay=new LocalReaction(r.rule),notices=[]
    for(const row of rows)if(replay.step(...row.args))notices.push([row.ordinal,replay.route])
    assert.deepEqual(notices,r.notices.map(q=>[q.ordinal,q.route]),item.file)
    records.push({file:item.file,seed:r.seed,size:r.size,batch,rule:r.rule,rows,plans})
  }
}
assert.equal(records.length,15);assert.equal(new Set(records.map(r=>r.file)).size,15)
const grid=[]
for(const budgetMs of plan.candidates.budgets)for(const withinMs of plan.candidates.within)for(const maxUncertain of plan.candidates.uncertain)grid.push({budgetMs,withinMs,maxUncertain})
assert.equal(grid.length,255)
function replay(r,cfg){
  const rule=structuredClone(r.rule);delete rule.pattern.adaptive;delete rule.pattern.review
  if(cfg)rule.pattern[cfg.budgetMs?"adaptive":"review"]=cfg
  const gate=new LocalReaction(rule),seen=new Set();let success=0,bad=0,totalMs=0,unknown=0
  for(const row of r.rows){
    const args=cfg?.budgetMs?row.args:row.args.slice(0,8)
    if(!gate.step(...args))continue
    const t=r.plans.get(row.token)
    if(!t){bad++;unknown++;continue}
    if(t.mode!==1||row.display!==1||seen.has(row.token)){bad++;continue}
    seen.add(row.token);if(row.at<t.start||row.at>=t.end)continue
    success++;totalMs+=Math.min(plan.capMs,row.at-t.start)
  }
  return {n:24,miss:16-success,bad,unknown,delayUs:Math.round(totalMs*1000)}
}
const sum=rows=>Object.fromEntries(["n","miss","bad","unknown","delayUs"].map(k=>[k,rows.reduce((v,q)=>v+q[k],0)]))
const raw=(r,w)=>w.miss*r.miss+w.false*r.bad+w.latency*r.delayUs/(1000*plan.capMs)
const loss=(r,w)=>+(100*raw(r,w)/r.n).toFixed(6)
function evaluate(config){
  const rows=records.map(r=>replay(r,config))
  return {config,all:sum(rows),sizes:[0,1,2].map(size=>sum(rows.filter((_,i)=>records[i].size===size)))}
}
const scores=grid.map(evaluate),fixed=Object.fromEntries(Object.entries(plan.anchors).map(([k,v])=>[k,evaluate(v)]))
function pick(w,hold=-1){
  const rows=scores.map(row=>({config:row.config,fit:hold<0?row.all:sum(row.sizes.filter((v,i)=>i!==hold)),held:row.sizes[hold]}))
  rows.sort((a,b)=>raw(a.fit,w)-raw(b.fit,w)||a.fit.bad-b.fit.bad||a.fit.miss-b.fit.miss||a.config.maxUncertain-b.config.maxUncertain||a.config.withinMs-b.config.withinMs||b.config.budgetMs-a.config.budgetMs)
  const best=rows[0];return {config:best.config,trainCost:loss(best.fit,w),train:best.fit,...(hold<0?{}:{size:hold,held:best.held,heldCost:loss(best.held,w)})}
}
const profiles={}
for(const [id,w]of Object.entries(plan.profiles)){
  const final=pick(w),folds=[0,1,2].map(i=>pick(w,i)),held=sum(folds.map(f=>f.held))
  const fixedCost=Object.fromEntries(Object.entries(fixed).map(([k,r])=>[k,loss(r.all,w)]))
  profiles[id]={...final,folds,held,cvCost:loss(held,w),fixedCost}
  console.log(id,final.config,final.trainCost,profiles[id].cvCost,folds.map(v=>v.config.budgetMs),fixedCost)
}
const history={source:plan.trainRelease,inputs,records:records.map(r=>({file:r.file,seed:r.seed,size:r.size,frames:r.rows.length})),scores,fixed,profiles}
await save("history.json",history)
const weights={version:35,source:plan.trainRelease,windows:records.length,targets:240,controls:120,candidates:grid.length,
  profiles:Object.fromEntries(Object.entries(profiles).map(([id,v])=>[id,{...plan.profiles[id],adaptive:v.config,train:v.trainCost,crossValidation:v.cvCost,foldBudgets:v.folds.map(f=>f.config.budgetMs)}]))}
await save("../../dsh-pulse/authoring/policy-fit.json",weights)
const strategies={...plan.anchors},aliases={}
for(const [id,v] of Object.entries(profiles)){
  const same=Object.keys(strategies).find(k=>JSON.stringify(strategies[k])===JSON.stringify(v.config))
  aliases[id]=same??id;if(!same)strategies[id]=v.config
}
await save("choices.json",{strategies,aliases,model:digest(await readFile("../../dsh-pulse/authoring/policy-fit.json")),fit:digest(await readFile("fit.mjs")),protocol:digest(await readFile("PROTOCOL.zh.md")),plan:digest(await readFile("plan.json"))})
