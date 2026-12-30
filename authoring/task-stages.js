import {taskCap} from "./task-capacity.js"
import {z} from "zod"
import {check,locate} from "./task-world.js"
import {prepareGoals} from "./task-goals.js"
import {assess,fact} from "./task-outcome.js"

export const stagesFor=name=>z.array(z.strictObject({id:name,goals:z.array(check).min(1).max(6),
  ifAll:z.array(check).min(1).max(3).optional(),use:z.array(name).min(1).max(12).refine(a=>new Set(a).size===a.length).optional(),reject:z.array(check).min(1).max(6).optional()})).min(1).max(taskCap.stages)
const unique=values=>[...new Set(values)]
export const gate=s=>!!s?.stage&&s.id===s.stage
const criteria=s=>[{target:s.target,state:s.state},...s.when??[]]
const deny=(stage,reason)=>({generated:false,stage,reason,next:"inspect",dispatched:false,authorized:false})

// Compile the model’s subgoals into the normal task graph. Every segment
// ends at a read-only barrier; its facts must hold in a single observation.
export function prepareStages(board,args,scene,previous=null,reserved=[]){
  if(scene.canvas||scene.kind!=="desktop"||scene.hold||scene.changes?.block)return deny(null,"need-stable-controls")
  const stages=args.stages,manual=args.steps??[],keys=[...stages,...manual].map(x=>x.id)
  if(unique(keys).length!==keys.length)return deny(null,"duplicate-id")
  const used=new Set(),steps=[],locked=new Map(),outline=[]
  const occupied=new Set([...keys,...reserved])
  let serial=0
  for(const stage of stages){
    const rows=[],reject=stage.reject??[],pins=new Map()
    let goals=stage.goals
    if(stage.use){
      const proof=assess(scene,goals,reject,pins,board.reads)
      if(!["waiting","met"].includes(proof.verdict))return deny(stage.id,proof.problem?.reason??proof.verdict)
      if(goals.some(g=>!g.target.slot||g.target.role==="canvas"))return deny(stage.id,"need-goal-slot")
      for(const id of stage.use){
        const s=manual.find(step=>step.id===id)
        if(!s||used.has(id)||s.stage||s.do==="tap"||s.source&&s.source!=="desktop"||!s.target.slot||
           s.after?.some(key=>!stage.use.includes(key)))return deny(stage.id,"invalid-stage-member")
        used.add(id);rows.push(s)
      }
    }else{
      const plan=prepareGoals(board,{goals,reject},scene,pins,true)
      if(!plan.rows)return deny(stage.id,plan.reason)
      goals=plan.goals
      const names=new Map()
      for(const {step} of plan.rows){
        let id;do{id="part_"+(++serial)}while(occupied.has(id))
        names.set(step.id,id)
      }
      for(const {step,item} of plan.rows){
        if(step.do==="observe")continue
        const id=names.get(step.id)
        rows.push({...step,id,after:(step.after??[]).map(k=>names.get(k))})
        if(item)locked.set(id,new Map([["target",item.ref],["expect:0",item.ref]]))
      }
    }
    const prior=previous?[previous]:[]
    const actions=new Set(),families=new Set()
    for(const s of rows){
      if(s.do==="observe")continue
      const hit=locate(scene,s.target).item;if(!hit)continue
      if(actions.has(hit.ref)||s.do==="select"&&hit.family&&families.has(hit.family))return deny(stage.id,"stage-collision")
      actions.add(hit.ref);if(hit.family&&s.do==="select")families.add(hit.family)
    }
    for(const row of rows){
      const vetoes=[...row.reject??[]]
      for(const rule of reject)if(!vetoes.some(v=>JSON.stringify(v)===JSON.stringify(rule)))vetoes.push(rule)
      if(vetoes.length>6||vetoes.length&&!row.expect&&row.do!=="observe")return deny(stage.id,"need-step-effect")
      const item=locate(scene,row.target)
      if(!item.item&&(item.status!=="missing"||row.target.ref))return deny(stage.id,item.status)
      if(item.item&&!locked.has(row.id))locked.set(row.id,new Map([["target",item.item.ref]]))
      steps.push({...row,stage:stage.id,after:unique([...prior,...row.after??[]]),reject:vetoes})
    }
    const members=rows.map(s=>s.id)
    steps.push({id:stage.id,stage:stage.id,do:"observe",...goals[0],when:goals.slice(1),reject,after:[...prior,...members]})
    locked.set(stage.id,pins)
    outline.push({id:stage.id,members,after:previous,checks:goals.length,derived:!stage.use})
    previous=stage.id
  }
  if(used.size!==manual.length)return deny(null,"unused-step")
  if(steps.length>taskCap.nodes||board.offers>=board.offerLimit||board.reads>=board.readLimit||!scene.remainingReads)return deny(null,"task-budget")
  return {steps,locked,outline}
}

export function buildStages(board,args,scene){
  const proposal=prepareStages(board,args,scene)
  if(!proposal.steps)return proposal
  const {steps,locked,outline}=proposal
  board.plan(steps,false)
  for(const n of board.nodes.values()){
    n.boundLease=scene.binding
    if(locked.has(n.step.id))n.pins=locked.get(n.step.id)
  }
  return {...board.status(),generated:true,outline,next:"observe",dispatched:false}
}

