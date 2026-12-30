import {flowSlots,taskCap} from "./task-capacity.js"
import {z} from "zod"
import {check,locate} from "./task-world.js"
import {command} from "./task-goals.js"
import {assessContract} from "./task-outcome.js"
import {gate,prepareStages} from "./task-stages.js"
import {mixedPlan,assignmentBlock} from "./task-mixed.js"

const index=z.number().int().min(1).max(taskCap.goals)
export const outcomes=z.array(check.extend({searchWindows:z.array(z.enum(flowSlots)).min(1).max(flowSlots.length-1).refine(a=>new Set(a).size===a.length).optional(),needs:z.array(index).max(6).refine(a=>new Set(a).size===a.length).optional(),
  use:z.array(z.string().regex(/^[A-Za-z][a-zA-Z0-9_-]{0,31}$/)).min(1).max(6).refine(a=>new Set(a).size===a.length).optional()})).min(1).max(taskCap.goals)
const stop=(reason,extra={})=>({generated:false,reason,...extra,next:"inspect",authorized:false,dispatched:false})
const fold=s=>(s??"").normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ")
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)

// An edge constrains the current state at dispatch, not merely the order in
// which two controls were once observed. Flatten it before planning or restore.
export function outcomeObjective(rows,reject=[],scene){
  if([...rows,...reject].some(c=>c.target.ref))throw Error("长期条件请用窗口、角色、分组和名称，不使用本次共享的临时 ref。")
  const goals=rows.map(({target,state})=>{
    if(!target.slot||fold(target.role)==="canvas")throw Error("每个最终条件都需指定控件窗口 A–Z。")
    return {target,state}
  })
  const seen=new Set(),direct=rows.map((r,i)=>{
    const g=goals[i],target=g.target
    const signature=JSON.stringify([target.slot,fold(target.role),fold(target.group),fold(target.label)])
    if(seen.has(signature))throw Error("最终条件位置重复，请区分窗口、角色与分组。")
    seen.add(signature)
    const deps=new Set(r.needs??[])
    if((r.needs&&deps.size!==r.needs.length)||[...deps].some(n=>n>rows.length))throw Error("needs 只能引用本组中不重复的条件序号。")
    if(scene){
      const group=fold(target.group||locate(scene,target).item?.group)
      const parents=group?goals.flatMap((p,j)=>j!==i&&p.target.slot===target.slot&&fold(p.target.label)===group&&
        ["expand","select"].includes(p.state)&&["tab","branch"].includes(locate(scene,p.target).item?.op)?[j+1]:[]):[]
      if(parents.length>1)throw Error("同一分组有多个入口，请用更明确的控件条件。")
      if(parents.length)deps.add(parents[0])
    }
    return [...deps]
  })
  const search=rows.map((r,i)=>{
    const slots=r.searchWindows??[]
    if(new Set(slots).size!==slots.length||slots.includes(goals[i].target.slot)||slots.length&&r.use?.length)
      throw Error("探路窗限明确动作之外的动态目标，只列目标窗以外的不同窗口。")
    if(slots.length&&scene&&slots.some(slot=>!scene.items.some(x=>x.slot===slot&&x.stable)))
      throw Error("跨窗口探路需先共享所列窗口，并在其中读到稳定对象。")
    return slots
  })
  const links=[],visiting=new Set()
  function collect(i){
    if(links[i])return links[i]
    if(visiting.has(i))throw Error("最终条件之间存在循环依赖。")
    visiting.add(i)
    const all=new Set(direct[i].flatMap(n=>[...collect(n-1),n]))
    if(all.size>6)throw Error("同一动作需复核的前置状态超过六项。请拆分目标。")
    visiting.delete(i);return links[i]=[...all].sort((a,b)=>a-b)
  }
  direct.forEach((_,i)=>collect(i))
  return {goals,reject,source:"desktop",links,search,pins:new Map(),witness:new Map(),seen:new Set(),repaired:new Set(),manual:new Set(),assignments:new Map()}
}

export function rememberOutcomes(o,scene,proof){
  if(!o?.links||o.binding!==scene.binding||scene.canvas||scene.hold||scene.changes?.block||
    !["met","waiting"].includes(proof?.verdict))return
  for(const r of proof.results)if(r.ok&&r.ref){o.seen.add(r.number);o.witness.set(r.number,r.ref)}
}

