import {taskCap} from "./task-capacity.js"
import {createHash} from "node:crypto"
import {z} from "zod"
import {journal} from "./task-program.js"
import {deflateRawSync,inflateRawSync} from "node:zlib"
import {outcomeObjective} from "./task-frontier.js"
import {target,check} from "./task-world.js"
import {inputShape,shapeSchema,drivePolicy,driveShape,signalIssue,hoverShape,hoverPolicy} from "./task-input.js"

export function taskScope(workspace,slot=1){
  if(!Number.isInteger(slot)||slot<1||slot>4)throw Error("无效的断点位置。")
  return createHash("sha256").update("Pulse/board/"+slot+"\0"+workspace).digest("hex")
}
const states=["observed","matched","same","postcondition","user-confirmed","retired","withdrawn","reserved","waiting"]
const held=new Set(["proposing","preview","waiting-signal","started","unknown","check-result","visual-change"])
const name=z.string().regex(/^[A-Za-z][a-zA-Z0-9_-]{0,31}$/)
const numbers=z.array(z.number().int().min(1).max(taskCap.goals)).max(taskCap.goals)
const privateSelector=target.omit({ref:true})
const savedAction=z.strictObject({id:name,stage:name,do:name,status:z.enum(states.slice(0,5)),attempts:z.number().int().min(0).max(3),
  target:privateSelector,skippedAsMet:z.literal(true).optional()})
