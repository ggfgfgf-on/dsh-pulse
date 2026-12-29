import {taskCap} from "./task-capacity.js"
import {sampleCost} from "./task-metrics.js"
import {forecastEffect} from "./task-map.js"
import {expectation} from "./task-dynamics.js"
import {affectedSteps} from "./task-amend.js"

const clock=()=>performance.now()
const clamp=(lo,x,hi)=>Math.min(hi,Math.max(lo,x))
export const readCost=board=>board.pace?.loaded?Math.max(board.pace.readMs,board.pace.p90):board.pace?.readMs??240
const cost=readCost
const risk=s=>s.do==="press"||s.do==="tap"?3:["copy","fill","set"].includes(s.do)?2:1
const reserved=board=>Math.max(0,board.scouting?.stack.length??0,...[...board.trails.values()].map(t=>t.length))

export function measure(board,scene,started,channel){
  if(scene.kind!=="desktop")return
  const elapsed=Math.max(1,Math.ceil(clock()-started))
  board.metrics.reads++;sampleCost(board.metrics,"controls",elapsed)
  const pace=board.pace?.lease===scene.binding?board.pace:{lease:scene.binding,samples:0,unchanged:0}
  const slow=pace.samples>=3&&elapsed>Math.max(320,pace.readMs*1.65)
  pace.spikes=slow?Math.min(6,(pace.spikes??0)+2):Math.max(0,(pace.spikes??0)-1)
  pace.recent=[...pace.recent??[],elapsed].slice(-12)
  const sorted=[...pace.recent].sort((a,b)=>a-b)
  pace.p90=sorted[Math.ceil(.9*sorted.length)-1]
  pace.loaded=pace.samples>=2&&(pace.spikes>=2||pace.p90>650)
  pace.readMs=pace.samples?Math.ceil(.7*pace.readMs+.3*elapsed):elapsed
  pace.lastMs=elapsed;pace.samples++;pace.unchanged=pace.stamp===scene.stamp?pace.unchanged+1:0;pace.stamp=scene.stamp
  pace.until=clock()+channel.remaining;board.pace=pace
}
export function waitSpan(board,channel,requested,rounds){
  const p=board.pace?.lease===channel.link?board.pace:null
  const n=board.waiting(),expected=n?expectation(board,n.step):null
  const byHistory=p?clamp(700,(rounds??board.waiting()?.step.settle??2)*(cost(board)+150)+Math.min(900,p.unchanged*120),4000):2000
  return Math.max(0,Math.min(requested??Math.min(taskCap.waitMs,Math.max(byHistory,(expected?.averageFeedbackMs??0)+250)),channel.remaining,board.until-clock()))
}
export function delay(board,pass,deadline){
  const pace=board.pace,stable=board.waiting()?.block?.reason==="settling"
  const penalty=pace?.loaded?Math.min(420,Math.ceil(cost(board)*.4)):0
  const backoff=stable?70:clamp(65,Math.round(cost(board)*.3)+pass*35+Math.min(300,(pace?.unchanged??0)*55)+penalty,pace?.loaded?900:500)
  return clamp(0,backoff,Math.max(0,deadline-clock()-cost(board)))
}
export function allocation(board,scene,node,preflight){
  if(scene.canvas||scene.kind!=="desktop"||board.pace?.lease!==scene.binding)return null
  const depth=reserved(board),comingBack=node.scout?.returning||node.traversal?.kind==="backtrack"
  const navigating=comingBack||node.scout||node.traversal
  const reserve=navigating&&!comingBack?depth*4:0
  const reads=(preflight?0:1)+(node.step.settle??1)+reserve
  const prediction=expectation(board,node.step)
  const reserveFeedback=Math.min(taskCap.waitMs,prediction?.averageFeedbackMs??0)
  const neededMs=Math.max(reads*cost(board),reserveFeedback)+risk(node.step)*120
  const leftMs=Math.min(board.until,board.pace.until)-clock()
  if(board.readLimit-board.reads<reads||scene.remainingReads<reads||leftMs<neededMs)
    return {reason:"feedback-budget",requiredReads:reads,estimatedMs:neededMs,next:board.readLimit-board.reads<reads||board.until-clock()<neededMs?"stop":"share"}
  return null
}

function relatedItems(scene,n){
  const from=n.block?.field==="from",t=from?n.step.from:n.step.target
  if(!["from","target"].includes(n.block.field)||!t||!t.slot||!["missing","ambiguous","replaced","unavailable","wrong-role"].includes(n.block.reason))return []
  const fold=s=>(s??"").normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ")
  const names=[t.label,...t.aliases??[]].map(fold).filter(Boolean),pairs=s=>new Set(Array.from(s.slice(1),(_,i)=>s.slice(i,i+2)))
  const candidates=[]
  for(const item of scene.items){
    if(!item.stable||!item.enabled||item.state==="unavailable"||item.op==="read"||!item.label)continue
    if(t.role&&![item.op,item.role].some(s=>fold(s)===fold(t.role)))continue
    if(from&&item.op!=="fill")continue
    const label=fold(item.label),grams=pairs(label)
    const exact=names.includes(label),sameWindow=item.slot===t.slot,group=!!t.group&&fold(t.group)===fold(item.group)
    const score=exact?1:Math.max(0,...names.map(name=>{
      const tokens=pairs(name);return 2*[...tokens].filter(w=>grams.has(w)).length/Math.max(1,tokens.size+grams.size)
    }))
    if(!exact&&(score<.5||!group&&!sameWindow))continue
    const target={slot:item.slot,role:item.op,label:item.label,ref:item.ref,...(item.group?{group:item.group}:{})}
    candidates.push({target,field:from?"from":"target",exact,group,sameWindow,score:Math.round(100*score)+(group?20:0)+(sameWindow?10:0)})
  }
  candidates.sort((a,b)=>b.score-a.score)
  return candidates.slice(0,3).map(c=>({...c,tied:candidates.filter(x=>x.score===c.score).length>1,identityVerified:false}))
}