export function stableChange(item,want){
  const action=command(item.op,want)
  if(!item.enabled||item.state==="unavailable"||!action)return false
  if(action==="select")return item.state==="unselected"&&!!item.family
  return item.state===({on:"off",off:"on",expand:"collapse",collapse:"expand"})[action]
}

// No labels, status text or fuzzy matches become commands. A pending outcome
// stays in the contract even if the current view cannot produce any action.
function entryHints(goal,scene){
  const group=fold(goal.target.group)
  if(!group)return []
  return scene.items.filter(x=>x.slot===goal.target.slot&&x.enabled&&x.stable&&fold(x.label)===group&&
    (x.op==="branch"&&x.state==="collapse"||x.op==="tab"&&x.state==="unselected"&&x.family))
    .slice(0,3).map(x=>({ref:x.ref,role:x.op,slot:x.slot,clue:"group-label",actionable:false}))
}

function analyze(o,scene,proof){
  if(!proof?.results)return {reason:"need-original-scene",rows:[]}
  const rows=[]
  for(const r of proof.results){
    const n=r.number,g=o.goals[n-1],needs=o.links[n-1]
    const item=r.ref&&scene.items.find(x=>x.ref===r.ref)
    const blocked=needs.filter(i=>!proof.results[i-1]?.ok)
    const row={number:n,slot:g.target.slot,expected:g.state,actual:r.actual,needs,blocked,met:r.ok}
    if(!r.ok){
      if(r.reason==="missing"){
        const hints=entryHints(g,scene)
        if(hints.length)row.possibleEntrances=hints
      }
      const earlier=o.seen.has(n)
      row.regressed=earlier
      row.reason=proof.verdict!=="waiting"?"check-evidence":blocked.length?"prerequisite":o.manual.has(n)?"explicit-method":
        !item?r.reason:!item.enabled?"disabled":
        !stableChange(item,g.state)?"explicit-or-observe":earlier&&o.repaired.has(n)?"already-repaired":
        earlier&&o.witness.get(n)!==r.ref?"original-instance-required":"ready"
      if(row.reason==="ready")row.do=g.state
    }
    rows.push(row)
  }
  return {rows,...(proof.verdict==="uncertain"||proof.verdict==="rejected"?{reason:proof.problem?.reason??proof.verdict}:{})}
}

export function freshIds(board){
  const used=new Set([...board.nodes.keys(),...board.retired])
  return prefix=>{let n=1;while(used.has(prefix+n))n++;const id=prefix+n;used.add(id);return id}
}

function materialize(board,o,ready,options={}){
  const name=freshIds(board),stage=name(options.repair?"recover_":"wave_")
  const steps=ready.map(row=>{
    const goal=o.goals[row.number-1]
    return {id:name("state_"),do:row.do,target:goal.target,expect:goal,when:row.needs.map(n=>o.goals[n-1])}
  })
  const goals=steps.map(s=>s.expect)
  return {stages:[{id:stage,use:steps.map(s=>s.id),goals,reject:o.reject}],steps,
    ...(options.before?{insertBefore:options.before}:{}),...(options.replace?{replaceFrom:options.replace}:{})}
}

function nextSet(rows,room){
  const available=rows.filter(r=>r.do).sort((a,b)=>Number(b.regressed)-Number(a.regressed)||
    rows.filter(r=>r.blocked.includes(b.number)).length-rows.filter(r=>r.blocked.includes(a.number)).length||a.number-b.number)
  if(!available.length||room<1)return []
  const first=available[0]
  if(first.regressed||!["on","off"].includes(first.do))return [first]
  return available.filter(r=>!r.regressed&&["on","off"].includes(r.do)).slice(0,Math.min(6,room))
}

