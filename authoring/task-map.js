import {createHash} from "node:crypto"
import {fits,locate} from "./task-world.js"

// In-memory only: the anonymous object ids and edges never cross a window lease.
const digest=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex")
const key=(s,x)=>digest([s.do,x.ref,x.state,s.expect?.state,s.expect?.target.slot])
const fold=scene=>new Map(scene.items.filter(x=>x.stable).map(x=>[x.ref,{slot:x.slot,op:x.op,
  state:digest([x.state,x.enabled,x.group,x.label]),feedback:x.feedback??null}]))
const shape=items=>digest([...items].map(([ref,x])=>ref+":"+x.state).sort())
function valid(board,scene){return board.environment?.lease===scene.binding?board.environment:null}
function trim(map,limit){while(map.size>limit)map.delete(map.keys().next().value)}

// One digest per relevant window and snapshot. Ignore renumbering and movement;
// different neighbours or source states must not lend one another confidence.
const layouts=new WeakMap()
function contextOf(scene,s,x){
  let byWindow=layouts.get(scene)
  if(!byWindow){
    const rows=new Map()
    for(const v of scene.items){
      if(!v.stable&&!v.feedback)continue
      if(!rows.has(v.slot))rows.set(v.slot,[])
      rows.get(v.slot).push(JSON.stringify([v.ref,v.op,v.label,v.group,v.enabled,v.state,v.feedback]))
    }
    byWindow=new Map([...rows].map(([slot,list])=>[slot,digest(list.sort())]))
    layouts.set(scene,byWindow)
  }
  const relevant=new Set([x.slot]),related=[s.from,s.expect?.target,...[...s.when??[],...s.also??[],...s.reject??[]].map(c=>c.target)]
  for(const t of related)if(t){
    if(t.slot)relevant.add(t.slot)
    else for(const slot of byWindow.keys())relevant.add(slot)
  }
  return digest([...relevant].sort().map(slot=>[slot,byWindow.get(slot)]))
}

export function forecastEffect(board,scene,s,ref){
  const env=valid(board,scene),x=ref&&scene.items.find(v=>v.ref===ref)
  if(!env||!x?.stable||scene.canvas||scene.kind!=="desktop")return null
  const aggregate=env.edges.get(key(s,x))
  if(!aggregate)return null
  const row=aggregate.contexts.get(contextOf(scene,s,x))
  if(!row)return {examples:0,otherContexts:aggregate.total,stable:false,predicted:null,
    reason:"different-context",uncertain:true,causal:false,authorizes:false}
  const ranked=[...row.results.values()].sort((a,b)=>b.count-a.count)
  const top=ranked[0],mixed=ranked.length>1
  const stable=top.count>=2&&top.count>row.total*.75
  return {examples:row.total,otherContexts:aggregate.total-row.total,stable,mixed,confidence:Math.round(100*top.count/row.total)/100,
    predicted:stable?{windows:top.windows,changes:top.changes,observed:top.outcome}:null,
    previousMs:row.ms,uncertain:!stable||top.outcome!=="seen",causal:false,authorizes:false}
}

function goalState(board,scene){
  const o=board.objective
  if(!o||o.source!=="desktop"||o.binding!==scene.binding||scene.changes?.block)return null
  const matched=[],missing=[],conflicted=[]
  for(const [i,c] of o.goals.entries()){
    const hit=locate(scene,c.target,o.pins.get("expect:"+i))
    if(!hit.item){(hit.status==="missing"?missing:conflicted).push(i+1);continue}
    if(fits(hit.item,c.state))matched.push(i+1)
  }
  return {matched,missing,conflicted}
}

export function beginTransition(board,scene,step){
  const x=locate(scene,step.target).item
  if(!x?.stable||scene.kind!=="desktop"||scene.canvas)return null
  const state=fold(scene)
  return {state,from:shape(state),key:key(step,x),source:x.slot,ref:x.ref,context:contextOf(scene,step,x),lease:scene.binding,
    goals:goalState(board,scene),version:board.version,prediction:forecastEffect(board,scene,step,x.ref)}
}

