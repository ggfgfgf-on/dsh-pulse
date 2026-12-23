import assert from "node:assert/strict"
import {readFile,writeFile} from "node:fs/promises"
import {gunzipSync} from "node:zlib"
import {createHash} from "node:crypto"
import {LocalReaction} from "../../dsh-pulse/authoring/reaction.js"
const read=async n=>JSON.parse(await readFile(n+".json")),cfg=await read("plan")
const windows=[],scenarios=[{withinMs:110,hideMs:0},{withinMs:110,hideMs:48},{withinMs:170,hideMs:0},{withinMs:170,hideMs:48}]
const project=async(group,item)=>{
  const b=await readFile(item.file);assert.equal(createHash("sha256").update(b).digest("hex"),item.hash)
  const r=JSON.parse(gunzipSync(b)).run,samples=new Map(r.samples.map(t=>[t.acquired,t])),paints=new Map(r.truth.paints.map(t=>[t.serial,t]))
  const truth=new Map(r.truth.truth.map(t=>[t.token,t])),spec=r.rule.pattern.stages,events=r.events.slice(0,r.final.frames)
  const steps=[],cases=[]
  const options=spec?scenarios.map(v=>({...v,firstFrames:1})): [null]
  if(r.method==="memory")options.push({withinMs:170,hideMs:48,firstFrames:2})
  for(const settings of options){
    const rule=structuredClone(r.rule);if(settings)Object.assign(rule.pattern.stages,settings)
    const actual=!settings||spec.withinMs===settings.withinMs&&spec.hideMs===settings.hideMs&&(spec.firstFrames??1)===settings.firstFrames
    const hits=[],noise=[],unknown=[],g=new LocalReaction(rule),ordinals=[],routes=[];let skipped=0
    for(const e of events){
      const px=samples.get(e.acquired),view=px.valid?paints.get(px.serial):null,plan=truth.get(view?.mark),gap=e.skip!==skipped;skipped=e.skip
      const origin=Math.min(e.acquired,e.stamp),fire=g.step(e.state,e.acquired-r.origin,e.received-origin,undefined,e.quality,gap,e.stamp-r.origin,e.rejectedBy,e.grade,e.grade?e.sent-origin:undefined,e.stage)
      if(actual)steps.push({n:e.ordinal,ms:e.stamp-r.origin,token:view?.mark??null,display:view?.display??null,state:e.state,grade:e.grade??null,stage:e.stage??null,quality:e.quality,reason:e.rejectedBy??null,gap,outcome:g.outcome,fire,route:g.route})
      if(!fire)continue
      ordinals.push(e.ordinal);routes.push(g.route)
      if(!plan||!view.display)unknown.push(e.ordinal);else if(plan.mode===1&&plan.terminal===view.display)hits.push(plan.token);else noise.push(plan.token)
    }
    if(actual){assert.deepEqual(ordinals,r.notices.map(n=>n.ordinal));assert.deepEqual(routes,r.notices.map(n=>n.route))}
    cases.push({settings,actual,hits,noise,unknown,ordinals,resumed:g.stages?.counts.resumed??0,hiddenHits:g.stages?.counts.hiddenHits??0})
  }
  const clips=[]
  for(const job of truth.values()){
    const rows=steps.filter(e=>e.ms>=job.start-job.partialMs-18&&e.ms<job.end+8).map(e=>({...e,ms:+(e.ms-job.start).toFixed(3)}))
    clips.push({token:job.token,mode:job.mode,cover:job.cover,prelude:job.prelude,terminal:job.terminal,rows})
  }
  windows.push({group,seed:r.seed,size:r.size,variant:r.variant,method:r.method,clips,cases})
}
for(const group of ["first","second","covered","check","final","strong"])for(const item of await read(group+"-capture")){
  if(group!=="check"||[10,11,12].includes(item.variant))await project(group,item)
}
assert.equal(windows.length,66)
const summary=[]
for(const group of ["first","second","covered"])for(const [i,settings]of scenarios.entries()){
  const rows=windows.filter(r=>r.group===group&&r.method==="memory").map(w=>w.cases[i]);assert.equal(rows.length,3)
  const count=f=>rows.reduce((n,s)=>n+f(s),0)
  summary.push({group,...settings,targets:count(r=>r.hits.length),noise:count(r=>r.noise.length),unknown:count(r=>r.unknown.length),resumed:count(r=>r.resumed),hiddenHits:count(r=>r.hiddenHits)})
}
const value={summary,windows};if(process.argv[2]==="record")await writeFile("full-timing.json",JSON.stringify(value,null,1)+"\n",{flag:"wx"});else assert.deepEqual(value,await read("full-timing"))
console.log("windows",windows.length,"clips",windows.reduce((n,w)=>n+w.clips.length,0),summary.map(t=>[t.group,t.withinMs,t.hideMs,t.targets,t.noise,t.unknown,t.hiddenHits]))
