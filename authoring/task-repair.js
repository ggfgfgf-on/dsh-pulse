import {taskCap} from "./task-capacity.js"
import {locate} from "./task-world.js"
import {assess} from "./task-outcome.js"
import {gate,readStage} from "./task-stages.js"
import {freshIds,stableChange} from "./task-frontier.js"

const checks=s=>[{target:s.target,state:s.state},...s.when??[]]
const conditions=rows=>[...new Map(rows.map(c=>[JSON.stringify(c),c])).values()]

// Earlier screens may legitimately disappear. Only a condition explicitly
// required by the current stage can trigger a staged restoration suggestion.
export function reviewStages(board,scene,finish,limits){
  if(board.objective||scene.canvas||scene.kind!=="desktop")return null
  const nodes=[...board.nodes.values()],exits=nodes.filter(n=>gate(n.step))
  const active=exits.find(n=>!finish.has(n.status))
  const past=exits.filter(n=>finish.has(n.status)&&n.boundLease===scene.binding)
  if(!past.length)return null
  const report={checked:[],drift:[],historical:true,businessConfirmed:false}
  const latest=new Map()
  for(const exit of past){
    const proof=readStage(exit,scene,board.reads)
    report.checked.push({id:exit.step.id,current:proof.verdict})
    for(const r of proof.results){
      const ref=exit.pins.get(r.field)
      if(ref)latest.set(ref,{exit,proof,r})
      if(!r.ok)report.drift.push({id:exit.step.id,condition:r.number,reason:r.reason,expected:r.expected,actual:r.actual})
    }
  }
  if(!active||!limits?.insertBefore.includes(active.step.id)||board.nodes.size>taskCap.nodes-2||scene.hold||scene.changes?.block||
    board.stopReason||board.waiting()||board.hasRetired()||active.step.guardCount)return {report}
  const current=nodes.filter(n=>n.step.stage===active.step.id&&n!==active)
  const suggestions=new Map()
  for(const n of current){
    const s=n.step
    if(n.block?.reason!=="state"||!/^when:[0-5]$/.test(n.block.field)||n.boundLease!==scene.binding)continue
    const pin=n.pins.get(n.block.field),origin=latest.get(pin)
    if(!pin||!origin||origin.proof.verdict!=="waiting"||origin.r.reason!=="state"||origin.r.ref!==pin)continue
    const rule=s.when[Number(n.block.field.slice(5))],item=locate(scene,rule.target,pin).item
    if(!item||!stableChange(item,rule.state)||origin.r.expected!==rule.state||!rule.target.slot)continue
    const stage=origin.exit.step
    if(stage.guardCount||origin.proof.results.some(r=>!r.ok&&r!==origin.r))continue
    const writers=nodes.filter(row=>row.step.stage===stage.id&&row.step.do!=="observe"&&row.pins.get("target")===pin)
    if(writers.length!==1)continue
    const old=writers[0],prior=old.step
    if(!finish.has(old.status)||old.correction||old.exploration||old.boundLease!==scene.binding||board.restorations.has(prior.id)||
       prior.do!==rule.state||prior.expect?.state!==rule.state||prior.also?.length||old.pins.get("expect:0")!==pin||
       locate(scene,prior.target,pin).item?.ref!==pin)continue
    // Exclude intervening writes and competing selections, even if the new
    // plan happens to reuse a different spelling of the same selector.
    const conflicts=nodes.slice(nodes.indexOf(old)+1).some(row=>{
      if(row.step.do==="observe")return false
      const hit=locate(scene,row.step.target).item
      return row.pins.get("target")===pin||hit?.ref===pin||item.family&&hit?.family===item.family&&row.step.do==="select"
    })
    if(conflicts)continue
    const guards=conditions([...(prior.when??[]),...checks(stage).filter((_,i)=>i!==origin.r.number-1)])
    const reject=conditions([...(prior.reject??[]),...(stage.reject??[]),...(active.step.reject??[]),...(s.reject??[])])
    if(guards.length>6||reject.length>6)continue
    const intact=(prior.when??[]).every((c,i)=>{
      const frozen=old.pins.get("when:"+i)
      return frozen&&locate(scene,c.target,frozen).item?.ref===frozen
    })
    if(!intact||!["met","clear"].includes(assess(scene,guards,reject,new Map(),board.reads).verdict))continue
    suggestions.set(pin,{prior,stage,guards,reject,item,forStep:s.id,goal:checks(stage)[origin.r.number-1]})
  }
  if(suggestions.size!==1)return {report}
  const {prior,stage,guards,reject,item,forStep,goal}=suggestions.values().next().value
  const name=freshIds(board),id=name("restore_"),step=name("adjust_")
  const plan={insertBefore:active.step.id,stages:[{id,goals:[goal],reject,use:[step]}],
    steps:[{id:step,do:prior.do,target:prior.target,expect:goal,when:guards}]}
  return {report,plan,detail:{kind:"restore-stage",stage:id,fromStage:stage.id,origin:prior.id,forStep,before:active.step.id,
    slot:item.slot,previous:item.state,expected:goal.state}}
}