export function recordTransition(board,scene,snapshot,observed,ms){
  if(!snapshot||!scene||snapshot.lease!==scene.binding||scene.hold||scene.canvas||scene.kind!=="desktop"||observed==="unknown")return
  const env=valid(board,scene)??{lease:scene.binding,edges:new Map(),history:[],states:new Map(),mismatches:0}
  board.environment=env
  const after=fold(scene),to=shape(after),windows=new Set(),changes={new:0,removed:0,changed:0,feedback:0}
  const kinds=new Map()
  const changed=(v,direction)=>{
    changes[direction]++;windows.add(v.slot);if(v.feedback)changes.feedback++
    const name=v.slot+":"+v.op+":"+direction;kinds.set(name,(kinds.get(name)??0)+1)
  }
  for(const [ref,item] of after){
    const prior=snapshot.state.get(ref)
    if(!prior)changed(item,"new")
    else if(item.state!==prior.state)changed(item,"changed")
  }
  for(const [ref,item] of snapshot.state)if(!after.has(ref))changed(item,"removed")
  const list=[...windows].sort(),resultKey=digest([observed,[...kinds].sort()])
  const aggregate=env.edges.get(snapshot.key)??{total:0,contexts:new Map()}
  const row=aggregate.contexts.get(snapshot.context)??{total:0,ms:0,results:new Map()}
  aggregate.total++
  row.ms=Math.round((row.ms*row.total+ms)/(row.total+1));row.total++
  const result=row.results.get(resultKey)??{outcome:observed,windows:list,changes,count:0}
  result.count++;row.results.set(resultKey,result);trim(row.results,12)
  aggregate.contexts.delete(snapshot.context);aggregate.contexts.set(snapshot.context,row);trim(aggregate.contexts,8)
  env.edges.delete(snapshot.key);env.edges.set(snapshot.key,aggregate);trim(env.edges,128)
  const prior=snapshot.prediction?.predicted
  const mismatch=!!prior&&(prior.observed!==observed||JSON.stringify(prior.windows)!==JSON.stringify(list)||
    Object.keys(changes).some(k=>changes[k]!==prior.changes[k]))
  if(prior)env.forecasts=(env.forecasts??0)+1
  if(mismatch)env.mismatches++
  const revisit=env.states.has(to)&&snapshot.from!==to
  env.states.set(snapshot.from,board.reads);env.states.set(to,board.reads);trim(env.states,128)
  const old=snapshot.goals,current=old&&snapshot.version===board.version?goalState(board,scene):null
  const impact=current?{gained:current.matched.filter(i=>!old.matched.includes(i)),
    lost:old.matched.filter(i=>!current.matched.includes(i)),revealed:old.missing.filter(i=>!current.missing.includes(i)&&!current.conflicted.includes(i)),
    uncertain:current.conflicted}:null
  const event={read:board.reads,from:snapshot.source,windows:list,changes,ms,observed,mismatch,revisit,
    ...(impact?{impact}:{}),
    changedScene:snapshot.from!==to,historical:true,causal:false}
  env.history.push(event);if(env.history.length>24)env.history.shift()
  return event
}

export function environmentReport(board,scene,choices){
  const env=valid(board,scene)
  if(!env?.history.length||scene.canvas||scene.kind!=="desktop")return {}
  const possible=choices.map(c=>({id:c.node.step.id,forecast:forecastEffect(board,scene,c.node.step,c.ref)})).filter(c=>c.forecast)
  const recent=env.history.slice(-4),loop=recent.length>=3&&recent.slice(-3).every(e=>
    (e.revisit||!e.changedScene)&&!e.impact?.gained.length&&!e.impact?.revealed.length)
  return {environment:{knownScenes:env.states.size,transitions:env.edges.size,forecasts:env.forecasts??0,mismatches:env.mismatches,loop,
    recent,predictions:possible.slice(0,12),causal:false,authorizes:false,
    ...(loop?{hint:"近期多次返回旧现场或没有可见变化。请核对入口与最终条件，避免重复同一路线。"}:{})}}
}