export function prepareOutcomes(board,scene,args,o,previous=null,editing=false){
  if(scene.kind!=="desktop"||scene.canvas||scene.hold||scene.changes?.block)return stop("need-stable-controls")
  const proof=assessContract(scene,o,o.pins,board.reads)
  if(proof.verdict!=="waiting"&&proof.verdict!=="met")return stop(proof.problem?.reason??proof.verdict,{proof})
  for(const [i,r] of args.outcomes.entries())if(r.use)o.manual.add(i+1)
  const {rows,reason}=analyze(o,scene,proof);if(reason)return stop(reason)
  if(!editing&&proof.verdict==="met"){
    const omitted=args.outcomes.flatMap((r,i)=>r.use?[{number:i+1,ids:r.use}]:[])
    return {...stop("already-at-goal",{proof,frontier:{rows,planned:[],omitted}}),next:"complete",businessConfirmed:false}
  }
  if(board.reads>board.readLimit-2)return stop("task-budget")
  if(scene.remainingReads<2)return stop("share-budget")
  const mixed=mixedPlan(board,scene,args,o,rows,previous)
  if(mixed?.generated===false)return mixed
  const ready=nextSet(rows.filter(r=>!r.regressed),Math.min(6,board.offerLimit-board.offers))
  let plan=mixed
  if(!plan?.steps){
    if(ready.length)plan=prepareStages(board,materialize(board,o,ready),scene,previous)
    else{
      const goal=o.goals[(rows.find(r=>!r.met)?.number??1)-1]
      const id=freshIds(board)("await_")
      const step={id,stage:id,do:"observe",...goal,reject:o.reject,after:previous?[previous]:[]}
      plan={steps:[step],locked:new Map(),outline:[{id,checks:1,members:[],waitingOnly:true}]}
      o.anchor=id
    }
  }
  if(!plan.steps)return plan
  return {...plan,proof,frontier:{rows,planned:plan.planned??ready.map(r=>r.number),omitted:mixed?.omitted??[]}}
}

export function bindOutcomes(board,o,scene,plan){
  board.objective=o;board.lastObjective=plan.proof
  rememberOutcomes(o,scene,plan.proof)
  for(const {id} of plan.steps){
    const node=board.nodes.get(id)
    node.boundLease=scene.binding;node.pins=plan.locked.get(id)??new Map()
  }
}

export function startOutcomes(board,scene,args){
  const o=outcomeObjective(args.outcomes,args.reject,scene);o.binding=scene.binding
  const plan=prepareOutcomes(board,scene,args,o)
  if(!plan.steps)return plan
  board.plan(plan.steps,false);bindOutcomes(board,o,scene,plan)
  return {...board.status(),generated:true,outline:plan.outline,frontier:plan.frontier,next:"observe",dispatched:false}
}

// Check the contract again on every read, including proposal preflight. The
// matching goal may be addressed by a different selector in a manual bridge.
export function requirementBlock(o,proof,scene,node){
  const s=node.step
  if(!o?.links||s.do==="observe"||!proof?.results||scene.kind!=="desktop"||scene.canvas)return null
  const assigned=assignmentBlock(o,proof,s);if(assigned)return assigned
  const target=locate(scene,s.target,node.pins.get("target")).item
  if(!target)return null
  const effects=[s.expect,...s.also??[]].filter(Boolean).map(c=>({condition:c,ref:locate(scene,c.target).item?.ref}))
  for(const r of proof.results){
    const g=o.goals[r.number-1]
    if(r.ref!==target.ref){
      if(s.do==="select"&&g.state==="select"&&r.ok&&target.family&&
         scene.items.find(x=>x.ref===r.ref)?.family===target.family)return {reason:"outcome-conflict",number:r.number}
      if(!effects.some(e=>same(e.condition.target,g.target)||r.ref&&e.ref===r.ref))continue
    }else if(command(target.op,g.state)&&s.do!==g.state||g.state==="unselected"&&s.do==="select"){
      return {reason:"outcome-conflict",number:r.number}
    }
    const missing=o.links[r.number-1].filter(n=>!proof.results[n-1]?.ok)
    if(missing.length)return {reason:"outcome-dependency",number:r.number,missingOutcomes:missing}
    if(o.links[r.number-1].some(n=>!(s.when??[]).some(c=>same(c,o.goals[n-1]))))
      return {reason:"missing-live-guard",number:r.number,requires:o.links[r.number-1]}
  }
  return null
}

function planDetail(plan,ready,kind){
  return {kind,stage:plan.stages[0].id,before:plan.insertBefore,replace:plan.replaceFrom,
    goals:ready.map(r=>r.number),windows:[...new Set(ready.map(r=>r.slot))],
    actions:ready.map(r=>({number:r.number,slot:r.slot,do:r.do,needs:r.needs,previous:r.actual}))}
}

