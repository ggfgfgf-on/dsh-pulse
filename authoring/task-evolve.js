import {taskCap} from "./task-capacity.js"
import {randomUUID} from "node:crypto"
import {gate,prepareStages,readStage} from "./task-stages.js"
import {locate} from "./task-world.js"
import {fits,assessContract} from "./task-outcome.js"
import {frontier} from "./task-frontier.js"
import {reviewStages} from "./task-repair.js"
import {offerScouts,findScout,installScout} from "./task-scout.js"

const fail=(reason,detail={})=>({changed:false,reason,...detail,authorized:false,dispatched:false})
const editable=n=>!n.attempts&&!n.correction&&!n.reissued&&!n.redacted&&!n.exploration&&!n.expiredRoute&&["ready","waiting"].includes(n.status)
const key=n=>n.step.id
const stages=board=>[...board.nodes.values()].filter(n=>gate(n.step))
const members=(board,id)=>[...board.nodes.values()].filter(n=>n.step.stage===id)
const criteria=s=>[{target:s.target,state:s.state},...s.when??[]]
const describe=({target,state})=>({slot:target.slot,label:target.label,role:target.role,group:target.group,state})

// Insertion can retie untouched roots. A replacement may retain the completed
// members of the current stage, but never discard an attempted or reserved action.
function boundaries(board,finish){
  const exits=stages(board),insertBefore=[],replaceFrom=[],keepId=[]
  let cleanTail=true
  for(const exit of exits.slice().reverse()){
    const id=key(exit),group=members(board,id),untouched=group.every(editable)
    if(untouched&&exits.length<taskCap.stages&&board.nodes.size<taskCap.nodes)insertBefore.unshift(id)
    if(cleanTail&&editable(exit)&&group.every(n=>editable(n)||finish.has(n.status))){
      replaceFrom.unshift(id)
      if(!untouched)keepId.push(id)
    }
    cleanTail&&=untouched
  }
  return {append:exits.length<taskCap.stages&&board.nodes.size<taskCap.nodes&&exits.every(n=>finish.has(n.status)),insertBefore,replaceFrom,keepId}
}

// Only a returned observation can seed a continuation, never an internal
// preflight read, a cached status, a screenshot or a stage verification.
export function stageFeedback(board,scene,finish,crossed){
  const exits=stages(board)
  if(!exits.length||scene.canvas||scene.kind!=="desktop")return {}
  const newlyChecked=exits.filter(n=>!crossed.has(key(n))&&finish.has(n.status)).map(key)
  const active=exits.find(n=>!finish.has(n.status))
  const result={newlyChecked,at:active?key(active):null}
  const last=exits.filter(n=>finish.has(n.status)).at(-1)
  if(last&&last.boundLease===scene.binding){
    const proof=readStage(last,scene,board.reads)
    result.lastCheckpoint={id:key(last),current:proof.verdict,historical:true,businessConfirmed:false}
  }
  const limited=board.waiting()||scene.hold||board.lastHold||board.stopReason&&board.stopReason!=="stage-guard"||board.hasRetired()||board.changePaused||
    board.objective&&!board.objective.links||board.generated||!board.fresh||board.channel||board.offers>=board.offerLimit||board.reads>board.readLimit-5||scene.remainingReads<5||
    [...board.nodes.values()].some(n=>!finish.has(n.status)&&n.boundLease&&n.boundLease!==scene.binding)
  const limits=limited?null:boundaries(board,finish)
  const adaptive=board.objective?.links
  const current=adaptive?frontier(board,scene,finish,limits):reviewStages(board,scene,finish,limits)
  const feedback={stageFeedback:result,...(current?{[adaptive?"frontier":"stageReview"]:current.report}:{})}
  if(adaptive)Object.assign(feedback,offerScouts(board,scene,finish,limits))
  if(!limits||!limits.append&&!limits.insertBefore.length&&!limits.replaceFrom.length)return feedback
  board.fresh.evolve=true
  if(current?.detail)board.fresh.auto=current.detail
  return {...feedback,evolve:{read:board.reads,...limits,...(current?.detail?{auto:current.detail}:{}),
    hint:"有 auto 时用 version、read、auto:true 预览建议。也可自己写 stages。append 为真可直接续段；否则指定 insertBefore 或 replaceFrom。后者替换到末尾，keepId 中的段须保留首段编号。"}}
}