// Revalidate after route insertion, amendment, full revision and restore.
export function validateStages(steps){
  if(steps.some(s=>s.guardCount&&(!gate(s)||s.guardCount>(s.when?.length??0))))throw Error("选段条件须在阶段出口末尾保留。")
  if(!steps.some(s=>s.stage))return
  const done=new Map(),parents=new Map(),groups=new Map()
  for(const s of steps){
    if(!s.stage||s.do==="tap"||s.source&&s.source!=="desktop")throw Error("分阶段任务的每一步都要属于一个控件阶段。")
    const ancestors=new Set()
    for(const id of s.after??[]){ancestors.add(id);for(const key of parents.get(id))ancestors.add(key)}
    parents.set(s.id,ancestors)
    if(gate(s)){
      if(s.do!=="observe"||!s.state||s.when?.length>5)throw Error("阶段出口只接受 1–6 个只读条件。")
      done.set(s.stage,s)
    }else{
      const group=groups.get(s.stage)??[];group.push(s);groups.set(s.stage,group)
    }
  }
  if(done.size>taskCap.stages||[...groups.keys()].some(key=>!done.has(key)))throw Error("缺少阶段出口或阶段数超过 32。")
  let previous=null
  for(const [id,exit] of done){
    const members=groups.get(id)??[]
    if(previous&&![exit,...members].every(s=>parents.get(s.id).has(previous))||
       members.some(s=>!parents.get(id).has(s.id)))throw Error("不能绕过原阶段的核对点，请先检查依赖。")
    for(const s of members)if(exit.reject?.some(rule=>!s.reject?.some(r=>JSON.stringify(r)===JSON.stringify(rule))))
      throw Error("阶段成员必须保留本阶段的失败条件。")
    if(exit.guardCount)for(const rule of exit.when.slice(-exit.guardCount)){
      if(members.some(s=>!s.when?.some(c=>JSON.stringify(c)===JSON.stringify(rule))))
        throw Error("已选路径的步骤须保留选段条件。请重新观察或替换未执行的阶段。")
    }
    previous=id
  }
}

export function stageConflict(board,scene,finish){
  if(scene.kind!=="desktop"||scene.canvas)return null
  const nodes=[...board.nodes.values()],current=nodes.find(n=>gate(n.step)&&!finish.has(n.status))
  if(!current||current.boundLease&&current.boundLease!==scene.binding)return null
  const guarded=new Set(),selectedFamilies=new Set()
  if(current.step.guardCount){
    const tests=criteria(current.step)
    for(let i=tests.length-current.step.guardCount;i<tests.length;i++){
      const evidence=fact(scene,tests[i],"expect:"+i,current.pins)
      if(!evidence.ok)return "stage-guard"
      guarded.add(evidence.ref)
      if(tests[i].state==="select"){
        const family=scene.items.find(x=>x.ref===evidence.ref)?.family
        if(!family)return "stage-guard"
        selectedFamilies.add(family)
      }
    }
  }
  const targets=new Set(),families=new Set()
  for(const node of nodes){
    const s=node.step
    if(s.stage!==current.step.id||s.do==="observe")continue
    const x=locate(scene,s.target,node.pins.get("target")).item;if(!x)continue
    if(guarded.has(x.ref)||s.do==="select"&&selectedFamilies.has(x.family))return "stage-guard"
    if(node.exploration)continue
    if(targets.has(x.ref)||s.do==="select"&&(!x.family||families.has(x.family)))return "stage-collision"
    targets.add(x.ref);if(s.do==="select")families.add(x.family)
  }
  return null
}

export function readStage(node,scene,read,record=false){
  const s=node.step
  if(!gate(s)||scene.canvas||scene.kind!=="desktop"||node.boundLease&&node.boundLease!==scene.binding)
    throw Error("请在原控件现场核对该阶段；换共享后先核对旧任务。")
  const pins=record?node.pins:new Map(node.pins)
  const proof={...assess(scene,criteria(s),s.reject??[],pins,read),stage:s.id,dispatched:false,authorized:false}
  if(record)node.evidence=proof
  return proof
}

export function stageStatus(board,finish){
  const nodes=[...board.nodes.values()],exits=nodes.filter(n=>gate(n.step))
  if(!exits.length)return {}
  const stages=exits.map(n=>{
    const id=n.step.id,group=nodes.filter(row=>row.step.stage===id&&row!==n)
    return {id,status:n.status,checks:criteria(n.step).length,...(n.step.guardCount?{guardCount:n.step.guardCount}:{}),members:group.map(row=>row.step.id),
      outstanding:group.filter(row=>!finish.has(row.status)).map(row=>row.step.id),
      ...(n.evidence?{lastCheck:{read:n.evidence.read,verdict:n.evidence.verdict,historical:true}}:{})}
  })
  return {stages,currentStage:stages.find(s=>!finish.has(s.status))?.id??null,finalStage:stages.at(-1).id}
}
