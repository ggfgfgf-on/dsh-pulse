import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
const load=async n=>JSON.parse(await readFile(n+".json"))
const cfg=await load("plan"),choices=[8,10,12,14,16,18,20,22,24,28,32,40]
const summary=()=>({valid:0,noise:0,unknown:0,direct:0,waited:0,short:0,multi:0})
const sweep=choices.map(budgetMs=>({budgetMs,...summary()})),limits=[0,1,2,3,4].map(maxUncertain=>({maxUncertain,...summary()}))
const windows=[],stops=[]
const round=x=>x===null?null:+x.toFixed(4)
for(const batch of ["first","second","guard","check"]){
  for(const rec of await load(batch+"-capture")){
    const bytes=await readFile(rec.file);assert.equal(createHash("sha256").update(bytes).digest("hex"),rec.hash)
    const {run:r}=JSON.parse(gunzipSync(bytes))
    if(r.revoke){
      assert.ok(r.notices.every(m=>m.at<r.revoke));assert.equal(r.after,"inactive")
      stops.push({batch,variant:r.variant,issued:r.notices.map(n=>round(n.at-r.revoke)),commitMs:r.truth.receipts.map(q=>round(q.done+r.origin-r.revoke))});continue
    }
    if(r.unavailable||!r.rule.pattern.adaptive||batch==="guard")continue
    const pixels=new Map(r.samples.map(t=>[t.acquired,t])),paints=new Map(r.truth.paints.map(t=>[t.serial,t])),plans=new Map(r.truth.truth.map(t=>[t.token,t]))
    const ordinary=batch!=="check",transition=r.variant===10||r.variant===11
    const runs=[]
    const configs=ordinary?sweep:transition?limits:[{...r.rule.pattern.adaptive}]
    for(const settings of configs){
      const rule=structuredClone(r.rule),spec=rule.pattern.adaptive
      spec.budgetMs=settings.budgetMs??spec.budgetMs;spec.maxUncertain=settings.maxUncertain??spec.maxUncertain
      const actual=spec.budgetMs===r.rule.pattern.adaptive.budgetMs&&spec.maxUncertain===r.rule.pattern.adaptive.maxUncertain
      const g=new LocalReaction(rule),ordinals=[],hits=[],noise=[],unknown=[],frames=[],routes=[],decisions=[];let prev=0
      for(const e of r.events.slice(0,r.final.frames)){
        const t=pixels.get(e.acquired),p=paints.get(t.serial),q=plans.get(p?.mark),gap=e.skip!==prev;prev=e.skip
        const used=e.sent-Math.min(e.stamp,e.acquired),age=e.received-Math.min(e.stamp,e.acquired)
        const fire=g.step(e.state,e.acquired-r.origin,age,undefined,e.quality,gap,e.stamp-r.origin,e.rejectedBy,e.grade,used)
        const decision=g.budget.decision
        if(actual&&decision)decisions.push({n:e.ordinal,token:t.valid?p?.mark:null,grade:e.grade,cost:round(used),age:round(age),spacing:round(decision.spacingMs),reason:decision.reason})
        if(transition&&actual)frames.push({n:e.ordinal,ms:e.stamp-r.origin,token:t.valid?p?.mark:null,grade:e.grade,state:e.state,quality:e.quality,reason:e.rejectedBy??null,gap,fire,route:g.route,outcome:g.outcome})
        if(!fire)continue;ordinals.push(e.ordinal);routes.push(g.route)
        if(!t.valid||!q||!p.display)unknown.push(e.ordinal)
        else if(q.mode===1&&p.display===1)hits.push(q.token)
        else noise.push(p.display)
      }
      if(actual){
        assert.deepEqual(ordinals,r.notices.map(n=>n.ordinal),rec.file);assert.deepEqual(routes,r.notices.map(n=>n.route),rec.file)
      }
      const tracks=[]
      if(transition&&actual)for(const a of r.truth.truth.filter(q=>q.mode===1)){
        const rows=frames.filter(f=>f.ms>=a.start-a.partialMs-18&&f.ms<a.end+12).map(f=>({...f,ms:round(f.ms-a.start)}))
        tracks.push({token:a.token,prelude:a.prelude,partialMs:round(a.partialMs),rows})
      }
      const s={valid:hits.length,noise:noise.length,unknown:unknown.length,direct:g.budget.immediate,waited:g.budget.delayed,
        short:hits.filter(k=>plans.get(k).span===16).length,multi:g.budget.multi}
      if(ordinary||r.variant===10)for(const [k,v] of Object.entries(s))settings[k]+=v
      runs.push({budgetMs:spec.budgetMs,maxUncertain:spec.maxUncertain,actual,...s,hits,decisions,tracks})
    }
    windows.push({batch,method:r.method,seed:r.seed,size:r.size,variant:r.variant,runs})
  }
}
assert.equal(windows.filter(r=>r.batch!=="check").length,12);assert.equal(stops.length,6)
const out={windows,stops,sweep,limits}
if(process.argv[2]==="record")await writeFile("timing.json",JSON.stringify(out,null,1),{flag:"wx"});else assert.deepEqual(out,await load("timing"))
console.log(sweep.map(s=>[s.budgetMs,s.direct,s.short,s.noise]),limits.map(s=>[s.maxUncertain,s.valid,s.noise]),stops)