// Alternatives must encode disjoint states of the same stable controls. A
// missing object or a partial reading can never select a fallback branch.
const pairs=[["on","off"],["expand","collapse"],["select","unselected"],["enabled","disabled"]]
function choose(scene,args){
  const {stages,steps=[]}=args
  if(!stages.some(s=>s.ifAll))return {incoming:stages.slice(),manual:steps}
  if(stages.length<2||stages.length>4||!stages.every(s=>s.ifAll))return fail("need-2-to-4-choices")
  const names=[...stages,...steps].map(s=>s.id),used=stages.flatMap(s=>s.use??[])
  if(new Set(names).size!==names.length||used.length!==steps.length||new Set(used).size!==used.length||
     !steps.every(s=>used.includes(s.id)))return fail("invalid-choice-ids")
  const rows=[],states=new Set()
  for(const stage of stages){
    const readings=stage.ifAll.map(c=>{
      const item=c.target.slot&&locate(scene,c.target).item
      const domain=pairs.findIndex(pair=>pair.includes(c.state))
      if(!item||domain<0||item.state==="unavailable"||domain!==3&&!pairs[domain].includes(item.state)||
         domain===3&&!item.enabled&&item.state!=="disabled")return null
      return {ref:item.ref,domain,want:c.state,actual:domain===3?item.enabled?"enabled":"disabled":item.state}
    })
    if(readings.some(x=>!x)||new Set(readings.map(x=>x.ref)).size!==readings.length)return fail("unclear-choice",{stage:stage.id})
    const signature=JSON.stringify(readings.map(r=>[r.ref,r.domain]))
    const vector=JSON.stringify(readings.map(r=>r.want))
    if((rows.length&&signature!==rows[0].signature)||states.has(vector))return fail("need-distinct-choices")
    rows.push({stage,readings,signature});states.add(vector)
  }
  const selected=rows.filter(row=>row.readings.every(r=>r.actual===r.want))
  if(selected.length!==1)return fail("no-unique-choice",{actual:rows[0].readings.map(r=>r.actual)})
  const {stage}=selected[0]
  return {incoming:[stage],manual:steps.filter(s=>stage.use?.includes(s.id)),
    choice:{selected:stage.id,skipped:stages.filter(s=>s!==stage).map(s=>s.id),when:stage.ifAll.map(describe)}}
}

function attachGuards(scene,steps,locked,stage,guards){
  const exit=steps.find(s=>s.id===stage),tests=criteria(exit)
  if(tests.length+guards.length>6)return fail("too-many-checks",{stage})
  const controls=guards.map(g=>locate(scene,g.target).item)
  if(controls.some((x,i)=>!x||!fits(x,guards[i].state)))return fail("choice-no-longer-matches",{stage})
  const refs=controls.map(x=>x.ref)
  const keepSelected=controls.filter((x,i)=>guards[i].state==="select")
  if(keepSelected.some(x=>!x.family))return fail("unconfirmed-selection",{stage})
  for(const [i,ref] of refs.entries())locked.get(stage).set("expect:"+(tests.length+i),ref)
  exit.guardCount=guards.length;exit.when.push(...guards)
  for(const s of steps){
    if(s.stage!==stage||gate(s))continue
    const pins=locked.get(s.id)??new Map()
    if(s.do!=="observe"&&refs.includes(pins.get("target")))return fail("choice-would-write-guard",{id:s.id})
    if(s.do==="select"){
      const family=locate(scene,s.target,pins.get("target")).item?.family
      const conflict=family&&keepSelected.find(x=>x.family===family)
      if(conflict)return fail("choice-would-clear-selection",{id:s.id,stage,conflict:{slot:conflict.slot,label:conflict.label}})
    }
    const rules=[...s.when??[]]
    for(const [i,g] of guards.entries()){
      let pos=rules.findIndex(r=>JSON.stringify(r)===JSON.stringify(g))
      if(pos<0){pos=rules.length;rules.push(g)}
      pins.set("when:"+pos,refs[i])
    }
    if(rules.length>6)return fail("too-many-conditions",{id:s.id})
    s.when=rules;locked.set(s.id,pins)
  }
  return null
}