export function frontier(board,scene,finish,limits){
  const o=board.objective
  if(!o?.links||scene.kind!=="desktop"||scene.canvas||o.binding!==scene.binding)return null
  const proof=assessContract(scene,o,new Map(o.pins),board.reads)
  const {rows,reason}=analyze(o,scene,proof)
  const report={rows,verdict:proof.verdict,simultaneous:proof.simultaneous,businessConfirmed:false,
    ...(reason?{reason}:{}),next:proof.verdict==="met"?"verify":"inspect"}
  const explicitRequired=rows.filter(r=>!r.met&&o.manual.has(r.number)&&!
    [...o.assignments].some(([id,n])=>n===r.number&&board.nodes.has(id)&&!finish.has(board.nodes.get(id).status)))
    .map(r=>r.number)
  if(explicitRequired.length){
    report.explicitRequired=explicitRequired
    report.hint="这些目标没有正在进行的显式路径。请先核对原动作，按需补充路径或等待；不会自动重放。"
  }
  if(reason||!limits||scene.hold||scene.changes?.block||proof.verdict!=="waiting"||board.waiting()||board.hasRetired())return {report}
  const nodes=[...board.nodes.values()],exits=nodes.filter(n=>gate(n.step)),active=exits.find(n=>!finish.has(n.status))
  const live=active&&nodes.filter(n=>n.step.stage===active.step.id&&n!==active)
  const placeholder=active&&active.step.id===o.anchor&&!live.length&&limits.replaceFrom.includes(o.anchor)&&exits.at(-1)===active
  const room=Math.min(board.offerLimit-board.offers,taskCap.nodes-nodes.length-board.archive.length-1+(placeholder?1:0))
  let pool=rows,options={}
  if(placeholder)options.replace=o.anchor
  else if(active){
    if(!limits.insertBefore.includes(active.step.id))return {report}
    const needed=new Set()
    for(const n of live){
      const dest=locate(scene,n.step.target,n.pins.get("target")).item
      const result=dest&&proof.results.find(r=>r.ref===dest.ref)
      if(result)for(const i of o.links[result.number-1])if(!proof.results[i-1].ok)needed.add(i)
      for(const rule of n.step.when??[]){
        const i=o.goals.findIndex(g=>same(g,rule))
        if(i>=0&&!proof.results[i].ok)needed.add(i+1)
      }
    }
    pool=rows.filter(r=>needed.has(r.number)&&!live.some(n=>n.step.do!=="observe"&&
      locate(scene,n.step.target).item?.ref===proof.results[r.number-1].ref))
    options.before=active.step.id
  }else if(!limits.append)return {report}
  const ready=nextSet(pool,room)
  if(!ready.length){
    if(rows.some(r=>r.possibleEntrances?.length))report.next="inspect-entrances"
    else if(rows.some(r=>!r.met&&!r.blocked.length&&["missing","disabled"].includes(r.reason)))report.next="wait-or-locate"
    return {report}
  }
  if(ready[0].regressed){
    if(board.spent.length>=taskCap.goals||board.restorations.size>=taskCap.goals)return {report}
    options.repair=true
  }
  const plan=materialize(board,o,ready,options)
  const kind=options.repair?"restore-state":options.before?"prerequisite":"next-wave"
  report.next="preview"
  return {report,plan,detail:planDetail(plan,ready,kind)}
}

export function outcomeStatus(board,historyDone){
  const o=board.objective
  if(!o?.links)return {}
  const p=board.lastObjective,settled=p?.read===board.reads&&p.verdict==="met"&&!board.waiting()&&!board.lastHold&&!board.hasRetired()
  return {allObserved:historyDone&&settled,plannedStepsObserved:historyDone,outcomes:{count:o.goals.length,
    links:o.links,searchWindows:o.search,explicit:[...o.manual],assigned:[...o.assignments].map(([stage,number])=>({stage,number})),everMet:[...o.seen],recoveries:[...o.repaired],lastRead:p?.read??null,
    metAtLastRead:!!settled,requiresFinalCheck:true}}
}
