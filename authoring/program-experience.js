import {stableProgram,explainEffects} from "./program-recovery.js"

// No raw observations are saved here. Only the user-requested template store
// crosses a session boundary. All rankings are hints, never a grant.
const family=p=>Object.entries(p.watch).map(([k,v])=>[k,v[0],v[0]==="sound"?null:v[1]]).sort(([a],[b])=>a.localeCompare(b))
export function taskShape(p){
  return stableProgram({code:p.code,fn:p.fn,on:p.on,guard:p.guard,entry:p.entry,veto:p.veto,finish:p.finish,also:p.also,proof:p.proof,compare:p.compare,capture:p.capture,sync:p.sync,strategy:p.strategy,
    zones:Object.keys(p.zones).sort(),init:Object.keys(p.init??{}).sort(),sensors:family(p),anchor:p.anchor,limit:p.limit})
}

export function analyzeExperience(p,report,old,digest){
  const values=new Map(),vary=new Set(old?.vary??[])
  for(const name of ["zones","init","watch"])for(const [k,v] of Object.entries(p[name]??{})){
    const key=name+"."+k,hash=digest(v);values.set(key,hash)
    if(old&&old.values.get(key)!==hash)vary.add(key)
  }
  const times=[...(old?.times??[]),report.elapsedMs].filter(Number.isFinite).slice(-12)
  const peak=Math.max(old?.peak??0,report.sent??0)
  const summary={runs:(old?.runs??0)+1,vary:[...vary].sort(),peak,
    recentMedianMs:times.toSorted((a,b)=>a-b)[Math.floor(times.length/2)]??null,
    recheck:Object.keys(p.watch).filter(k=>vary.has("watch."+k)||p.watch[k][0]==="track"&&p.watch[k].length===6)}
  return {summary,row:{...summary,values,times}}
}

function terms(text){
  const out=new Set()
  for(const word of text.normalize("NFKC").toLowerCase().match(/[a-z0-9]+|[\p{Script=Han}]+/gu)??[]){
    if(!/\p{Script=Han}/u.test(word)||word.length===1)out.add(word)
    else for(let i=1;i<word.length;i++)out.add(word.slice(i-1,i+1))
  }
  return out
}
export function rankTemplates(rows,request,prior=()=>null){
  const query=terms(request.query),want=new Set(request.signals??[])
  return rows.flatMap(({id,title,tag,source})=>{
    const p=JSON.parse(source),signals=new Set(family(p).map(s=>s[1]))
    const names=terms([title,id,...Object.keys(p.zones),...Object.keys(p.watch)].join(" "))
    const matches=[...query].filter(t=>names.has(t)).length,common=[...want].filter(k=>signals.has(k))
    if(!matches&&!common.length)return []
    // Reuse only the shape of a completed task, never its previous bindings.
    const lesson=prior(p)
    const experience=lesson?{runs:lesson.runs,recheck:[...lesson.recheck],vary:[...lesson.vary],needsFreshFrame:true}:null
    return [{id,tag,title,...(experience?{experience}:{}),matches,common,signalTypes:[...signals],zones:Object.keys(p.zones),actions:explainEffects(p),
      score:Math.round(100*(matches+common.length*2)/Math.max(1,query.size+want.size*2))}]
  }).sort((a,b)=>b.score-a.score||(b.experience?.runs??0)-(a.experience?.runs??0)||a.id.localeCompare(b.id)).slice(0,5)
}

export function rebind(program,request){
  if(Object.keys(program.zones).sort().join()!==Object.keys(request.zones).sort().join())throw Error("请按模板名称重新绑定全部区域。")
  for(const [key,value] of Object.entries(request.init??{})){
    if(!Object.hasOwn(program.init??{},key)||Array.isArray(value)!==Array.isArray(program.init[key]))throw Error("仅可覆盖已有同类型参数。")
  }
  const watch={...program.watch}
  for(const [key,v] of Object.entries(request.sensors??{})){
    const original=watch[key]
    if(!Object.hasOwn(watch,key)||!["color","track"].includes(v[0])||v[0]!==original[0]||v[1]!==original[1])throw Error("只可重绑原区域的颜色或跟踪参数。")
    watch[key]=v
  }
  for(const [k,v] of Object.entries(program.watch))if(v[0]==="track"&&v.length===6&&!Object.hasOwn(request.sensors??{},k))throw Error("请根据新图重选跟踪起点："+k)
  return {...program,zones:request.zones,watch,init:{...program.init,...request.init}}
}
