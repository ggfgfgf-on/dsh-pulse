// Canonical comparison is deliberately stricter than comparing JSON field order.
export function stableProgram(value){
  return JSON.stringify(value,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
}

export function explainEffects(program,detail=false){
  const rows=[]
  function walk(block){
    for(const [index,cmd] of block.entries()){
      const [op,gesture,zone,arg]=cmd
      if(op==="send")rows.push({gesture,zone,hold:cmd.length===4&&Array.isArray(arg)&&arg[0]==="pulse"?arg[3]:cmd.length===4&&Number.isInteger(arg)?arg:0,
        ...(cmd.length===4&&Array.isArray(arg)?{control:arg}:{}),
        ...(detail?{
          ...(gesture==="move"&&cmd.length===4&&typeof arg==="string"?{track:arg}:{}),
          ...(cmd.length===5?{coordinates:cmd.slice(3)}:{}),
          receipt:[...block[index+1].slice(1,3),block[index+1][4]??0]
        }:{}),
        destination:gesture==="drag"?arg:null,dynamic:cmd.length===5||gesture==="move"&&cmd.length===4||gesture==="tap"&&Array.isArray(arg)&&arg[0]==="focus"})
      if(op==="if"||op==="while"){walk(cmd[2]);if(cmd[3])walk(cmd[3])}
    }
  }
  walk(program.code);for(const body of Object.values(program.fn??{}))walk(body)
  return rows
}

// An action going quiet is often just the interval between two prompts.
// Compare signal definitions as well as names so aliases cannot strengthen proof.
export function resultContract(program){
  const goals=[program.finish,...(program.also??[])].filter(Boolean)
  const probes=program.watch??{},actions=Array.isArray(program.code)?explainEffects(program,true):[]
  const signal=name=>{
    const probe=probes[name]
    if(!Array.isArray(probe))return String(name)
    const [kind,zone,...rest]=probe
    // A stricter threshold or different spelling of the same colour is
    // still the same observed event, not an independent result.
    if(kind==="color")return stableProgram([kind,program.zones?.[zone]??zone,String(rest[0]).toLowerCase()])
    return stableProgram([kind,program.zones?.[zone]??zone,...rest])
  }
  const feedback=new Set(actions.map(e=>signal(e.receipt[0])))
  const separate=goals.filter(([name,value])=>value===1&&!feedback.has(signal(name))&&probes[name]&&!["diff","change","motion"].includes(probes[name][0]))
  const level=!actions.length?"observe":!program.finish?"no-end-test":!separate.length?"transition-only":"distinct-signal"
  const entry=program.entry
  const distinctPositive=separate.filter(([name,value])=>!entry||value!==entry[1]||signal(name)!==signal(entry[0])).map(([name])=>name)
  const resets=!!actions.length&&separate.length>0&&!distinctPositive.length
  return {level,requiresResultCheck:actions.length>0,distinctPositive,
    entryOnly:resets,needsResultSignal:resets||level==="no-end-test"||level==="transition-only",
    businessConfirmed:false}
}

// A final observation is separate from the receipt that lets the next step run.
export function resultEvidence(contract,outcome){
  if(contract.needsResultSignal)return contract.entryOnly?"entry-only":contract.level
  if(outcome?.visual!==true||!Array.isArray(outcome.claims))return "unverified"
  let earlier=false
  for(const c of outcome.claims){
    if(!c?.observed||c.expected!==1||c.actual!==1||!contract.distinctPositive.includes(c.signal))continue
    if(c.appearedAfterLastInput===true)return "new-result"
    if(c.appearedDuringRun===true)earlier=true
  }
  return earlier?"earlier-input":"no-new-result"
}

// Native totals span the whole run; checkpoint and budget counters do not.
// Refuse to infer the remaining allowance from an incomplete stage history.
export function stageLedger(parts,f,previous){
  const stage=f?.stage,history=f?.history
  if(!Array.isArray(parts)||!Number.isSafeInteger(stage)||stage<1||stage>parts.length||
      f.stages!==parts.length||!Array.isArray(history)||history.length!==stage-1||
      ![f.sent,f.seen,f.frames].every(n=>Number.isSafeInteger(n)&&n>=0)||f.sent<f.seen||
      f.pending!==(f.sent!==f.seen)||typeof f.reason!=="string"||
      previous&&(stage<previous.stage||f.sent<previous.sent||f.seen<previous.seen||f.frames<previous.frames))return null
  let prior=0,frames=0
  for(const [i,h] of history.entries()){
    if(!h||h.stage!==i+1||h.reason!=="complete"||!Number.isSafeInteger(h.sent)||h.sent<0||
       h.sent!==h.seen||h.sent>(parts[i].program.limit??0)||!Number.isSafeInteger(h.frames)||h.frames<0)return null
    const old=previous?.history?.[i]
    if(old&&(old.sent!==h.sent||old.frames!==h.frames))return null
    prior+=h.sent;frames+=h.frames
    if(previous?.stage===i+1&&(prior<previous.sent||frames<previous.frames))return null
  }
  const used=f.sent-prior,seen=f.seen-prior,limit=parts[stage-1].program.limit??0
  if(used>limit||seen<0||f.frames<frames||used-seen>1||f.reason==="complete"&&(f.pending||stage!==parts.length)||
     f.point&&(f.pending||f.point.seen!==seen||!f.point.memory)||
     f.stageBudget&&(f.stageBudget.limit!==limit||f.stageBudget.remainingInputs!==limit-used))return null
  return {stage,used,seen,available:limit-used,prior,frames:f.frames-frames}
}

function recoveryHint(f,rows,lastInputStage,firstUnverified){
  const last=rows[f.stage-1],conflict=rows.find(s=>s.audit?.conflict)
  const previous=rows[f.stage-2],link=f.metrics?.link,failed=f.failure?.signal
  const action=f.pending?"check-original":conflict?"resolve-conflict":
    f.reason==="handoff-expired"?"refresh-pair":f.reason==="handoff-mismatch"?"compare-pair":
    f.reason==="handoff-changed"?"check-source":f.reason.startsWith("reader-")?"inspect-capture":
    f.reason.startsWith("landmark-")?"inspect-neighbors":f.reason==="complete"?
      (firstUnverified?"inspect-unverified":"inspect-result"):last.sent?"review-attempts":"inspect-stage"
  const pair=action==="refresh-pair"||action==="compare-pair"||action==="check-source"
  const target=f.pending?lastInputStage:conflict?.stage??(f.reason==="complete"?firstUnverified:f.stage)
  const inspectStages=pair&&previous?[previous.stage,last.stage]:target?[target]:[]
  const signals=pair?(link?.pairs??[]).filter(p=>!failed||p.here===failed||p.largestDelta>p.tolerance)
    .map(p=>({from:p.from,here:p.here,tolerance:p.tolerance,largestDelta:action==="refresh-pair"?null:p.largestDelta})):[]
  return {action,inspectStages,signals,
    reads:link?{observed:link.reads??null,required:link.requiredReads??2}:null,
    capture:action==="inspect-capture"?f.metrics?.source?.capture?.isolated??null:null,
    expiredByMs:action==="refresh-pair"&&link?.maxAgeMs?Math.max(0,link.ageMs-link.maxAgeMs):null,
    laterUnstarted:rows.length-f.stage,hasPriorInput:f.sent>0,
    mayReplay:false,authorized:false,dispatched:false}
}

export function stageEvidence(parts,f,audits){
  const ledger=stageLedger(parts,f)
  if(!ledger)return null
  let visualStages=0,checkedLinks=0,firstUnverified=null,lastInputStage=null
  const stages=parts.map((part,i)=>{
    const stage=i+1,arrived=stage<=ledger.stage,now=stage===ledger.stage
    const row=now?f:f.history[i],goal=!!part.program.finish,compare=!!part.program.compare
    const sent=now?ledger.used:row?.sent??0,seen=now?ledger.seen:row?.seen??0
    if(sent)lastInputStage=stage
    const audit=audits?.get(stage),link=compare?row?.metrics?.link?.verified===true:null
    const completed=arrived&&row.reason==="complete"&&sent===seen
    const resultCheck=resultContract(part.program)
    const conditionObserved=completed&&goal&&row.outcome?.visual===true&&link!==false&&!audit?.conflict
    const evidence=sent?resultEvidence(resultCheck,row.outcome):"observation"
    const visual=conditionObserved&&(!sent||evidence==="new-result")
    if(visual)visualStages++
    else if(firstUnverified===null)firstUnverified=stage
    if(link)checkedLinks++
    return {stage,view:part.view??null,sourceIndex:part.slot??null,sent,seen,goal,link,visual,conditionObserved,resultCheck,evidence,
      resultSignalObserved:visual&&resultCheck.level==="distinct-signal"&&!resultCheck.entryOnly,
      phase:!arrived?"not-started":completed?"complete":sent!==seen?"pending":row.reason,
      ...(audit?{audit}:{})}
  })
  // Follow only actual value transfers and cross-checks. A conflict in
  // an unrelated segment does not invalidate a separately observed stage.
  for(const row of stages){
    const part=parts[row.stage-1],prior=stages[row.stage-2]
    if(row.stage>ledger.stage||!prior||(!part.carry?.length&&!part.program.compare))continue
    const root=prior.reviewFrom??(prior.audit?.conflict||prior.link===false||prior.sent!==prior.seen||
      prior.sent&&!prior.resultSignalObserved?prior.stage:null)
    if(root){
      if(row.visual)visualStages--
      firstUnverified=Math.min(firstUnverified??row.stage,row.stage)
      row.reviewFrom=root;row.resultSignalObserved=row.visual=false
    }
  }
  // Group unresolved facts by stage, never by window label alone: two visits
  // to one application may refer to different records. This is not a replay list.
  const review=[]
  for(const row of stages){
    if(row.stage>ledger.stage)break
    const issues=[]
    if(row.sent!==row.seen)issues.push("check-original")
    if(row.audit?.conflict)issues.push("audit-conflict")
    if(row.link===false)issues.push("refresh-both")
    if(row.reviewFrom)issues.push("recheck-upstream")
    if(row.sent&&(!row.goal||!row.visual))issues.push("no-visual-proof")
    if(row.sent&&(row.resultCheck.needsResultSignal||row.conditionObserved&&!row.visual))issues.push("inspect-result-signal")
    if(row.sent&&row.resultCheck.entryOnly)issues.push("back-at-entry")
    if(row.sent)issues.push("check-business-receipt")
    if(issues.length)review.push({stage:row.stage,view:row.view,sourceIndex:row.sourceIndex,issues,
      previousStage:row.link===false&&row.stage>1?row.stage-1:null,reviewFrom:row.reviewFrom??null,
      requiresIndependentReceipt:row.sent>0,mayReplay:false})
  }
  review.sort((a,b)=>Number(b.issues.includes("check-original"))-Number(a.issues.includes("check-original"))||
    Number(b.issues.includes("audit-conflict"))-Number(a.issues.includes("audit-conflict"))||a.stage-b.stage)
  const resultReview=stages.filter(r=>r.reviewFrom||r.sent&&!r.resultSignalObserved).map(r=>r.stage)
  const recheck=recoveryHint(f,stages,lastInputStage,firstUnverified)
  if(f.reason==="complete"&&!f.pending&&resultReview.length&&!stages.some(s=>s.audit?.conflict)){
    recheck.action="inspect-result-signal";recheck.inspectStages=resultReview
  }
  return {stages,visualStages,checkedLinks,firstUnverified,lastInputStage,review,
    firstReview:review[0]??null,reviewCount:review.length,
    recheck,resultReview,
    allVisual:visualStages===parts.length&&!stages.some(r=>r.reviewFrom),businessConfirmed:false}
}

export function recoveryState(run){
  const f=run.report,ledger=stageLedger(run.parts,f),program=run.parts?.[ledger?.stage-1]?.program
  const pending=run.phase==="unknown"||!!f?.pending||!!f&&(!ledger||f.sent!==f.seen)
  const blocked=pending?"uncertain-input":run.auditConflict?"audit-conflict":run.auditing?"audit-in-progress":run.discard?"discarded":
    run.review==="retired"?"retired":!ledger||run.phase!=="finished"?"not-final":
    f.sent&&run.review!=="confirmed"?"review-original":f.reason==="complete"?"complete":
    program.compare?"refresh-both":program.code[0][0]==="pursue"?"review-branches":
    ledger.used&&!f.point?"missing-checkpoint":null
  return {ledger,pending,blocked,canRevise:!blocked}
}

export function planRepair(run,program,protectNext=false){
  const f=run.report,stage=f?.stage??1,current=run.parts?.[stage-1]
  const state=recoveryState(run)
  if(!current||!state.canRevise)throw Error("没有可修订的已核对余项。请按原号核对反馈和检查点。")
  if(current.program.code?.[0]?.[0]==="pursue"||program.code?.[0]?.[0]==="pursue")throw Error("请按原号核对各分支的已发记录，另提仅含余项的新计划。")
  if(current.program.compare||program.compare)throw Error("含跨段对照时，需以新画面重新建立交接证据；不能从中间重放。")
  const prior=current.program,{used,available:capacity}=state.ledger
  if((program.limit??0)>capacity||(program.ms??10000)>(prior.ms??10000))throw Error("修订超出本段剩余输入额度或原时限，请缩小范围。")
  if(used&&stableProgram(prior.code)===stableProgram(program.code))throw Error("本段已经执行过输入。请只写剩余指令。")
  const protect=protectNext||(program.limit??0)>0
  if(protect&&(program.gap??450)>(prior.gap??450))throw Error("修订不可放宽允许的画面间隔。")
  const before=explainEffects(prior,true).map(stableProgram),after=explainEffects(program,true)
  if(after.some(e=>!before.includes(stableProgram(e))))throw Error("修订不能新增动作、输入区名称、按住时间或动态目标。")
  if(used&&after.length){
    // A counter alone cannot identify the executed arm of a loop or callback.
    // Only a straight-line suffix can prove which sends remain available.
    const linear=p=>!Object.keys(p.fn??{}).length&&!Object.keys(p.on??{}).length&&
      p.code.every(row=>!["call","while","if","pursue"].includes(row[0]))
    if(!linear(prior)||!linear(program)||used>before.length)
      throw Error("原程序已经派发且含分支或循环，无法只按计数推断剩余动作。先核对原号，另提新计划。")
    let cursor=used
    for(const effect of after){
      const index=before.indexOf(stableProgram(effect),cursor)
      if(index<0)throw Error("余项不得重放已派发动作、改变原动作顺序或重复使用同一额度。")
      cursor=index+1
    }
  }
  const sameGoal=(a,b)=>!a||b&&a[0]===b[0]&&a[1]===b[1]&&b[3]>=a[3]
  if(protect&&(prior.strategy??"auto")!==(program.strategy??"auto"))throw Error("修订不能切换执行策略。")
  if(protect&&stableProgram(prior.sync)!==stableProgram(program.sync))throw Error("修订不能改变原时序信号组合。")
  const source=p=>p.capture??(["fast","auto"].includes(p.profile)||!p.profile&&["react","track","monitor"].includes(p.strategy)?"auto":"print")
  if((protect||prior.capture==="isolated")&&(prior.capture!==program.capture||source(prior)!==source(program)))throw Error("修订须保留采集方式。")
  if(protect){
    const same=(a,b)=>stableProgram(a)===stableProgram(b)
    if(prior.anchor!==program.anchor||!same(prior.zones[prior.anchor],program.zones[program.anchor]))
      throw Error("修订须保留原参照和标定位置。")
    const keys=new Set([prior.guard,prior.entry?.[0],prior.finish?.[0],...(prior.also??[]).map(x=>x[0]),...(prior.veto??[]),...(prior.sync?.slice(0,2)??[])])
    for(const [k,spec] of Object.entries(prior.watch)){
      if(spec[0]!=="find"||spec.length!==3)continue
      keys.add(k)
      if(!same(prior.zones[spec[2]],program.zones[spec[2]]))throw Error("修订不能移动或删去原目标的相邻标识。")
    }
    // A computed destination or pulse may depend indirectly on memory or
    // on an event handler, not just on the name in the send instruction.
    if(after.some(e=>e.coordinates||e.control?.[0]==="pulse"||e.control?.[0]==="follow"&&e.control.length===6)){
      if(!same(prior.init,program.init)||!same(prior.on,program.on))throw Error("动态输入的初始值和事件规则需保留，变更请另行核对。")
      for(const k of Object.keys(prior.watch))keys.add(k)
    }
    for(const {control,track,receipt} of after){
      keys.add(receipt?.[0]);keys.add(track)
      if(["focus","follow"].includes(control?.[0]))keys.add(control[1])
    }
    for(const k of keys){
      if(!k)continue
      const spec=prior.watch[k],zone=spec?.[1]
      if(!spec||!same(spec,program.watch[k])||spec[0]!=="sound"&&!same(prior.zones[zone],program.zones[zone]))
        throw Error("修订不可改变守卫、目标、时序与回执信号的判定或取景范围。请重新发起并核对。")
    }
    for(const effect of after)for(const k of [effect.zone,effect.destination].filter(Boolean)){
      const previous=prior.zones[k],box=program.zones[k]
      if(!previous||!box||box[0]<previous[0]||box[1]<previous[1]||box[2]>previous[2]||box[3]>previous[3])throw Error("修订不可扩大已核对的输入范围。")
    }
  }
  if(protect&&prior.proof&&(!program.proof||program.proof[0]<prior.proof[0]||program.proof[1]<prior.proof[1]))throw Error("修订不可减少结果复读次数或间隔。")
  if(protect&&((prior.veto??[]).some(k=>!program.veto?.includes(k))||prior.guard&&program.guard!==prior.guard||
    !sameGoal(prior.entry,program.entry)||!sameGoal(prior.finish,program.finish)||
    (prior.also??[]).some(([k,v])=>!program.also?.some(([name,state])=>name===k&&state===v))))throw Error("修订须保留原守卫、否决和交接条件。")
  const fields=["zones","watch","init","code","fn","on","tick","gap","profile","strategy","capture","proof","sync","guard","veto","entry","finish","also","anchor","limit","ms"]
  return {stage,used,remainingLimit:capacity,protectsFollowingInputs:protectNext,changed:fields.filter(k=>stableProgram(prior[k])!==stableProgram(program[k])),
    laterStages:run.parts.slice(stage).map((s,i)=>({stage:stage+i+1,view:s.view,requiresNewFrame:true})),
    effects:after,authorized:false,dispatched:false}
}