// Carry a satisfied state through a partial edit without synthesizing a second
// operation for the same control. The new gate must still read that state.
function reuseStates(scene,proposal,retained){
  const row=proposal.outline[0]
  if(!row.derived)return
  const existing=new Map()
  for(const n of retained){
    if(!["on","off","expand","collapse","select"].includes(n.step.do)||n.boundLease!==scene.binding)continue
    const pin=n.pins.get("target"),item=pin&&locate(scene,n.step.target,pin).item
    if(item?.state===n.step.do)existing.set(pin,n.step)
  }
  const aliases=new Map()
  for(const s of proposal.steps){
    if(s.stage!==row.id||gate(s))continue
    const old=existing.get(proposal.locked.get(s.id)?.get("target"))
    if(old&&old.do===s.do)aliases.set(s.id,old.id)
  }
  if(!aliases.size)return
  for(const id of aliases.keys())proposal.locked.delete(id)
  proposal.steps=proposal.steps.filter(s=>!aliases.has(s.id))
  row.members=row.members.filter(id=>!aliases.has(id))
  for(const s of proposal.steps)if(s.stage===row.id)s.after=s.after.map(id=>aliases.get(id)??id)
}

function compose(board,scene,args,finish,compile){
  const nodes=[...board.nodes.values()],exits=stages(board),limits=boundaries(board,finish)
  const {replaceFrom,insertBefore}=args,anchor=replaceFrom??insertBefore
  if(!exits.length||board.objective&&!board.objective.links||board.generated||nodes.some(n=>!n.step.stage)||board.hasRetired()||
    (replaceFrom?!limits.replaceFrom.includes(anchor):insertBefore?!limits.insertBefore.includes(anchor):!limits.append))
    return fail("boundary-changed")
  const index=anchor?exits.findIndex(n=>key(n)===anchor):exits.length
  const previous=index?key(exits[index-1]):null
  const tail=exits.slice(index).map(key),before=nodes.filter(n=>!tail.includes(n.step.stage))
  const retained=replaceFrom?members(board,anchor).filter(n=>finish.has(n.status)):[]
  const keep=retained.length>0
  const selection=choose(scene,args)
  if(!selection.incoming)return selection
  const {incoming,manual,choice}=selection
  if(keep&&choice)return fail("choose-at-untouched-boundary",{id:anchor})
  const original=keep?exits[index].step:null
  const guards=original?.guardCount?original.when.slice(-original.guardCount):incoming[0].ifAll
  if(keep&&incoming[0].id!==anchor)return fail("keep-active-stage-id",{id:anchor})
  if(keep){
    const reject=exits[index].step.reject??[]
    if(incoming[0].reject&&JSON.stringify(incoming[0].reject)!==JSON.stringify(reject))return fail("keep-active-veto",{id:anchor})
    incoming[0]={...incoming[0],reject}
  }
  const reserved=new Set([...board.nodes.keys(),...board.retired])
  for(const s of [...incoming,...manual]){
    if(reserved.has(s.id)&&!(s===incoming[0]&&replaceFrom&&s.id===anchor))return fail("need-new-id",{id:s.id})
  }
  const proposal=prepareStages(board,{stages:incoming,steps:manual},scene,previous,reserved)
  if(!proposal.steps)return fail(proposal.reason,{stage:proposal.stage})
  if(keep)reuseStates(scene,proposal,retained)
  const {steps,locked,outline}=proposal
  if(original?.guardCount){
    const exit=exits[index],offset=criteria(original).length-original.guardCount
    if(guards.some((g,i)=>!locate(scene,g.target,exit.pins.get("expect:"+(offset+i))).item))return fail("choice-object-changed",{id:anchor})
  }
  if(guards){
    const issue=attachGuards(scene,steps,locked,incoming[0].id,guards)
    if(issue)return issue
  }
  if(keep){
    const exit=steps.find(s=>s.id===anchor)
    exit.after=[...new Set([...exit.after,...retained.map(key)])]
    if(exit.after.length>16)return fail("too-many-members")
    const used=new Set(),families=new Set()
    for(const s of [...retained.map(n=>n.step),...steps.filter(s=>s.stage===anchor)]){
      if(s.do==="observe")continue
      const hit=locate(scene,s.target).item;if(!hit)continue
      if(used.has(hit.ref)||s.do==="select"&&hit.family&&families.has(hit.family))return fail("stage-collision",{id:s.id})
      used.add(hit.ref);if(s.do==="select"&&hit.family)families.add(hit.family)
    }
  }
  const rest=nodes.filter(n=>tail.includes(n.step.stage)&&!retained.includes(n))
  const removed=replaceFrom?rest.map(key).filter(id=>id!==incoming[0].id):[]
  const retied=new Map(),last=incoming.at(-1).id
  const suffix=insertBefore?rest.map(n=>{
    const s=n.step;if(s.stage!==anchor)return s
    const after=s.after??[]
    if(previous&&!after.includes(previous))return s
    retied.set(s.id,n)
    return {...s,after:[...after.filter(id=>id!==previous),last]}
  }):[]
  const list=[...before.map(n=>n.step),...retained.map(n=>n.step),...steps,...suffix]
  if(list.length+board.archive.length>taskCap.nodes||list.filter(gate).length>taskCap.stages||board.retired.size+removed.length+nodes.filter(n=>n.exploration&&!finish.has(n.status)).length>128)
    return fail("graph-budget")
  const ordered=compile(list)
  const preview={...(choice?{choice}:{}),mode:replaceFrom?"replace-tail":insertBefore?"insert":"append",anchor,after:previous,removed,
    removedSteps:removed.filter(id=>!tail.includes(id)),keptMembers:retained.map(key),preservedHistory:nodes.filter(n=>finish.has(n.status)).map(key),
    removedChecks:replaceFrom?exits.slice(index).map(n=>({id:key(n),goals:criteria(n.step).map(describe),reject:(n.step.reject??[]).map(describe)})):[],
    stages:outline.map(row=>{
      const exit=steps.find(s=>s.id===row.id)
      return {...row,checks:criteria(exit).length,goals:criteria(exit).map(describe),reject:exit.reject.map(describe)}
    }),actions:steps.filter(s=>!gate(s)).map(s=>({id:s.id,stage:s.stage,do:s.do,settle:s.settle,...describe(s),
      after:s.after,located:!!locked.get(s.id)?.has("target"),...(s.value!==undefined?{valueOmitted:true}:{}),
      ...(s.from?{from:describe({target:s.from})}:{}),when:(s.when??[]).map(describe),
      expect:s.expect?describe(s.expect):undefined,also:(s.also??[]).map(describe),reject:(s.reject??[]).map(describe)})),
    totalNodes:list.length,totalStages:list.filter(gate).length}
  return {ordered,locked,preview,retied,steps}
}
function expire(board,id){if(board.retargetPreview?.id===id)board.retargetPreview=null}

