import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
import {ContextPolicy} from "../../dsh-pulse/authoring/context-policy.js"
const digest=b=>createHash("sha256").update(b).digest("hex")
const save=async(name,v)=>{
  const data=JSON.stringify(v,null,1)+"\n"
  if(process.argv[2]==="record")await writeFile(name,data,{flag:"wx"})
  else assert.equal(digest(data),digest(await readFile(name)),name)
}
const plan=JSON.parse(await readFile("plan.json")),records=[],inputs={}
for(const [directory,hash]of Object.entries(plan.history)){
  const base="../"+directory+"/",old=await readFile(base+"release.json");assert.equal(digest(old),hash)
  const ref=JSON.parse(old);inputs[directory]={}
  async function verified(name){
    const b=await readFile(base+name);assert.equal(digest(b),ref.evidence[name],name);inputs[directory][name]=digest(b);return b
  }
  assert.equal(digest(await readFile("../../dsh-pulse/authoring/review-budget.js")),ref.files["authoring/review-budget.js"])
  for(const batch of ["first","second","check"]){
    const lock=digest(await verified(batch==="check"?"check-lock.json":"live-lock.json"))
    for(const item of JSON.parse(await verified(batch+"-capture.json"))){
      if(item.variant!==(batch==="check"?10:0)||!["fast","careful","speed"].includes(item.method))continue
      assert.match(item.file,/^(first|second|check)-[0-2]-(fast|careful|speed)-(0|10)[.]run[.]gz$/)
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
      const prefix=rows.slice(0,13),probe=new ContextPolicy("speed",16,null)
      for(const {args:a}of prefix)probe.observe(a[0],a[6],a[9],a[4]!=="ok"||!!a[7],a[5],a[2])
      assert.ok(prefix.at(-1).at<Math.min(...[...plans.values()].map(t=>t.start-t.partialMs)))
      records.push({file:directory+"/"+item.file,seed:r.seed,size:r.size,batch,rule:r.rule,rows,plans,features:probe.report()})
    }
  }
}
assert.equal(records.length,42);assert.equal(new Set(records.map(r=>r.file)).size,42)
const configs=plan.budgets.map(budgetMs=>({budgetMs,withinMs:72,maxUncertain:4}))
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
  return {n:24,miss:16-success,bad,unknown,delayUs:Math.round(totalMs*1000),...(gate.context?{context:gate.context.report()}:{})}
}
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
const cost=(r,w)=>100*(w.miss*r.miss+w.false*r.bad+w.latency*r.delayUs/40000)/r.n
const fixed=records.map(({file,seed,features,rows},i)=>({file,seed,features,frames:rows.length,
  scores:Object.fromEntries(configs.map(q=>[q.budgetMs,replay(records[i],q)]))}))
const unique=rs=>[...new Set(rs.map(v=>v.seed))].sort((a,b)=>a-b)
const seeds=unique(fixed);assert.equal(seeds.length,18)
const round=n=>Number(n.toFixed(6)),cells=["light","medium","heavy","slow"]
function train(rows,profile){
  const base=plan.baselines[profile],w=plan.profiles[profile],ids=unique(rows)
  const loss=Object.fromEntries(ids.map(id=>[id,Object.fromEntries(plan.budgets.map(k=>[k,avg(rows.filter(r=>r.seed===id).map(r=>cost(r.scores[k],w)))]))]))
  const choose=keep=>{
    const scores=plan.budgets.map(k=>({k,score:avg(keep.map(i=>loss[i][k]))}))
    return scores.sort((a,b)=>a.score-b.score||Math.abs(a.k-base)-Math.abs(b.k-base)||b.k-a.k)[0].k
  }
  const best=ids.length?choose(ids):base
  const folds=ids.map(id=>{
    const pick=ids.length>1?choose(ids.filter(s=>s!==id)):base
    return {seed:id,pick,baseline:loss[id][base],best:loss[id][best],holdout:loss[id][pick]}
  })
  const gain=folds.length?avg(folds.map(r=>r.baseline-r.best)):0,held=folds.length?avg(folds.map(r=>r.baseline-r.holdout)):0
  const wins=folds.filter(r=>r.best<r.baseline).length
  const reason=ids.length<3?"sparse":best===base?"same":gain<1?"margin":wins*2<=ids.length?"split":held<=0?"holdout":"selected"
  return {seeds:ids.length,windows:rows.length,best,budgetMs:reason==="selected"?best:base,reason,gain:round(gain),held:round(held),wins,folds}
}
function learn(rows){
  return Object.fromEntries(Object.keys(plan.profiles).map(k=>[k,Object.fromEntries(cells.map(c=>[c,train(rows.filter(r=>r.features.cell===c),k)]))]))
}
const fitted=learn(fixed),validation={}
for(const k of Object.keys(plan.profiles)){
  const base=plan.baselines[k],w=plan.profiles[k]
  const folds=seeds.map(seed=>{
    const fit=learn(fixed.filter(t=>t.seed!==seed))[k],test=fixed.filter(t=>t.seed===seed)
    const picks=test.map(t=>fit[t.features.cell]?.budgetMs??base)
    const loss=avg(test.map((r,i)=>cost(r.scores[picks[i]],w))),baseline=avg(test.map(r=>cost(r.scores[base],w)))
    return {seed,picks,score:round(loss),baseline:round(baseline),delta:round(loss-baseline)}
  })
  validation[k]={folds,score:round(avg(folds.map(f=>f.score))),baseline:round(avg(folds.map(f=>f.baseline)))}
  console.log(k,validation[k].score,validation[k].baseline,cells.map(c=>{const q=fitted[k][c];return [c,q.seeds,q.best,q.budgetMs,q.reason,q.gain,q.held,q.wins]}))
}
const profiles=Object.fromEntries(Object.entries(fitted).map(([k,v])=>[k,Object.fromEntries(Object.entries(v).map(([c,{folds,...row}])=>[c,row]))]))
const model={version:36,profiles}
await save("../../dsh-pulse/authoring/context-policy.json",model)
const replayed=records.map(r=>{
  const scores={};for(const k of Object.keys(plan.profiles)){
    const rule={...r.rule,contextProfile:k},result=replay({...r,rule},configs.find(q=>q.budgetMs===plan.baselines[k]))
    scores[k]=result
  }
  return scores
})
await save("history.json",{source:plan.history,inputs,records:fixed,fitted,validation,replayed})
const strategies=Object.fromEntries(Object.entries({...plan.anchors,...plan.baselines}).map(([m,budgetMs])=>[m,{budgetMs,withinMs:72,maxUncertain:4}]))
const aliases=Object.fromEntries(Object.keys(plan.profiles).map(k=>[k,k]))
await save("choices.json",{strategies,aliases,model:digest(await readFile("../../dsh-pulse/authoring/context-policy.json")),fit:digest(await readFile("fit.mjs")),protocol:digest(await readFile("PROTOCOL.zh.md")),plan:digest(await readFile("plan.json"))})