// Only assemble amendments from exact, already validated live prerequisites.
// Fuzzy matches and replaced controls remain separate inspection candidates.
function repairs(board,scene){
  const out=[],seen=new Set()
  for(const h of board.prerequisites??[]){
    const key=h.op==="depend"?h.id:h.ref
    if(seen.has(key)||out.length>=4)continue
    const newId="need_"+board.reads+"_"+out.length
    if(h.op!=="depend"&&(board.retired.has(newId)||board.nodes.has(newId)||board.nodes.size+board.archive.length+out.length>=taskCap.nodes))continue
    seen.add(key);out.push(h.op==="depend"?{op:h.op,id:h.id,after:h.after}:{op:h.op,id:h.id,condition:h.condition,newId})
  }
  if(!out.length||Math.min(scene.remainingReads,board.readLimit-board.reads)<4+out.length*2)return
  return {action:"amend",version:board.version,patch:out}
}

export function planNext(board,scene,ready,guidance){
  if(scene.kind!=="desktop"||scene.canvas||!board.version)return {}
  const p=board.pace,pending=board.waiting(),budget=Math.min(scene.remainingReads,board.readLimit-board.reads),returnDepth=reserved(board)
  const remainingMs=Math.max(0,Math.floor(Math.min(board.until,p.until)-clock()))
  const stats={remainingMs,reads:budget,readEstimateMs:cost(board),lastReadMs:p.lastMs,recentP90Ms:p.p90??p.lastMs,load:p.loaded?"backoff":"normal",unchanged:p.unchanged,returnDepth}
  const safe=!pending&&!scene.hold&&!board.stopReason&&!board.hasRetired()&&!board.changePaused&&budget>0
  const graph=ready.map(({id,ref})=>{
    const n=board.nodes.get(id),s=n.step,downstream=affectedSteps(board,[id]).length
    const forecast=forecastEffect(board,scene,s,ref),prior=expectation(board,s)
    const reads=1+(s.settle??1),weight=risk(s)+(prior?.caution?3:0)+(forecast?.uncertain?2:0)
    return {id,downstream,reads,caution:!!prior?.caution||!!forecast?.uncertain,estimateMs:Math.max(reads*cost(board),Math.min(taskCap.waitMs,prior?.averageFeedbackMs??0))+weight*120,weight,attempts:n.attempts,
      expected:s.expect?.state??s.do,goalWindow:s.expect?.target.slot??s.target.slot}
  }).sort((a,b)=>a.attempts-b.attempts||a.weight-b.weight||b.downstream-a.downstream||a.reads-b.reads)
  const candidates=[]
  for(const n of board.nodes.values()){
    if(n.status!=="waiting"||!n.block||n.redacted||n.step.do==="tap"||n.boundLease!==scene.binding)continue
    const options=relatedItems(scene,n)
    if(options.length)candidates.push({id:n.step.id,options})
    if(candidates.length===4)break
  }
  const patch=safe?repairs(board,scene):null
  const plans=board.routes.filter(v=>v.summary.preferred)
  const suggested=guidance.scouting?.routes?.find(r=>r.preferred)
  const completed=board.nodes.size>0&&[...board.nodes.values()].every(n=>["observed","same","matched","postcondition","user-confirmed"].includes(n.status))
  const next=!safe?pending?"check-original":board.stopReason==="already-at-goal"?"verify":"inspect":
    graph.length?"review-ready":patch?"preview-repair":plans.length===1?"review-route":guidance.evolve?.auto?"preview-next-stage":
    suggested?"review-scout":completed?(board.objective||[...board.nodes.values()].some(n=>n.step.stage)?"verify":"review-results"):candidates.length?"compare-targets":p.unchanged>=2?"change-approach":"wait"
  const proposal=next==="preview-repair"?patch:next==="review-route"?{action:"revise",version:board.version,id:plans[0].id,route:plans[0].summary.route}:
    next==="review-scout"?{action:"evolve",version:board.version,read:board.reads,scout:suggested.scout}:
    next==="preview-next-stage"?{action:"evolve",version:board.version,read:board.reads,auto:true}:undefined
  return {planning:{next,stats,...(safe&&graph.length?{queue:graph.slice(0,6)}:{}),...(candidates.length?{candidates}:{}),
    ...(proposal?{proposal}:{}),authorized:false,dispatched:false}}
}