export function evolve(board,scene,args,finish,compile,seed){
  const prior=board.retargetPreview,adopting=!!args.changeId
  board.retargetPreview=null
  const source=adopting?prior:seed
  if(!source||source.version!==board.version||source.epoch!==board.epoch||source.read+1!==board.reads||
     source.lease!==scene.binding||source.stamp!==scene.stamp||performance.now()>=source.until||
     (adopting?(source.kind!=="evolve"||source.id!==args.changeId):!source.evolve||args.read!==source.read))
    return fail("feedback-expired")
  if(scene.kind!=="desktop"||scene.canvas||scene.hold||scene.changes?.block||board.waiting()||board.group||board.hasRetired())
    return fail("need-stable-controls")
  const need=adopting?3:4
  if(board.offers>=board.offerLimit||Math.min(scene.remainingReads,board.readLimit-board.reads)<need)return fail("insufficient-budget")
  const proposal=adopting?prior.proposal:args
  if(board.objective?.links){
    const o=board.objective
    if(o.binding!==scene.binding||assessContract(scene,o,new Map(o.pins),board.reads).verdict!=="waiting")
      return fail("outcomes-changed")
  }
  const compute=board.objective?.links?frontier:reviewStages
  const automatic=proposal.auto?compute(board,scene,finish,boundaries(board,finish)):null
  if(proposal.auto&&(!automatic?.plan||JSON.stringify(automatic.detail)!==JSON.stringify(source.auto)))return fail("outcomes-changed")
  const scout=proposal.scout?findScout(board,scene,finish,boundaries(board,finish),proposal,source,adopting):null
  if(proposal.scout&&!scout)return fail("scout-expired")
  const result=compose(board,scene,scout?.plan??automatic?.plan??proposal,finish,compile)
  if(!result.ordered)return result
  const {ordered,locked,preview,retied}=result
  if(scout)preview.scout=scout.detail
  if(automatic||scout){
    if(automatic)preview.auto=automatic.detail
    for(const s of result.steps){
      if(gate(s))continue
      const pins=locked.get(s.id)
      if(!pins?.has("target"))return fail("automatic-target-missing")
      for(const [field,rules] of [["when",s.when],["expect",[s.expect]],["reject",s.reject]]){
        for(const [i,c] of (rules??[]).entries()){
          const hit=locate(scene,c.target)
          if(!hit.item){
            if(field==="reject"&&hit.status==="missing")continue
            return fail("automatic-condition-changed")
          }
          pins.set(field+":"+i,hit.item.ref)
        }
      }
    }
  }
  if(!adopting){
    const id=randomUUID()
    board.retargetPreview={id,kind:"evolve",proposal,preview,auto:automatic?.detail,scout:scout?.seed,version:board.version,epoch:board.epoch,
      lease:scene.binding,stamp:scene.stamp,read:board.reads,until:performance.now()+60000}
    setTimeout(expire,60000,board,id).unref?.()
    return {changed:false,changeId:id,preview,next:"evolve",dispatched:false,authorized:false}
  }
  if(JSON.stringify(prior.preview)!==JSON.stringify(preview)||performance.now()>=prior.until)return fail("preview-changed")
  board.plan(ordered,true,{localRoute:true})
  for(const id of preview.removed)board.retired.add(id)
  for(const [id,n] of retied){
    const updated=board.nodes.get(id)
    updated.pins=new Map(n.pins);updated.boundLease=n.boundLease;updated.rebound=n.rebound
    if(n.amendment)updated.amendment=n.amendment
  }
  for(const {id} of result.steps){
    const n=board.nodes.get(id);n.pins=locked.get(id)??new Map();n.boundLease=scene.binding
  }
  if(scout)installScout(board,scene,scout)
  const objective=board.objective
  if(objective?.anchor&&!board.nodes.has(objective.anchor))delete objective.anchor
  if(["restore-state","restore-stage"].includes(automatic?.detail.kind)){
    const meta=automatic.detail,step=automatic.plan.steps[0],node=board.nodes.get(step.id)
    if(meta.kind==="restore-state"){
      objective.repaired.add(meta.goals[0])
      board.spent.push(objective.goals[meta.goals[0]-1])
    }
    // Older checkpoints used the former outcome index; it need not be dense.
    let index=1
    while(board.restorations.has("#"+index))index++
    const origin=meta.origin??"#"+index
    board.restorations.set(origin,step.id);node.correction=true;node.restoreLease=scene.binding
  }
  return {...board.status(),changed:true,revision:preview,next:"observe",dispatched:false}
}
