import {taskCap} from "./task-capacity.js"
import {locate} from "./task-world.js"
import {prepareStages} from "./task-stages.js"

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const unique=rules=>[...new Map(rules.map(r=>[JSON.stringify(r),r])).values()]
const allowed=new Set(["id","do","target","from","value","when","expect","also","reject","settle"])
const useRoles={fill:"fill",copy:"fill",set:"range",press:"press"}

// Only caller-supplied steps can introduce writes or invocations. A recipe
// belongs to one goal, is expanded once, and never participates in retries.
export function mixedPlan(board,scene,args,o,rows,previous){
  const input=args.steps??[],reserved=new Set([...board.nodes.keys(),...board.retired]),ids=new Set(reserved)
  const listed=args.outcomes.flatMap(r=>r.use??[])
  if(!listed.length&&!input.length)return null
  const pool=new Map(input.map(s=>[s.id,s]))
  if(pool.size!==input.length||new Set(listed).size!==listed.length||listed.length!==input.length||
     listed.some(id=>!pool.has(id)||reserved.has(id)))throw Error("use 须逐一引用本次 steps 的新编号，每步只归一个最终条件。")
  for(const s of input){
    const targets=[s.target,s.from,s.expect?.target,...[...s.when??[],...s.also??[],...s.reject??[]].map(c=>c.target)].filter(Boolean)
    if(Object.keys(s).some(k=>!allowed.has(k))||!Object.hasOwn(useRoles,s.do)||targets.some(t=>!t.slot||t.ref||t.role==="canvas"))
      throw Error("混合动作仅使用明确窗口的 fill、copy、set 和 press。按 use 顺序执行，不能带临时引用。")
    const hit=locate(scene,s.target),from=s.from&&locate(scene,s.from)
    if(hit.item?hit.item.op!==useRoles[s.do]:hit.status!=="missing"||!s.target.role)
      throw Error(s.id+" 的目标类型不符、身份不明确，或未给暂时缺失的对象指定角色。")
    if((s.do==="copy")!==!!s.from||from&&(!from.item&&from.status!=="missing"||from.item&&
       (from.item.op!=="fill"||from.item.ref===hit.item?.ref))||["set","fill"].includes(s.do)!==!!s.value||
       s.do==="set"&&!/^-?[0-9]{1,9}(?:[.][0-9]{1,6})?$/.test(s.value))throw Error(s.id+" 的转填来源或固定值无效。")
    ids.add(s.id)
  }
  const stages=[],steps=[],planned=[],visited=new Set(),omitted=[]
  function build(number){
    if(visited.has(number))return
    visited.add(number)
    const spec=args.outcomes[number-1],row=rows[number-1],goal=o.goals[number-1]
    for(const dep of row.needs)build(dep)
    if(row.met){if(spec.use)omitted.push({number,ids:spec.use});return}
    let stage="partGoal_"+number
    for(let i=1;ids.has(stage);i++)stage="partGoal_"+number+"_"+i
    ids.add(stage)
    const guards=row.needs.map(n=>o.goals[n-1]),use=[]
    if(spec.use){
      for(const [i,id] of spec.use.entries()){
        const s=pool.get(id),last=i===spec.use.length-1
        const when=unique([...guards,...s.when??[]])
        const expect=last?goal:s.expect
        if(when.length>6||last&&s.expect&&!same(goal,s.expect)||!expect&&(s.do==="press"||s.also?.length||s.reject?.length))
          throw Error(id+" 的前置过多或结果不匹配。中间按钮需 expect，末步结果由最终条件指定。")
        steps.push({...s,after:i?[use[i-1]]:[],when,...(expect?{expect}:{})});use.push(id)
      }
      o.assignments.set(stage,number)
    }else if(row.do&&!row.regressed){
      let id="pre_"+number
      for(let i=1;ids.has(id);i++)id="pre_"+number+"_"+i
      ids.add(id);use.push(id)
      steps.push({id,do:row.do,target:goal.target,expect:goal,when:guards})
    }
    if(!use.length){
      // Keep an unseen condition as a barrier on the dependent action. The
      // normal frontier can insert a state change once it becomes actionable.
      return
    }
    planned.push(number)
    stages.push({id:stage,goals:[goal],use})
  }
  args.outcomes.forEach((g,i)=>{if(g.use)build(i+1)})
  if(stages.length>taskCap.stages)throw Error("混合编排超出 32 段，请缩小本次目标。")
  if(!stages.length)return {omitted}
  const result=prepareStages(board,{stages,steps},scene,previous,ids)
  if(!result.steps)return result
  for(const step of result.steps){
    if(step.do==="observe")continue
    const pins=result.locked.get(step.id)??new Map()
    for(const [kind,rules] of [["when",step.when],["expect",[step.expect,...step.also??[]]],["reject",step.reject]]){
      for(const [i,c] of (rules??[]).entries()){
        if(!c)continue
        const hit=locate(scene,c.target)
        if(hit.item)pins.set(kind+":"+i,hit.item.ref)
        else if(hit.status!=="missing")throw Error(step.id+" 存在不明确的条件对象。")
      }
    }
    if(step.from){const item=locate(scene,step.from).item;if(item)pins.set("from",item.ref)}
    result.locked.set(step.id,pins)
  }
  return {...result,planned,omitted}
}

export function assignedNumber(o,s){
  return s.stage&&s.id!==s.stage?o?.assignments?.get(s.stage):undefined
}

export function assignmentBlock(o,proof,s){
  const number=assignedNumber(o,s)
  if(!number)return null
  const missing=o.links[number-1].filter(n=>!proof?.results?.[n-1]?.ok)
  if(missing.length)return {reason:"outcome-dependency",number,missingOutcomes:missing}
  if(o.links[number-1].some(n=>!s.when?.some(c=>same(c,o.goals[n-1]))))return {reason:"missing-live-guard",number}
  return null
}