const saved=z.strictObject({format:z.literal(1),program:journal.optional(),reads:z.number().int().min(0).max(taskCap.counter),offers:z.number().int().min(0).max(taskCap.counter),
  steps:z.array(z.strictObject({step:z.record(z.string(),z.unknown()),state:z.enum(states),
    compensation:z.literal(true).optional(),hoverStop:hoverShape.optional(),requiresIdentity:z.array(z.string().regex(/^(target|from|expect|(via|alternatives|when|also|reject):[0-5])$/)).min(1).max(26).optional(),inputShape:shapeSchema.optional(),drive:driveShape.optional(),issue:z.string().refine(k=>!!signalIssue(k)).optional(),routes:z.number().int().min(0).max(3).optional(),
    reissued:name.optional(),skippedAsMet:z.literal(true).optional(),navigation:z.boolean(),requiresTrigger:z.boolean(),requiresVeto:z.boolean(),attempts:z.number().int().min(0).max(3)})).min(1).max(taskCap.nodes),
  restorations:z.array(z.tuple([z.union([name,z.string().regex(/^#([1-9]|[1-3][0-9]|4[0-8])$/)]),name])).max(taskCap.goals).optional(),
  scoutUsed:z.number().int().min(0).max(taskCap.stages).optional(),bridgeUses:z.number().int().min(0).max(2).optional(),
  pairedReview:z.literal(true).optional(),
  archive:z.array(savedAction).max(taskCap.nodes).optional(),
  spent:z.array(check.extend({target:privateSelector})).max(taskCap.goals).optional(),
  coverage:z.strictObject({seen:numbers,repaired:numbers,anchor:name.optional(),manual:numbers.optional(),
    assignments:z.array(z.tuple([name,z.number().int().min(1).max(taskCap.goals)])).max(taskCap.stages).optional()}).optional(),
  retired:z.array(name).max(128),objective:z.record(z.string(),z.unknown()).optional(),
  history:z.array(z.strictObject({id:name,status:z.string().regex(/^[a-z-]{1,32}$/),read:z.number().int().min(0).max(taskCap.counter)})).max(48)})

// Positive list: never serialize a live Board, an input, a mark or a grant.
function selector({slot,role,label,group,aliases}){return {slot,role,label,group,aliases}}
const rule=r=>({target:selector(r.target),state:r.state})
function intent(s){
  return {id:s.id,fileEvidence:s.fileEvidence,receipt:s.receipt,stage:s.stage,guardCount:s.guardCount,do:s.do,gesture:s.gesture,settle:s.settle,source:s.source,state:s.state,after:s.after,target:selector(s.target),
    from:s.from&&selector(s.from),destination:s.destination&&selector(s.destination),when:s.when?.map(rule),expect:s.expect&&rule(s.expect),
    reject:s.reject?.map(rule),also:s.also?.map(rule),via:s.via?.map(selector),searchWindows:s.searchWindows,alternatives:s.alternatives?.map(selector)}
}
export function bindingFields(s){
  const refs=[["target",s.target],["from",s.from],["expect",s.expect?.target]]
  for(const key of ["via","alternatives","when","also","reject"])for(const [i,c] of (s[key]??[]).entries())
    refs.push([key+":"+i,c.target??c])
  return s.do==="tap"?[]:refs.filter(([,target])=>target?.ref).map(([field])=>field)
}
export function taskDraft(board){
  const o=board.objective
  const steps=[...board.nodes.values()].map(n=>({step:intent(n.step),attempts:n.attempts,routes:board.routeCounts.get(n.step.id),
    ...(n.reissued?{reissued:n.reissued}:{}),...(n.omitted?{skippedAsMet:true}:{}),navigation:!!(n.exploration||n.expiredRoute),requiresTrigger:!!(n.step.trigger||n.requiresTrigger),
    ...(n.requiresIdentity||bindingFields(n.step).length?{requiresIdentity:n.requiresIdentity??bindingFields(n.step)}:{}),
    ...(n.amendment?.op==="compensate"?{compensation:true}:{}),hoverStop:n.hoverStop??hoverPolicy(n.step),inputShape:n.inputShape??inputShape(n.step),drive:n.driveShape??drivePolicy(n.step),
    ...(signalIssue(n.signal?.issue)?{issue:n.signal.issue}:{}),
    requiresVeto:!!(n.step.trigger?.vetoColor||n.step.trigger?.zones?.some(z=>z.vetoColor)||n.requiresVeto),
    state:held.has(n.status)?"reserved":states.includes(n.status)?n.status:"waiting"}))
  return {format:1,...(board.program?{program:board.program}:{}),reads:board.reads,offers:board.offers,steps,retired:[...board.retired],
    ...(board.pairedAudit?.review&&board.pairedAudit.version===board.version?{pairedReview:true}:{}),
    ...(board.restorations.size?{restorations:[...board.restorations]}:{}),
    ...(board.scoutUsed?{scoutUsed:board.scoutUsed}:{}),...(board.bridgeUses?{bridgeUses:board.bridgeUses}:{}),
    ...(board.archive.length?{archive:board.archive}:{}),...(board.spent.length?{spent:board.spent.map(rule)}:{}),
    ...(o?.links?{coverage:{seen:[...o.seen],repaired:[...o.repaired],anchor:o.anchor,manual:[...o.manual],assignments:[...o.assignments]},
      objective:{outcomes:o.goals.map((g,i)=>({...rule(g),needs:o.links[i],...(o.search?.[i]?.length?{searchWindows:o.search[i]}:{})})),reject:o.reject.map(rule)}}:
      {objective:o?{goals:o.goals.map(rule),reject:o.reject.map(rule),goalSource:o.source}:undefined}),
    history:board.history.slice(-48).map(({id,status,read})=>({id,status,read}))}
}
function encodeDraft(draft){
  const text=JSON.stringify(draft),size=Buffer.byteLength(text)
  if(size<=42000)return text
  if(size>taskCap.serialized)throw Error("本段断点过大。请减少当前批次或先推进一段。")
  return "pz1:"+deflateRawSync(text).toString("base64")
}
function decodeDraft(payload){
  if(!payload.startsWith("pz1:"))return JSON.parse(payload)
  const raw=inflateRawSync(Buffer.from(payload.slice(4),"base64"),{maxOutputLength:taskCap.serialized})
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw))
}
export function taskRecord(board,slot=board.queueSlot??1){
  if([...board.objective?.goals??[],...board.objective?.reject??[]].some(g=>g.target.ref))
    throw Error("最终条件含临时引用，无法跨共享恢复。请先用稳定的名称、角色和窗口重订目标。")
  const data=taskDraft(board),payload=encodeDraft(data),reserved=board.waiting()
  if(Buffer.byteLength(payload)>42000||data.retired.length>128||reserved&&!reserved.attempt)throw Error("断点过大或操作号未就绪，未保存或派发。")
  const scope=taskScope(board.workspace,slot)
  const digest=createHash("sha256").update(board.version).update(scope).update(payload).digest("hex")
  const captions={waiting:"待重读",withdrawn:"已撤回",reserved:"可能已发，须核对",retired:"已结束未确认",
    same:"先前已符合",matched:"先前已读回",observed:"先前已观察",postcondition:"先前条件已满足","user-confirmed":"先前人工确认"}
  const label=data.coverage?"最终条件 "+data.objective.outcomes.length+" 项 · 归档 "+(data.archive?.length??0)+" 项。恢复后须重新观察。\r\n":""
  const part=data.program?"长任务第 "+((data.program.earlier??0)+data.program.history.length+1)+" 段，之后还有 "+data.program.remaining.length+" 段。各段独立核对，先前结果仅为历史。\r\n":""
  const count=states=>data.steps.filter(e=>states.includes(e.state)).length
  const totals="历史符合 "+count(states.slice(0,5))+" · 待重读或撤回 "+count(["waiting","withdrawn"])+
    " · 待核对 "+count(["reserved"])+" · 停用 "+count(["retired"])+"。\r\n"
  const later=data.program?.remaining.map((next,i)=>"第 "+((data.program.earlier??0)+data.program.history.length+i+2)+" 段："+
    next.outcomes.length+" 项条件，"+next.reject.length+" 项否决；首项 "+next.outcomes[0].target.slot+" / "+
    next.outcomes[0].target.label+" → "+next.outcomes[0].state+"。\r\n").join("")??""
  const overview=(data.pairedReview?"联合核验未完成，恢复后需重新核对两个来源。\r\n":"")+totals+part+later+label+data.steps.map(({step:s,state,skippedAsMet,reissued,navigation,compensation,requiresIdentity,hoverStop,requiresTrigger,requiresVeto,inputShape:shape,drive})=>{
    const missing=[]
    if(state==="waiting"||state==="withdrawn"){
      if(requiresIdentity)missing.push("原有临时绑定，恢复后须重新指认")
      if(compensation)missing.push("旧补偿只限原共享，接续时将停用这个编号")
      if(navigation)missing.push("移除失效导航后重新找路")
      if(s.do==="tap")missing.push(s.destination?"重新标记起点和终点":["follow","followTap"].includes(s.gesture)?"重选图案和跟随范围":"重新标记目标")
      if(s.do==="fill"||s.do==="set")missing.push("补回输入值")
      if(drive?.mode==="sequence")missing.push("按原顺序补各项反馈（总计 ≤ "+drive.maxMs+" 毫秒）："+
        drive.actions.map((a,i)=>(i+1)+". "+a.gesture+(a.anchor?" @"+a.anchor:"")+" → "+a.event+(a.veto?"＋禁止色":"")+" ≤ "+a.waitMs+" 毫秒").join("；"))
      else if(s.do==="tap"&&drive)missing.push((drive.mode==="hold"?"按住":"最多 "+drive.steps+" 步")+"，上限 "+drive.maxMs+" 毫秒；补停止条件"+(drive.veto?"与禁止色":""))
      if(shape?.branches)missing.push("按原编号重标分支（只选一项）："+shape.branches.map((v,i)=>(i+1)+". "+v.gesture+(v.gesture==="pause"?"":" → "+v.label+(v.primary?"（主）":""))).join("；"))
      if(hoverStop)missing.push("跟随须保留 "+hoverStop.event+(hoverStop.veto?" 和禁止色":"")+"，上限 "+hoverStop.durationMs+" 毫秒")
      if(shape?.sound)missing.push("重新指定应用声音条件")
      if(shape?.events.length){
        const labels={appear:"出现",disappear:"消失",change:"画面改变"}
        missing.push(shape.events.length+" 区"+(shape.mode==="any"?"任一满足":shape.mode==="sequence"?"按序，间隔不超过 "+shape.gapMs+" 毫秒":"全部满足")+"："+
          shape.events.map((event,i)=>(i+1)+". "+labels[event]+(shape.veto[i]?"（补禁止色）":"")).join("、"))
        if(shape.holdMs)missing.push("末信号至少保持 "+shape.holdMs+" 毫秒")
      }else if(!shape&&requiresTrigger)missing.push("重新指定触发条件"+(requiresVeto?"和禁止色":""))
    }
    if(reissued&&["waiting","withdrawn"].includes(state))missing.push("未发项重编只限原共享，需新编号重新规划")
    if(data.restorations?.some(([,id])=>id===s.id)&&state==="waiting")missing.push("旧恢复项仅限原共享，需重新规划")
    if(s.fileEvidence)missing.push("核对文件需重新选择；不恢复旧文件或摘要")
    if(s.receipt)missing.push("业务流水与界面条件分别核对")
    if(s.settle)missing.push("结果须连续核对 "+s.settle+" 轮")
    if(s.guardCount)missing.push("需保持 "+s.guardCount+" 项选段条件")
    const note=missing.length?" · "+missing.join("；"):""
    return (s.stage?"阶段 "+s.stage+(s.stage===s.id?" 核对":"")+" · ":"")+s.id+" · "+(skippedAsMet?"条件已满足，未执行":captions[state])+" · "+[s.target.slot,s.target.label,s.gesture??s.do,s.destination?.label].filter(Boolean).join(" / ")+note
  }).join("\r\n")
  const summary=overview.length<=10000?overview:overview.slice(0,overview.lastIndexOf("\n",9850)+1)+
    "部分明细已收起。请展开任务原始详情检查全部条件。"
  return {scope,generation:board.generation??"",serial:++board.serial,digest,payload,summary,
    reserved:reserved?.attempt??"",reservedStep:reserved?.step.id??"",settled:board.lastSettled??""}
}

// Recompile the graph with inert placeholders. Redacted operations are never
// eligible until replaced through an explicit revision with a fresh binding.
export function restoreTask(board,args,parse){
  const data=saved.parse(decodeDraft(args.payload))
  for(const list of [data.retired,data.archive?.map(n=>n.id),data.coverage?.manual,data.coverage?.seen,
    data.coverage?.repaired,data.coverage?.assignments?.map(([id])=>id)]){
    if(list&&new Set(list).size!==list.length)throw Error("断点含重复编号或重复目标，未恢复。")
  }
  if(data.program){
    if(!data.coverage)throw Error("长任务缺失本段目标。")
    for(const c of data.program.remaining)outcomeObjective(c.outcomes,c.reject)
    board.program=data.program
  }
  const blocked=data.steps.filter(x=>x.state==="reserved")
  if(blocked.length>1||(blocked[0]?.step.id??"")!==args.reservedStep||!blocked.length&&args.confirmed)throw Error("断点未决状态不一致。")
  const steps=data.steps.map(({step:s})=>{
    if(s.do==="fill"||s.do==="set")return {...s,value:s.do==="fill"?"[需重新提供]":"0"}
    if(s.do==="tap")return {...s,target:{...s.target,ref:"0".repeat(32)},
      ...(["follow","followTap"].includes(s.gesture)?{pursuit:{area:[0,0,1,1],durationMs:400}}:{}),
      ...(s.destination?{destination:{...s.destination,ref:"1".repeat(32)}}:{})}
    return s
  })
  const request=parse({...data.objective,action:"plan",steps})
  if(!!request.outcomes!==!!data.coverage)throw Error("分段目标与断点摘要不符。")
  if(data.coverage){
    const {seen,repaired,anchor}=data.coverage,o=outcomeObjective(request.outcomes,request.reject)
    if(request.goals||request.goalSource||request.steps.some(s=>!s.stage)||seen.some(n=>n>o.goals.length)||
       repaired.some(n=>!seen.includes(n))||request.outcomes.some(r=>r.use)||anchor&&!/^await_(outcome|[1-9][0-9]*)$/.test(anchor))throw Error("动态目标断点异常。")
    o.manual=new Set(data.coverage.manual??[]);o.assignments=new Map(data.coverage.assignments??[])
    if([...o.manual].some(n=>n>o.goals.length)||[...o.assignments].some(([id,n])=>!o.manual.has(n)||
      !request.steps.some(s=>s.id===id&&s.stage===id&&s.state===o.goals[n-1].state&&JSON.stringify(s.target)===JSON.stringify(o.goals[n-1].target))))
      throw Error("混合动作与原目标不符。")
    board.plan(request.steps,false)
    o.seen=new Set(seen);o.repaired=new Set(repaired);o.anchor=anchor;board.objective=o
  }else board.plan(request.steps,false,request)
  board.generation=args.generation;board.restored=true;board.offers=data.offers;board.reads=data.reads
  // Persist only a need to recheck, never a grant, pin or successful audit.
  if(data.pairedReview){
    if(board.objective?.source!=="desktop")throw Error("联合核验断点缺少原桌面目标。")
    board.pairedAudit={version:board.version,read:board.reads,verdict:"interrupted",stable:false,review:true}
  }
  board.readLimit=Math.max(board.readLimit,board.reads);board.offerLimit=Math.max(board.offerLimit,board.offers)
  board.retired=new Set(data.retired);board.history=data.history
  board.scoutUsed=data.scoutUsed??0;board.bridgeUses=data.bridgeUses??0;board.archive=data.archive??[]
  if(board.archive.length+board.nodes.size>taskCap.nodes||board.archive.some(n=>!board.retired.has(n.id)||board.nodes.has(n.id)))
    throw Error("断点中的已完成历史不完整。")
  board.spent=data.spent??(data.coverage?.repaired??[]).map(n=>board.objective.goals[n-1])
  board.restorations=new Map(data.restorations??[])
  if(board.restorations.size!==(data.restorations?.length??0))throw Error("断点恢复编号重复。")
  for(const id of board.restorations.values()){
    const node=board.nodes.get(id)
    if(node){node.correction=true;node.restoreLease=null}
  }
  for(const {step,state,attempts,reissued,skippedAsMet,navigation,compensation,requiresIdentity,hoverStop,requiresTrigger,requiresVeto,inputShape:shape,routes,drive,issue} of data.steps){
    const node=board.nodes.get(step.id)
    if(reissued){if(!board.retired.has(reissued))throw Error("原步骤编号未停用。")
      node.reissued=reissued;node.restoreLease=null
    }
    node.omitted=!!skippedAsMet;node.attempts=attempts;node.requiresTrigger=requiresTrigger;node.requiresVeto=requiresVeto
    node.hoverStop=hoverStop;node.driveShape=drive;if(issue)node.signal={issue,historical:true}
    node.inputShape=shape;if(routes)board.routeCounts.set(step.id,routes)
    node.status=state==="reserved"?(args.confirmed&&!step.receipt?"user-confirmed":"retired"):state
    if(!node.omitted&&attempts>0&&["postcondition","matched","user-confirmed"].includes(node.status))node.restoredEffect=true
    if(compensation&&["waiting","withdrawn"].includes(state))board.update(node,"retired")
    if(navigation&&state==="retired")node.expiredRoute=true
    if(navigation&&["waiting","withdrawn"].includes(state)){
      node.expiredRoute=true;board.update(node,"retired")
    }
    if(node.status==="retired")board.retired.add(step.id)
    else if(board.retired.has(step.id))throw Error("断点中存在已弃用的步骤号。")
    if(state==="reserved")board.update(node,node.status)
    if(node.status==="retired")continue
    if(["waiting","withdrawn"].includes(state)&&requiresIdentity)node.requiresIdentity=requiresIdentity
    if(["waiting","withdrawn"].includes(state)&&(requiresIdentity||["tap","fill","set"].includes(step.do))){
      node.redacted=true;node.block={reason:"restore-input",next:"revise"}
    }
  }
}
