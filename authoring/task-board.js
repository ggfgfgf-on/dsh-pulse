import {flowSlots,taskCap,reserveCapacity} from "./task-capacity.js"
import {z} from "zod"
import {randomUUID} from "node:crypto"
import {setTimeout as sleep} from "node:timers/promises"
import {target,check,locate,compare,structuredScene,visualScene} from "./task-world.js"
import {box,canvasObservation,lookCandidates} from "./task-canvas.js"
import {fits,feedbackFor,verifyGoals,evaluateEffect,evaluateObjective,issueFor,diagnosis} from "./task-outcome.js"
import {routesFor,adoptRoute,rememberRevealed,trackRoute,routeNeed,routeBudget} from "./task-recovery.js"
import {routeBaseline,forgetPath} from "./task-strategy.js"
import {inspectChanges,interruptedRead} from "./task-changes.js"
import {taskDraft,taskRecord,taskScope,restoreTask,bindingFields} from "./task-checkpoint.js"
import {deriveGoals,goalChanges,goalConflict,repairGoal} from "./task-goals.js"
import {edits,retarget} from "./task-retarget.js"
import {amendment,amend,affectedSteps,findPrerequisites} from "./task-amend.js"
import {batchHint,batchStatus,claimPart,offerBatch,resumable} from "./task-batch.js"
import {gestures,systemGestures,traceSignals,trigger,pursuit,drive,checkDrive,describeDrive,choices,checkChoices,chosenTarget,retainInput,inputParameters,waitingForSignal} from "./task-input.js"
import {stagesFor,buildStages,gate,readStage,validateStages,stageStatus,stageConflict} from "./task-stages.js"
import {evolve,stageFeedback} from "./task-evolve.js"
import {outcomes,startOutcomes,requirementBlock,rememberOutcomes,outcomeStatus} from "./task-frontier.js"
import {crosscheck,checkHint,swatch} from "./task-crosscheck.js"
import {watch,beginWatch,sampleWatch,watchFeedback} from "./task-watch.js"
import {reshape} from "./task-reshape.js"
import {scoutBlock,recordScout,scoutFeedback} from "./task-scout.js"
import {followEffect,streakStatus,trackObstacles,explainObstacles} from "./task-evidence.js"
import {exportLessons,importLessons,lessonSummary,patternAdvice,filterLessons} from "./task-learning.js"
import {measure,delay,allocation,waitSpan,planNext,readCost} from "./task-pilot.js"
import {captureInverse,compensation,corroborate} from "./task-corroborate.js"
import {beforeAction,beginEffect,closeEffect,methodCheck} from "./task-dynamics.js"
import {evidenceTime,newMetrics,transition,metricsReport} from "./task-metrics.js"
import {cycle} from "./task-cycle.js"
import {pursue} from "./task-conductor.js"
import {audit,evidenceSummary} from "./task-assurance.js"
import {survey,webDirectory} from "./task-survey.js"
import {adapt,mapping,transfers} from "./task-transfer.js"
import {environmentReport} from "./task-map.js"
import {relate} from "./sense/episode.js"
import {program,progressOf,advance,extendQueue} from "./task-program.js"
import {reason,acceptDraft} from "./task-advisor.js"
import {assignedNumber} from "./task-mixed.js"
import {handoffChoices,bridgeStatus,pauseForCanvas,finishHandoff,discardHandoff,useHandoff} from "./task-handoff.js"

const name=z.string().regex(/^[A-Za-z][a-zA-Z0-9_-]{0,31}$/)
const operations=["tap","observe","fill","copy","press","on","off","set","select","up","down","expand","collapse"]

const stepSchema=z.strictObject({fileEvidence:z.literal(true).optional(),receipt:z.literal(true).optional(),id:name,stage:name.optional(),guardCount:z.number().int().min(1).max(3).optional(),do:z.enum(operations),target,after:z.array(name).max(16).optional(),
  gesture:z.enum(gestures).optional(),choices:choices.optional(),drive:drive.optional(),trigger:trigger.optional(),destination:target.optional(),pursuit:pursuit.optional(),
  when:z.array(check).max(6).optional(),expect:check.optional(),from:target.optional(),settle:z.union([z.literal(2),z.literal(3)]).optional(),
  also:z.array(check).max(5).optional(),reject:z.array(check).max(6).optional(),
  via:z.array(target).max(3).optional(),alternatives:z.array(target).max(3).optional(),
  searchWindows:z.array(z.enum(flowSlots)).min(1).max(flowSlots.length-1).refine(a=>new Set(a).size===a.length).optional(),
  source:z.enum(["desktop","dom","api"]).optional(),state:check.shape.state.optional(),
  value:z.string().min(1).max(160).refine(s=>s.trim()===s&&!/[\p{Cc}\p{Zl}\p{Zp}]/u.test(s)).optional()})
const actions=["trace","survey","metrics","relate","adapt","pursue","audit","cycle","program","extend","proceed","reason","accept","windows","corroborate","status","draft","retarget","amend","evolve","reshape","handoff","steer","rebind","diagnose","comparison","look","crosscheck","frame","mark","recheck","observe","wait","verify","locate","plan","revise","propose","withdraw","cancel"]
const request=z.strictObject({action:z.enum(actions),standalone:z.boolean().optional(),version:z.string().uuid().optional(),goals:z.array(check).min(1).max(taskCap.goals).optional(),keepCompleted:z.boolean().optional(),steps:z.array(stepSchema).min(1).max(taskCap.nodes).optional(),
  signals:traceSignals.optional(),priorFrame:z.string().regex(/^[a-f0-9]{32}$/).optional(),outlines:z.literal(true).optional(),query:z.string().trim().min(1).max(320).optional(),cursor:z.string().uuid().optional(),explore:z.literal(true).optional(),
  adopt:z.literal(true).optional(),followThrough:z.literal(true).optional(),rounds:z.number().int().min(2).max(5).optional(),
  recipe:z.string().uuid().optional(),bindings:mapping.optional(),episodeId:z.string().uuid().optional(),durationMs:z.number().int().min(300).max(3000).optional(),
  focusSlots:z.array(z.enum(flowSlots)).min(1).max(flowSlots.length).refine(list=>new Set(list).size===list.length).optional(),
  offer:z.literal(true).optional(),continueStages:z.literal(true).optional(),program:program.optional(),intent:z.string().trim().min(1).max(2400).optional(),picture:z.literal(true).optional(),decisionId:z.string().uuid().optional(),
  outcomes:outcomes.optional(),auto:z.literal(true).optional(),watch:watch.optional(),wheel:z.enum(["wheelUp","wheelDown"]).optional(),
  stages:stagesFor(name).optional(),read:z.number().int().min(1).max(taskCap.counter).optional(),
  insertBefore:name.optional(),replaceFrom:name.optional(),scout:z.string().uuid().optional(),
  ids:z.array(name).min(2).max(taskCap.batch).refine(a=>new Set(a).size===a.length).optional(),
  repairGoal:z.number().int().min(1).max(taskCap.goals).optional(),
  edits:edits.optional(),patch:amendment(stepSchema,name).optional(),changeId:z.string().uuid().optional(),
  reject:z.array(check).max(6).optional(),goalSource:z.enum(["desktop","dom","api"]).optional(),route:z.string().uuid().optional(),preferred:z.literal(true).optional(),
  attest:z.literal(true).optional(),view:z.enum(flowSlots).optional(),secondView:z.enum(flowSlots).optional(),swatch:swatch.optional(),frame:z.string().regex(/^[a-f0-9]{32}$/).optional(),region:box.optional(),feedback:box.optional(),
  id:name.optional(),waitMs:z.number().int().min(250).max(taskCap.waitMs).optional(),windowPage:z.number().int().min(1).max(10000).optional(),target:target.optional(),source:z.union([z.literal("desktop"),z.literal("vision"),z.string().uuid()]).optional()})
export function parseTaskParameters(raw){
  const parsed=request.safeParse(raw)
  if(parsed.success)return parsed.data
  const problem=parsed.error.issues[0],path=problem.path.join(".")
  const duplicate=problem.code==="custom"&&["focusSlots","ids","searchWindows","needs","use"].includes(problem.path.at(-1))
  throw Error((duplicate?"数组中有重复项：":"任务参数无效：")+path)
}
const finish=new Set(["observed","matched","same","postcondition","user-confirmed"])
const pending=new Set(["proposing","preview","waiting-signal","started","unknown","check-result","visual-change"])
const now=()=>performance.now()
const actor={tap:"canvas",on:"toggle",off:"toggle",up:"scroll",down:"scroll",set:"range",copy:"fill",fill:"fill",press:"press",expand:"branch",collapse:"branch"}

function describe(rule){
  const {slot,group,label}=rule.target
  const translated=new Map([["on","已勾选"],["off","未勾选"],["expand","已展开"],["collapse","已收起"],["select","已选中"],
    ["enabled","可用"],["disabled","禁用"],["visible","可见"],["unselected","未选中"]])
  return [slot,group,label].filter(Boolean).join(" / ")+" → "+(translated.get(rule.state)??rule.state)
}

function compile(steps){
  const index=new Map(steps.map(s=>[s.id,s]))
  if(index.size!==steps.length)throw Error("步骤 id 重复。")
  const ordered=[],stack=new Set(),seen=new Set()
  function visit(s){
    if(seen.has(s.id))return
    if(stack.has(s.id))throw Error("步骤依赖有环。")
    stack.add(s.id)
    for(const key of s.after??[]){
      if(!index.has(key))throw Error("缺少前置步骤："+key)
      visit(index.get(key))
    }
    if(s.also?.length&&!s.expect||s.reject?.length&&!s.expect&&s.do!=="observe")throw Error("动作的 also/reject 要和 expect 一起提供。")
    if(s.settle&&(!s.expect||s.do==="tap"||s.do==="observe"))throw Error("settle 只用于有 expect 的控件动作。")
    if(s.fileEvidence&&(s.receipt||s.stage||s.via?.length||s.searchWindows||s.alternatives?.length||
       !(s.do==="press"||s.do==="tap"&&s.gesture==="key:Ctrl+S")))throw Error("fileEvidence 仅用于独立的普通 press 或系统 key:Ctrl+S，须在本机选择原文件。")
    if(s.receipt&&(s.do!=="press"||!s.expect||s.stage||s.via?.length||s.alternatives?.length||s.searchWindows))
      throw Error("独立业务回执只用于未分段的单步 press 和明确结果，不与导航或替换按钮混用。")
    checkDrive(s)
    if(s.gesture?.startsWith("Ctrl+")&&(s.trigger||s.drive||s.choices))throw Error("选区和光标操作须单独确认，不和信号或序列混用。")
    checkChoices(s)
    if(s.alternatives?.length&&(s.do!=="press"||!s.target.slot||s.alternatives.some(t=>t.slot!==s.target.slot)))
      throw Error("等效按钮需指定同一窗口和不变的 expect。")
    if(s.searchWindows&&(!s.target.slot||["tap","observe"].includes(s.do)||s.searchWindows.includes(s.target.slot)||
       new Set(s.searchWindows).size!==s.searchWindows.length))throw Error("searchWindows 需单独列出目标以外的已共享窗口。")
    if(s.via?.length&&(!s.target.slot||["tap","observe"].includes(s.do)||s.via.some(t=>t.slot!==s.target.slot&&
       (!s.searchWindows?.includes(t.slot)||!["tab","branch"].includes(t.role)))))
      throw Error("跨窗入口需明确 searchWindows 以及 via 中的窗口和 tab 或 branch 类型。")
    if(systemGestures.includes(s.gesture)&&(s.drive||s.trigger||s.pursuit||s.when?.length||s.choices))throw Error("系统输入只能单独核对一次。")
    if((["follow","followTap"].includes(s.gesture))!==!!s.pursuit||s.pursuit&&(s.trigger||s.when?.length||s.destination))
      throw Error("跟随只使用窗口 A 的完整目标和 pursuit 范围，不能同时指定其他触发条件、终点或按键。")
    if(["drag","dropToB"].includes(s.gesture)!==!!s.destination||s.destination&&(!s.destination.ref||s.destination.slot!==(s.gesture==="dropToB"?"B":"A")||
       s.destination.role!=="canvas"||s.destination.ref===s.target.ref||s.destination.group||s.destination.aliases))
      throw Error("drag 需要 A 的另一完整标记，dropToB 需要 B 的完整标记 destination。")
    if((s.trigger||s.gesture)&&s.do!=="tap")throw Error("区域信号和画面手势只适用于带有本机标记的 tap。")
    if(s.do==="tap"&&(!s.target.ref||s.target.role!=="canvas"||s.target.slot!=="A"||s.expect||s.target.aliases||s.target.group))
      throw Error("tap 只能使用 mark 返回的完整 target，结果区域已由该标记确定。")
    if((s.do==="copy")!==!!s.from||["set","fill"].includes(s.do)!==!!s.value||
      s.do==="set"&&!/^-?[0-9]{1,9}(?:[.][0-9]{1,6})?$/.test(s.value)||
      s.do==="observe"&&s.expect||s.do!=="observe"&&(s.state||s.source&&s.source!=="desktop")||
      s.do==="press"&&!s.expect)throw Error("无效步骤 "+s.id+"：copy 需 from，fill/set 需 value，press 必须有 expect，非桌面仅 observe。")
    ordered.push(s);seen.add(s.id);stack.delete(s.id)
  }
  steps.forEach(visit);validateStages(ordered);return ordered
}

function resolve(node,scene,which,spec){
  const result=locate(scene,spec,node.pins.get(which))
  if(result.status!=="found")return {reason:result.status,field:which,candidates:result.candidates.slice(0,3).map(x=>x.ref)}
  node.pins.set(which,result.item.ref)
  return {item:result.item}
}
function checkState(node,scene,which,condition){
  const found=resolve(node,scene,which,condition.target)
  if(!found.item)return found
  if(!fits(found.item,condition.state))return {reason:"state",field:which,actual:found.item.state}
  return null
}

function decide(node,scene,read){
  const s=node.step
  if((s.source??"desktop")!==scene.kind)return {reason:"source",need:s.source??"desktop"}
  if(node.status==="check-result"&&node.proposedScope!==scene.binding)return {reason:"different-scene",field:"expect"}
  // Read positive and negative conditions from the same observation. Failed
  // postconditions stay latched even if a transient error vanishes later.
  if(s.receipt&&node.status==="check-result"&&node.receipt!=="applied")return {reason:"business-pending",next:"查业务回执"}
  if(node.rejected)return {reason:"result-rejected",read:node.rejected.read}
  if(node.status==="check-result"&&node.awaitReadback&&!s.expect){
    if(scene.hold==="review")return {reason:"native-review"}
    return {done:"matched"}
  }
  if(gate(s)){
    if(scene.canvas)return {reason:"different-scene",field:"stage"}
    const proof=readStage(node,scene,read,true)
    return proof.verdict==="met"?{done:"observed"}:proof.problem??{reason:"state",field:"stage"}
  }
  if(s.expect||s.reject?.length){
    const proof=evaluateEffect(node,scene,read)
    if(proof.verdict==="rejected"){
      if(node.status==="check-result"){node.rejected=proof;return {reason:"result-rejected",field:proof.problem.field}}
      return proof.problem
    }
    if(proof.verdict==="uncertain")return proof.problem
    if(node.status==="check-result"){
      if(proof.verdict!=="met")return proof.problem??{reason:"unverified-result"}
      if(scene.hold==="review")return {reason:"native-review"}
      return {done:"postcondition"}
    }
    if(s.do==="press"&&proof.verdict==="met")return s.receipt||s.fileEvidence?{reason:"preexisting-state",next:"核对原业务记录"}:{done:"observed"}
    if(node.amendment?.op==="satisfy"&&proof.verdict==="met"&&proof.results[0]?.ref===node.pins.get("target"))
      return {done:"same"}
  }
  if(s.stage&&["on","off","expand","collapse","select"].includes(s.do)&&s.expect?.state===s.do&&
     node.evidence?.read===read&&node.evidence.verdict==="met"&&node.evidence.results[0]?.ref===locate(scene,s.target,node.pins.get("target")).item?.ref)
    return {done:"same"}
  for(const [i,rule] of (s.when??[]).entries()){
    const problem=checkState(node,scene,"when:"+i,rule);if(problem)return problem
  }
  const result=resolve(node,scene,"target",s.target)
  const x=result.item;if(!x)return result
  if(s.do==="tap"){
    if(scene.kind!=="desktop"||x.op!=="canvas"||x.ref!==s.target.ref)return {reason:"wrong-role"}
    if(!!scene.system!==systemGestures.includes(s.gesture)||scene.system&&!!scene.transfer!==(s.gesture==="dropToB"))return {reason:"input-scope",next:"review-grant"}
    if(s.drive){
      const anchors=new Set([x.ref])
      for(const [i,a] of (s.drive.actions??[]).entries()){
        if(!a.anchor)continue
        const extra=resolve(node,scene,"anchor:"+i,a.anchor).item
        if(!extra?.enabled||extra.op!=="canvas"||extra.state!=="candidate"||extra.ref!==a.anchor.ref)
          return {reason:"drive-anchor",field:"anchor:"+i,next:"frame"}
        anchors.add(extra.ref)
      }
      if(anchors.size!==scene.items.length)return {reason:"drive-scope",field:"target",next:"renew-canvas"}
    }
    if(s.pursuit&&scene.items.length!==1)return {reason:"follow-scope",field:"target",next:"renew-canvas"}
    if(s.pursuit&&x.state==="moving")return {line:"tap:"+x.ref,ref:x.ref}
    if(s.pursuit&&x.state!=="candidate")return {reason:"follow-scope",field:"target",next:"renew-canvas"}
    if(x.state!=="candidate"||!x.enabled)return {reason:x.state,field:"target",next:x.state==="moving"?"wait":"frame"}
    if(s.choices)for(const [i,branch] of s.choices.entries()){
      if(!branch.target)continue
      const mark={field:"branch:"+(i+1),branchNumber:i+1,ref:branch.target.ref}
      const result=resolve(node,scene,mark.field,branch.target)
      if(!result.item)return {...result,...mark}
      if(result.item.op!=="canvas"||result.item.ref!==branch.target.ref||result.item.state!=="candidate"||!result.item.enabled)
        return {reason:"branch-target",...mark,next:"frame"}
    }
    if(s.destination){
      const dest=resolve(node,scene,"destination",s.destination);if(!dest.item)return dest
      if(dest.item.op!=="canvas"||dest.item.ref!==s.destination.ref||dest.item.state!=="candidate"||!dest.item.enabled)
        return {reason:dest.item.state==="moving"?"moving":"unavailable",field:"destination",next:"frame"}
    }
    return {line:"tap:"+x.ref,ref:x.ref}
  }
  if(s.do==="observe")return fits(x,s.state??"visible")?{done:"observed"}:{reason:"state",actual:x.state}
  if(node.goalNumber&&node.evidence?.read===read&&node.evidence.verdict==="met"&&node.evidence.results?.[0]?.ref===x.ref)return {done:"same"}
  if(scene.kind!=="desktop"||!x.enabled||x.state==="unavailable")return {reason:"unavailable",field:"target",actual:x.state}
  if(s.do==="select"?!["tab","radio","item"].includes(x.op):actor[s.do]!==x.op)return {reason:"wrong-role"}
  if(!s.expect&&["select","on","off","expand","collapse"].includes(s.do)&&x.state===s.do)return {done:"same"}
  if(!s.expect&&s.do==="set"&&x.state.startsWith("set ")&&Number(x.state.slice(4))===Number(s.value))return {done:"same"}
  let suffix
  if(s.do==="copy"){
    const from=resolve(node,scene,"from",s.from);if(!from.item)return from
    if(!from.item.enabled||from.item.op!=="fill"||from.item.ref===x.ref)return {reason:"invalid-source"}
    suffix="<-"+from.item.key
  }else if(s.do==="fill")suffix="="+s.value
  else if(s.do==="set")suffix=" set "+s.value
  else suffix=s.do==="press"?(s.receipt?"!receipt":"!"):" "+s.do
  return {line:x.key+suffix,ref:x.ref}
}

// This ledger records observations separately from execution. A completed node
// is historical. Conditions that must still hold belong in `when` and are read anew.
class Board {
  // Event handlers clear the channel on feedback, withdrawal and failure.
  #channel=null;#closed=null
  get channel(){return this.#channel}
  set channel(value){
    if(value===this.#channel)return
    const previous=this.#closed
    this.#channel=value;this.#closed=value?new AbortController():null
    previous?.abort()
  }
  async waitForChannel(deadline,signal){
    while(this.#channel){
      signal.throwIfAborted()
      const left=deadline-now()
      if(left<=0)return
      const closed=this.#closed.signal
      await new Promise(resolve=>{
        const done=()=>{
          clearTimeout(timer);signal.removeEventListener("abort",done);closed.removeEventListener("abort",done);resolve()
        }
        const timer=setTimeout(done,Math.ceil(left))
        closed.addEventListener("abort",done,{once:true});signal.addEventListener("abort",done,{once:true})
      })
    }
  }
  constructor(workspace){
    this.metrics=newMetrics()
    this.workspace=workspace;this.nodes=new Map();this.previous=new Map();this.until=now()+taskCap.idleMs;this.readLimit=96;this.offerLimit=32
    this.serial=0;this.generation=null;this.restored=false
    this.epoch=0;this.reads=0;this.offers=0;this.history=[]
    this.retired=new Set();this.restorations=new Map();this.archive=[];this.spent=[]
    this.incidents=[];this.changes=null;this.submission=null;this.explored=new Set();this.trails=new Map();this.routeNotes=new Map();this.routeCounts=new Map()
    this.routes=[];this.repairs=new Map();this.fresh=null;this.lastObjective=null;this.lastHold=null;this.stopReason=null
  }
  saveProgress(){
    if(!this.version||!this.generation||this.bridge||this.changePaused||this.waiting()||!this.storage)return
    try{
      const state=taskRecord(this);this.awaitStore=state.serial;this.storage.record(state)
    }catch{this.awaitStore=null;this.savedFailed=true}
  }
  update(node,status){
    if(node.status!==status)this.until=now()+taskCap.idleMs
    transition(this.metrics,node,status)
    if(["unknown","retired","visual-change"].includes(status))closeEffect(this,node,"unknown")
    node.status=status;delete node.block
    if(node.attempt&&!pending.has(status))this.lastSettled=node.attempt
    this.history.push({id:node.step.id,status,read:this.reads});if(this.history.length>48)this.history.shift()
  }
  waiting(){
    const side=this.bridge?.node
    return side&&pending.has(side.status)?side:[...this.nodes.values()].find(n=>pending.has(n.status))
  }
  reviewId(){const node=this.waiting();return node?.rejected&&!node.step.receipt?node.attempt:null}
  receiptPhase(){
    const n=this.waiting()
    return n?.step.receipt&&["unknown","check-result"].includes(n.status)?n.receipt==="applied"?"business-check":"business-pending":null
  }
  hasRetired(){return [...this.nodes.values()].some(n=>n.status==="retired")}
  currentRead(channel){
    return !!this.fresh&&this.fresh.epoch===this.epoch&&this.fresh.version===this.version&&
      channel?.link===this.fresh.lease&&now()<this.fresh.until&&this.reads===this.fresh.read
  }
  plan(list,revise,options={}){
    if(this.objective?.links&&(options.goals||options.reject||list.some(s=>!s.stage)))
      throw Error("请保留原分段与最终条件。用 evolve 调整执行路径，reshape 修改最终目标。")
    if(options.goalSource&&!options.goals)throw Error("请为目标来源提供 goals。")
    if(options.reject!==undefined&&!options.goals)throw Error("修订整体失败条件时，请同时明确最终 goals。")
    if(options.keepCompleted){
      const supplied=new Set(list.map(s=>s.id))
      list=[...[...this.nodes.values()].filter(n=>finish.has(n.status)&&!supplied.has(n.step.id)).map(n=>n.step),...list]
    }
    if(list.length+this.archive.length+(options.archive?.size??0)>taskCap.nodes)throw Error("本段含归档最多 128 项。请用 program 按目标分段，后续段可用 extend 追加。")
    if(this.waiting())throw Error("先撤回未执行的预演或核对已发动作。未决动作不会重新派发。")
    if(!revise&&this.version)throw Error("已有任务，请用 revise 保留已核对步骤，或 cancel 明确结束。")
    const next=new Map()
    for(const step of compile(list.map(s=>stepSchema.parse(s)))){
      if(this.retired.has(step.id))throw Error("原步骤已停用，不能沿用旧 id："+step.id)
      const old=this.nodes.get(step.id),same=old&&!old.redacted&&JSON.stringify(old.step)===JSON.stringify(step)
      if(old?.redacted&&options.localRoute&&JSON.stringify(old.step)===JSON.stringify(step)){next.set(step.id,old);continue}
      if(old?.redacted&&!options.localRoute&&(step.value==="[需重新提供]"||step.target.ref==="0".repeat(32)||step.destination?.ref==="1".repeat(32)))throw Error("请为恢复项提供真实输入或新标记。")
      if(old&&!finish.has(old.status)){
        if((["follow","followTap"].includes(old.step.gesture)||["follow","followTap"].includes(step.gesture)||systemGestures.includes(step.gesture)||systemGestures.includes(old.step.gesture))&&old.step.gesture!==step.gesture)throw Error("不能在悬停和其他动作之间复用同一编号。")
        if(old.redacted&&step.pursuit?.area.join(",")==="0,0,1,1")throw Error("请重新指定悬停范围。")
        if((old.step.settle??1)>(step.settle??1))throw Error("同一编号不能缩短原结果的连续核对要求。")
        if(old.step.fileEvidence&&!step.fileEvidence)throw Error("同一编号不能移除文件核对要求。")
        if(old.step.receipt&&!step.receipt)throw Error("同一编号不能移除业务回执要求。")
        if(old.requiresIdentity?.some(field=>!bindingFields(step).includes(field)))
          throw Error(step.id+"：请重新指认 "+old.requiresIdentity.join("、")+" 的当前 ref，改变用途须使用新编号。")
        retainInput(old,step)
        if((old.requiresTrigger||old.step.trigger)&&!step.trigger)throw Error(step.id+" 原来需要等待信号，请重新指定 trigger。改为立即执行请另用新步骤号。")
        if(old.requiresVeto&&!old.inputShape&&!step.trigger?.vetoColor)throw Error(step.id+" 原有禁止色，请补回 vetoColor。")
        if(old.redacted&&old.step.do==="tap"&&(step.gesture??"tap")!==(old.step.gesture??"tap"))throw Error("请明确保留恢复前的手势，改变动作请另用新步骤号。")
      }
      if(old&&finish.has(old.status)&&!same)throw Error("已完成的 "+step.id+" 不能改写。后续更正请用新 id。")
      if(!same&&(old?.amendment?.op==="compensate"||old?.reissued||[...this.restorations.values()].includes(step.id)))throw Error("恢复步骤须保留原条件；要改路请另用新编号。")
      const node=same?old:{step,pins:new Map(),attempts:old?.attempts??0,status:"waiting"}
      if(old&&!same&&options.repairNode===step.id){
        // A navigation changes only the dependency; keep every previously pinned object.
        node.pins=new Map(old.pins);node.boundLease=old.boundLease;node.rebound=old.rebound
        node.goalNumber=old.goalNumber;node.correction=old.correction
        if(!options.navigation)node.pins.delete("target")
      }
      next.set(step.id,node)
    }
    for(const [id,node] of this.nodes)if(finish.has(node.status)&&!next.has(id)&&!options.archive?.has(id))throw Error("修订必须原样保留已核对的步骤："+id)
    const removed=[...this.nodes.values()].filter(n=>!next.has(n.step.id)&&(n.attempts||n.exploration||n.correction||n.reissued||n.redacted||n.step.trigger||n.step.drive||n.step.pursuit||n.step.destination||this.routeCounts.has(n.step.id)))
    const retired=new Set([...this.retired,...removed.map(n=>n.step.id)])
    if(retired.size+[...next.values()].filter(n=>n.exploration&&!finish.has(n.status)).length>128)throw Error("已停用的步骤号超过上限，请核对已有结果并结束此任务。")
    const intent=s=>JSON.stringify([s.do,s.target,s.searchWindows,s.via,s.alternatives])
    for(const [id,old] of this.nodes){
      const replacement=next.get(id)
      if(!replacement||intent(old.step)!==intent(replacement.step))forgetPath(this,id)
      else if(!options.localRoute&&old!==replacement)this.trails.delete(id)
    }
    if(this.objective?.assignments){
      for(const [id,number] of this.objective.assignments){
        const step=next.get(id)?.step,goal=this.objective.goals[number-1]
        if(!gate(step)||step.state!==goal.state||JSON.stringify(step.target)!==JSON.stringify(goal.target))
          this.objective.assignments.delete(id)
      }
    }
    if(!options.localRoute)this.generated=null
    this.changePaused=false;this.retargetPreview=null;this.drift=[];this.retired=retired;this.nodes=next
    this.renewBinding(!options.goals)
    reserveCapacity(this);this.until=now()+taskCap.idleMs
    this.submission=null;this.changes=null
    if(options.goals)this.objective={goals:options.goals,reject:options.reject??this.objective?.reject??[],source:options.goalSource??this.objective?.source??"desktop",pins:new Map()}
    this.routes=[];this.fresh=null;this.lastObjective=null;this.stopReason=null;this.lastHold=null
    for(const node of next.values()){
      if(finish.has(node.status)||options.localRoute&&node.status==="withdrawn")continue
      node.status="waiting";delete node.block;delete node.evidence
      if((node.step.choices||node.step.drive?.mode==="sequence")&&node.signal){
        node.previousSignal={...node.signal,historical:true}
        delete node.signal
      }
    }
  }
  pendingEdit(channel){
    const p=this.retargetPreview
    return p&&p.read===this.reads&&p.version===this.version&&p.epoch===this.epoch&&now()<p.until&&
      (channel===undefined||channel?.link===p.lease)?p:null
  }
  status(channel){
    const steps=[...this.nodes.values()].map(n=>({id:n.step.id,do:n.step.do,status:n.status,attempts:n.attempts,...(n.signal?{signal:n.signal}:{}),...(n.step.gesture?{gesture:n.step.gesture}:{}),...(n.exploration?{navigation:n.exploration}:{}),after:n.step.after??[],...(n.status==="unknown"||n.status==="visual-change"?{next:"核对上次"}:{}),...(n.block?{blocked:n.block}:{})}))
    for(const s of steps){
      const n=this.nodes.get(s.id)
      if(n.step.receipt){
        s.receipt=n.receipt??(n.attempt?"unresolved":"required")
        if(["check-result","unknown"].includes(n.status))s.next=n.receipt!=="applied"?"查业务回执":n.rejected?"核对上次 · 结束本步核验":
          channel&&channel.link!==n.proposedScope?"rebind":"observe"
      }
      if(n.step.fileEvidence)s.fileEvidence={observation:n.fileObservation??(n.attempt?"unknown":"required"),
        textCheck:n.fileText??"unknown",causal:false,contentVerified:false,localOnly:true}
      if(n.observedEffect)s.observedEffect=n.observedEffect
      if(n.step.stage)s.stage=n.step.stage
      if(n.omitted)s.skippedAsMet=true
      if(n.step.settle)s.readback=streakStatus(n,this.reads)
      if(n.reissued)s.reissuedFrom=n.reissued
      const outcome=assignedNumber(this.objective,n.step);if(outcome)s.outcome=outcome
      if(n.goalNumber)s.goal=n.goalNumber
      if(n.retargeted)s.goalEdit=n.retargeted
      if(n.amendment)s.amendment=n.amendment
      if(n.correction)s.correctsState=true
      if(n.restoreLease!==undefined&&!finish.has(n.status)&&(!n.restoreLease||channel&&channel.link!==n.restoreLease))s.needs="revise-recovery"
      if(this.routeCounts.has(s.id))s.routesLeft=Math.max(0,3-this.routeCounts.get(s.id))
      if(n.requiresIdentity)s.bindAgain=n.requiresIdentity
      if(n.redacted&&n.inputShape)s.requiredSignals=n.inputShape
      if(n.redacted&&n.step.destination)s.requiredMarks=2
      if(n.redacted)s.needs=n.requiresVeto?"mark-trigger-veto-and-revise":n.requiresTrigger?"mark-trigger-and-revise":
        s.do==="tap"?"mark-and-revise":"value-and-revise"
      if(n.requiresIdentity)s.needs="bind-again-and-revise"
      if(n.redacted&&["follow","followTap"].includes(n.step.gesture)){s.needs="mark-area-and-revise";if(n.hoverStop)s.requiredStop=n.hoverStop}
      if(n.redacted&&n.driveShape){s.requiredDrive=n.driveShape;s.needs="mark-drive-and-revise"}
      if(n.redacted&&n.inputShape?.branches){
        s.requiredMarks=new Set(n.inputShape.branches.map(v=>v.label).filter(Boolean)).size
        s.needs="mark-branches-and-revise"
      }
      if(n.step.choices){
        s.branches=n.step.choices.map((v,i)=>({number:i+1,gesture:v.gesture,...(v.gesture==="pause"?{}:{ref:(v.target??n.step.target).ref})}))
        if(n.signal?.branch)s.chosen=s.branches[n.signal.branch-1]
      }
      if(n.previousSignal)s.previousSignal=n.previousSignal
      if(n.step.drive)s.drive=describeDrive(n)
      if(n.expiredRoute)s.needs="remove-route-and-replan"
      if(s.status==="waiting-signal")s.next=waitingForSignal(n.step)
    }
    const satisfied=steps.filter(n=>finish.has(n.status)).length
    const feedbackPending=steps.filter(s=>s.status==="check-result"&&(this.nodes.get(s.id)?.rejected||this.lastHold==="review")).map(s=>s.id)
    const candidate=this.pendingEdit(channel)
    const editing=this.changePaused?{editing:true,editAction:this.changeAction,...(candidate?
      {changeId:candidate.id,changeExpiresMs:Math.floor(candidate.until-now())}:{next:this.changeAction==="evolve"||this.reissueEdit?"withdraw":this.changeAction??"retarget"})}:{}
    return {version:this.version??null,...lessonSummary(this),
      ...(this.version?{evidence:evidenceSummary(this,channel)}:{}),
      ...(this.pairedAudit?.version===this.version&&this.pairedAudit?{pairedAudit:{...this.pairedAudit,historical:true}}:{}),
      ...(this.lastAudit&&this.lastAudit.version===this.version?{audit:{...this.lastAudit,historical:true}}:{}),
      ...(this.conductor&&this.conductor.version===this.version?{progress:{...this.conductor,awaitingLocalReview:!!this.channel,canFollow:!!this.followRequest&&this.followRequest.lease===channel?.link&&this.followRequest.epoch===this.epoch&&!!this.channel,historical:true}}:{}),...(this.joint&&this.joint.version===this.version?{lastComparison:this.joint}:{}),...editing,...stageStatus(this,finish),...batchStatus(this),steps,satisfied,checkpoint:{linked:!!this.generation,slot:this.queueSlot??null,restored:this.restored,writePending:!!this.awaitStore,writeFailed:!!this.savedFailed},needsReview:feedbackPending.concat(steps.filter(s=>s.status==="unknown"||s.status==="visual-change").map(s=>s.id)),allObserved:steps.length>0&&satisfied===steps.length,
      ...(this.objective?{objectiveSource:this.objective.source,lastObjective:this.lastObjective}:{}),
      ...outcomeStatus(this,steps.length>0&&satisfied===steps.length),...progressOf(this,finish),
      ...(this.archive.length?{archived:this.archive}:{}),...(this.lastHandoff?{lastHandoff:this.lastHandoff}:{}),...bridgeStatus(this,channel),
      lastEvents:this.history.slice(-8),readsLeft:this.readLimit-this.reads,proposalsLeft:this.offerLimit-this.offers,
      expiresMs:Math.max(0,Math.floor(this.until-now())),authorized:false,businessConfirmed:false}
  }
  // A new grant has a different anonymous identity space. Drop the old pins
  // only on an explicit revision, never to cure a replacement in the same grant.
  rebindReceipt(scene,channel,n){
    if(n.status!=="check-result"||n.receipt!=="applied"||!n.attempt||this.channel||n.rejected||this.hasRetired()||
       scene.kind!=="desktop"||scene.canvas||scene.hold||scene.changes?.block||!n.receiptWindows||
       scene.binding===n.proposedScope||channel.windows!==n.receiptWindows||channel.link!==scene.binding)
      throw Error("仅可在原面板重新共享相同窗口和文字范围，复查已生效且未冲突的原号。未决请查业务回执；界面冲突请在「核对上次」结束本步核验。")
    const s=n.step,objective=this.objective?.source==="desktop"?this.objective:null
    const targets=[s.expect,...s.also??[],...s.reject??[],...objective?.goals??[],...objective?.reject??[]]
    for(const rule of targets){
      if(rule.target.ref||rule.target.aliases?.length||!rule.target.slot||!rule.target.role)
        throw Error("原结果条件有临时引用、别名或缺少窗口、类型，不能跨授权推断。请在「核对上次」结束本步核验。")
      const found=locate(scene,rule.target)
      if(found.status!=="found"&&!(found.status==="missing"&&(s.reject?.includes(rule)||objective?.reject?.includes(rule))))
        throw Error("结果对象已变或不唯一。请重新核对原窗口，不重发。")
    }
    // Only the pending proof moves. The original request and all other action bindings stay untouched.
    n.proposedScope=scene.binding;n.pins.clear();n.streak=null;delete n.evidence;delete n.block
    if(objective){objective.binding=scene.binding;objective.pins.clear();objective.witness?.clear();this.lastObjective=null}
    this.fresh=null;this.renewBinding();this.routes=[]
    return {...this.status(channel),receiptCheckOnly:n.step.id,next:"observe",dispatched:false,authorized:false}
  }
  renewBinding(keepReview=true){
    const review=keepReview&&this.pairedAudit?.review&&this.pairedAudit.version===this.version
    this.epoch++;this.version=randomUUID()
    this.joint=this.lastAudit=this.auditLease=null
    this.pairedAudit=review?{version:this.version,read:this.reads,verdict:"interrupted",stable:false,review:true}:null
  }
  rebind(scene){
    if(this.waiting()||this.hasRetired()||scene.kind!=="desktop"||scene.canvas||scene.hold||scene.changes?.block)
      throw Error("需无未决动作或异常的控件共享，请先核对原号或修订余项。")
    const o=this.objective?.source==="desktop"?this.objective:null
    const remaining=[...this.nodes.values()].filter(n=>!finish.has(n.status)&&(n.step.source??"desktop")==="desktop")
    const stale=remaining.filter(n=>n.boundLease&&n.boundLease!==scene.binding)
    if(stale.some(n=>n.restoreLease!==undefined))throw Error("恢复步骤限原共享。请先用 revise 移除未执行恢复项，重读后另行规划。")
    const goals=!!o?.binding&&o.binding!==scene.binding
    if(!goals&&!stale.length)throw Error("没有来自旧授权的绑定。同一现场换件请明确修订目标。")
    const checkRefs=items=>items.some(x=>x?.ref)
    if(goals&&checkRefs([...o.goals,...o.reject].map(c=>c.target)))throw Error("原目标带临时引用。请先 revise 重设 goals 和 reject。")
    for(const {step:s} of stale){
      const rules=[...s.when??[],s.expect,...s.also??[],...s.reject??[]]
      if(s.do==="tap"||checkRefs([s.target,s.from,...s.via??[],...s.alternatives??[],...rules.map(c=>c?.target)]))
        throw Error(s.id+" 含旧引用。请先重新标记或明确修订目标。")
    }
    if(goals){o.binding=scene.binding;o.pins.clear();o.witness?.clear();this.lastObjective=null}
    for(const n of stale){n.pins.clear();n.boundLease=scene.binding;n.rebound=true;delete n.evidence;delete n.block}
    for(const n of remaining)if(n.status==="ready")n.status="waiting"
    this.changePaused=false;this.retargetPreview=null;this.generated=null;this.drift=[]
    this.fresh=null;this.routes=[];this.links=null;this.scouting=null;this.trails.clear();this.routeNotes.clear()
    this.explored.clear();this.repairs.clear();this.renewBinding()
    return {...this.status(),resetTargets:stale.map(n=>n.step.id),resetGoals:goals,next:"observe",dispatched:false}
  }
  evaluate(scene,adopting=false,preflight=false){
    this.routes=[];this.prerequisites=[];this.fresh=null;this.lastHold=scene.hold??null
    const verdict=evaluateObjective(this,scene)
    rememberOutcomes(this.objective,scene,verdict)
    this.stopReason=issueFor(verdict??this.lastObjective)??scene.changes?.block?.reason??goalConflict(this,scene)??stageConflict(this,scene,finish)
    const choices=[]
    for(const node of this.nodes.values()){
      if(node.redacted){node.block={reason:node.requiresIdentity?"restore-identity":"restore-input",next:"revise"};continue}
      if(node.status==="retired"){node.block={reason:"user-unconfirmed",next:"revise"};continue}
      if(node.status==="visual-change"){node.block={reason:"effect-not-confirmed",next:"核对上次"};continue}
      if(node.status==="withdrawn"){node.block={reason:"cancelled",next:"revise"};continue}
      if(finish.has(node.status)||pending.has(node.status)&&node.status!=="check-result")continue
      if((node.step.source??"desktop")!==scene.kind){
        if(node.status!=="check-result"){node.status="waiting";node.block={reason:"source",need:node.step.source??"desktop"}}
        continue
      }
      if(node.status!=="check-result"&&node.restoreLease!==undefined&&node.restoreLease!==scene.binding){
        node.status="waiting";node.block={reason:"recovery-expired",next:"revise"};continue
      }
      const missing=(node.step.after??[]).filter(id=>!finish.has(this.nodes.get(id).status))
      if(node.status==="check-result"&&node.proposedScope===scene.binding&&node.rejected?.read===this.reads){
        const direct=node.step.expect?evaluateEffect(node,scene,this.reads):null
        const failed=verdict?.verdict==="rejected"?verdict:direct?.verdict==="rejected"?direct:null
        node.evidence=node.rejected=failed??node.rejected
      }
      if(node.status==="check-result"&&node.rejected){
        closeEffect(this,node,"failed",scene)
        node.block=node.rejected.problem?.field==="feedback"?node.rejected.problem:{reason:"result-rejected",read:node.rejected.read}
        continue
      }
      if(node.status==="check-result"&&scene.changes?.block&&verdict?.verdict!=="rejected"){
        node.block={...scene.changes.block,field:"feedback",read:this.reads};continue
      }
      const goal=assignedNumber(this.objective,node.step)
      if(goal&&!missing.length&&node.status!=="check-result"&&verdict?.results?.[goal-1]?.ok&&
        ["waiting","met"].includes(verdict.verdict)&&!scene.hold&&(!this.stopReason||this.stopReason==="already-at-goal")&&
        (!node.boundLease||node.boundLease===scene.binding)){
        const proof=node.step.reject?.length||node.step.also?.length?evaluateEffect(node,scene,this.reads):null
        if(proof&&(["uncertain","rejected"].includes(proof.verdict)||proof.results.slice(1).some(r=>!r.ok))){
          node.status="waiting";node.block=proof.problem??{reason:"unverified-result"};continue
        }
        node.boundLease=scene.binding;node.omitted=true;this.update(node,"observed");continue
      }
      if(this.stopReason&&node.status!=="check-result"){
        if(this.stopReason==="already-at-goal"&&this.objective?.links&&verdict?.verdict==="met"&&
           !scene.hold&&!missing.length&&(!node.boundLease||node.boundLease===scene.binding)&&
           ["observe","on","off","expand","collapse","select"].includes(node.step.do)){
          const match=decide(node,scene,this.reads)
          if(match.done){node.boundLease=scene.binding;this.update(node,match.done);continue}
        }
        if(this.stopReason==="already-at-goal"&&this.generated?.lease===scene.binding&&node.goalNumber&&!scene.hold&&!missing.length){
          const proof=verdict?.results?.[node.goalNumber-1]
          if(proof?.ok&&resolve(node,scene,"target",node.step.target).item?.ref===proof.ref){
            this.update(node,"observed");continue
          }
        }
        node.evidence=verdict??(scene.changes?.block?{read:this.reads,problem:scene.changes.block,verdict:"uncertain"}:this.lastObjective)
        node.status="waiting";node.block={reason:this.stopReason,field:"objective"};continue
      }
      if(node.status==="check-result"&&verdict?.verdict==="rejected"){
        closeEffect(this,node,"failed",scene)
        node.rejected=verdict;node.evidence=verdict;node.block={reason:"result-rejected",field:"objective",read:this.reads};continue
      }
      if(node.status==="check-result"&&verdict?.verdict==="uncertain"){node.block=verdict.problem;continue}
      if(scene.kind==="desktop"&&!scene.canvas&&!missing.length){
        if(node.boundLease&&node.boundLease!==scene.binding&&node.status!=="check-result"){
          node.status="waiting";node.block={reason:"different-scene",next:"rebind"};continue
        }
        node.boundLease??=scene.binding
      }
      const blocked=node.status==="check-result"?null:requirementBlock(this.objective,verdict,scene,node)
      const initial=missing.length?{reason:"dependency",missing}:blocked??scoutBlock(this,node,scene)??routeNeed(this,node,scene)??decide(node,scene,this.reads)
      const decision=followEffect(node,scene,initial,this.reads)
      if(node.rejected)closeEffect(this,node,"failed",scene)
      if(decision.done){
        if(decision.done==="postcondition"&&!scene.hold)closeEffect(this,node,"seen",scene)
        if(this.submission?.id===node.step.id){
          recordScout(this,node,scene);trackRoute(this,node,scene);rememberRevealed(this,scene,node);this.submission=null
        }
        this.update(node,decision.done)
        if(gate(node.step))this.stopReason??=stageConflict(this,scene,finish)
        continue
      }
      if(node.status==="check-result"){node.block=decision;continue}
      if(decision.reason){node.status="waiting";node.block=decision;continue}
      if(scene.kind==="desktop"&&scene.remainingReads===0){node.status="waiting";node.block={reason:"share-exhausted"};continue}
      if((node.restoreLease!==undefined||node.reissued)&&node.attempts){node.status="waiting";node.block={reason:"recovery-used",next:"revise"};continue}
      if(node.step.settle&&Math.min(scene.remainingReads,this.readLimit-this.reads)<node.step.settle+(preflight?0:1)){
        node.status="waiting";node.block={reason:"settle-budget",next:this.readLimit-this.reads<=node.step.settle?"stop":"share"};continue
      }
      if(node.attempts>=3||this.offers>=this.offerLimit){node.status="waiting";node.block={reason:"budget"};continue}
      const shortage=allocation(this,scene,node,preflight)
      if(shortage){node.status="waiting";node.block=shortage;continue}
      node.status="ready";delete node.block;choices.push({node,...decision})
    }
    if(scene.kind==="desktop"){
      this.drift=this.stopReason?[]:goalChanges(this,scene,verdict,adopting)
      this.fresh=scene.remainingReads===0?null:{lease:scene.binding,stamp:scene.stamp,until:now()+60000,version:this.version,epoch:this.epoch,read:this.reads}
      if(scene.remainingReads>0&&!this.hasRetired()&&!this.waiting()&&!this.stopReason&&!this.lastHold){
        this.routes=[...this.nodes.values()].flatMap(n=>routesFor(this,n,scene,adopting))
        this.prerequisites=findPrerequisites(this,scene)
      }
    }
    trackObstacles(this,scene)
    return this.stopReason?[]:choices
  }
  // Only a successful compiler/commit can reuse this very same double read.
  // Proposing still performs its own read and the native confirmation check.
  reportPlan(result,scene,channel,previous){
    if(!result.generated&&!result.changed||this.changePaused||this.waiting()||this.channel||scene.kind!=="desktop"||scene.canvas||
       scene.binding!==channel.link||scene.hold||scene.changes?.block||scene.remainingReads<1||this.reads>=this.readLimit)return result
    const choices=this.evaluate(scene)
    const ready=this.waiting()||this.stopReason?[]:choices.map(c=>({id:c.node.step.id,ref:c.ref}))
    const feedback=stageFeedback(this,scene,finish,previous)
    const handoffs=handoffChoices(this,channel,finish)
    const next=ready.length?"propose":feedback.evolve?.auto||feedback.scouting?.routes.length?"evolve":this.stopReason==="already-at-goal"?"verify":"observe"
    if(feedback.frontier&&result.frontier)feedback.frontier={...result.frontier,...feedback.frontier}
    return {...result,...this.status(channel),...feedback,...planNext(this,scene,ready,feedback),...methodCheck(this,scene,choices),ready,...(handoffs.length?{handoffs}:{}),...batchHint(this,scene,choices),next,
      stopReason:this.stopReason,remainingShareReads:scene.remainingReads,reusedRead:this.reads,dispatched:false}
  }
  async propose(choice,scene,channel,signal){
    if(!choice||choice.node.redacted||this.waiting())throw Error("没有可提议的步骤，或上一步仍待核对。请先 observe。")
    const {node,line}=choice
    if(node.status!=="ready"||node.attempts>=3||!channel.available||scene.binding!==channel.link)throw Error("提议已失效。")
    const epoch=++this.epoch
    captureInverse(this,node,scene,choice.ref);beforeAction(this,node,scene)
    node.proposedScope=scene.binding
    if(node.step.receipt)node.receiptWindows=channel.windows
    const baseline={binding:scene.binding,slot:line[0],snapshot:this.previous.get(scene.kind),id:node.step.id,read:this.reads}
    if(["expand","collapse"].includes(node.step.do)||node.step.do==="select"&&scene.items.some(x=>x.ref===choice.ref&&x.op==="tab"))baseline.navigation=choice.ref
    if(node.traversal)baseline.routeBefore=routeBaseline(this,node,scene)
    node.streak=null;this.offers++;node.attempts++;this.update(node,"proposing");this.channel=channel
    const notify=(event,request,signalStats)=>{
      if(this.epoch!==epoch||this.channel!==channel)return
      if(event==="bound"){
        if(node.status!=="proposing")return
        node.attempt=request;delete node.fileObservation;delete node.fileText;delete node.signal;delete node.restoredEffect;return
      }
      if(!pending.has(node.status)||node.status==="check-result")return
      if(signalStats&&(node.step.trigger||node.step.drive||node.step.destination||node.step.pursuit||signalStats.issue))node.signal=signalStats
      if(event==="waiting-signal"){this.update(node,"waiting-signal");return}
      if(event==="driving")return
      if(event==="started"){beginEffect(node);if(node.step.do==="tap")node.recheckUntil=now()+30000;this.update(node,"started");return}
      if(event==="visual-change"&&node.step.do==="tap")this.update(node,"visual-change")
      else if(["matched","same","sent"].includes(event)){
        node.awaitReadback=event==="matched"&&scene.textIncluded&&!node.step.expect
        if(event==="same")node.effect=null
        baseline.dispatched=event!=="same"
        if(event==="matched"&&this.inverse?.id===node.step.id)Object.assign(this.inverse,{request:node.attempt,offer:this.offers})
        if(baseline.dispatched||node.step.expect)this.submission=baseline
        this.update(node,node.step.expect||node.awaitReadback?"check-result":event==="sent"?"unknown":event)
        if(node.status==="matched")this.submission=null
      }else if(event==="unknown"||node.status==="started"&&event==="cancelled")this.update(node,"unknown")
      else this.update(node,event==="cancelled"||node.step.trigger||node.step.drive||node.step.destination||node.step.pursuit?"withdrawn":"withheld")
      if(!["matched","same"].includes(event)&&this.followRequest?.attempt===node.attempt)this.followRequest=null
      this.channel=null;this.saveProgress()
    }
    try{
      const s=node.step,expect=[s.expect,...s.also??[]].filter(Boolean).map(describe).join("；")
      const avoid=[...s.reject??[],...(this.objective?.source==="desktop"?this.objective.reject:[])].map(describe).join("；")
      const context={...(s.fileEvidence?{fileEvidence:true}:{}),...(s.do==="tap"?{gesture:s.choices?"choice":s.drive?.actions?.[0]?.gesture??s.gesture??"tap",...(s.choices?{choices:s.choices.map(v=>({gesture:v.gesture,...(v.target?{ref:v.target.ref}:{})}))}:{}),...(s.drive?{drive:s.drive}:{}),...(s.pursuit?{pursuit:s.pursuit}:{}),...(s.destination?{destination:s.destination.ref}:{}),...(s.trigger?{trigger:s.trigger}:{})}:{}),when:(s.when??[]).map(describe).join("；"),expect,avoid,goalEdit:node.retargeted?.kind,originalGoal:node.retargeted?.number,correction:!!node.correction,goalNumber:node.goalNumber,rebound:this.restored||!!node.rebound,goalSlot:node.exploration?.goalSlot,
        backtrack:node.exploration?.kind==="backtrack",exploring:node.exploration?.kind==="reveal",
        routeGoal:node.scout?.goal.target.label??this.nodes.get(node.exploration?.forStep)?.step.target.label,routeWhy:node.exploration?.why,
        ...(node.auxiliary?{handoff:this.bridge.a}:{}),settle:s.settle,stageId:s.stage,stepEdit:node.amendment?.op,editFor:node.amendment?.forStep}
      await channel.propose(scene,line,signal,notify,context)
      if(this.epoch===epoch&&node.status==="proposing")this.update(node,"preview")
    }catch(error){
      if(node.status==="proposing"){
        this.update(node,node.attempt?"unknown":"withheld")
        this.channel=null
      }
      throw error
    }
  }
  cancel(){
    this.thinking?.abort();this.accepting?.abort();this.episode=null;this.proposal=null;this.followRequest=null;this.mappingPreview=null;this.channel?.withdraw();this.channel=null;this.group=null;this.retargetPreview=null;this.epoch++;this.nodes.clear();this.previous.clear();this.history=[];this.version=null
  }
}

export class Tasks {
  #active=new Map()
  #busy=new Set()
  #cycles=new Map()
  canProgram(agent){
    const b=this.#active.get(agent)
    return !this.#busy.has(agent)&&!this.#cycles.has(agent)&&!b?.version&&!b?.generation&&!b?.waiting()&&!b?.channel&&!b?.thinking&&!b?.proposal
  }
  install(agent,board){
    this.#active.set(agent,board)
    const expire=()=>{
      if(this.#active.get(agent)!==board)return
      const remaining=board.until-now()
      if(remaining<=0){this.clear(agent);return}
      board.timer=setTimeout(expire,Math.ceil(remaining));board.timer.unref?.()
    }
    expire()
  }
  // Only the local data dialog can attach a checkpoint or import a saved graph.
  local(agent,workspace,channel,args){
    let board=this.#active.get(agent)
    if(board&&(board.workspace!==workspace||now()>=board.until)){this.clear(agent);board=null}
    if(args.action==="task-proof-status"){
      const n=board?.waiting()
      return {active:!!n?.step.receipt&&n.attempt===args.id&&n.status==="check-result"&&n.receipt==="applied"}
    }
    if(args.action==="scene-check"){
      if(channel.programActive)return {active:args.part===undefined&&this.canProgram(agent)&&channel.current(args.lease,args.id,args.preflight)}
      if(args.part!==undefined)return claimPart(board,channel,args)
      if(board?.group||args.previous!==undefined||args.same!==undefined)return {active:false}
      if(!board?.version||board.waiting()?.attempt!==args.id||!channel.current(args.lease,args.id,args.preflight))return {active:false}
      if(board.bridge&&(board.generation||board.bridge.node?.attempt!==args.id||board.bridge.lease!==args.lease||
        !channel.canvas||channel.windowA!==board.bridge.a||now()>=board.bridge.until))return {active:false}
      const journal=!args.preflight&&board.generation?JSON.stringify(taskRecord(board)):null
      return {active:true,journal}
    }
    const slot=args.slot??1,scope=taskScope(workspace,slot)
    if(args.action==="task-scope")return {scope,hasTask:!!board?.version,linked:!!board?.generation&&board.queueSlot===slot,
      activeSlot:board?.queueSlot??0,other:[2,3,4].map(i=>taskScope(workspace,i)).join(",")}
    if(this.#cycles.has(agent)||this.#busy.has(agent)||channel.available||board?.bridge||board?.waiting()||board?.changePaused)return {issue:"task-busy"}
    if(["task-memory-clear","task-memory-filter"].includes(args.action)&&args.scope===scope){
      if([...this.#active.entries()].some(([key,b])=>b.workspace===workspace&&(this.#busy.has(key)||b.waiting()||b.changePaused)))return {issue:"task-busy"}
      const section=args.section,result=section?filterLessons(args.payload,section):{}
      for(const b of this.#active.values())if(b.workspace===workspace){
        if(!section||section==="routes"){b.lessons?.clear();b.lastPrediction=null}
        if(!section||section==="effects"){b.outcomeMemory?.clear();b.environment=null;for(const n of b.nodes.values())delete n.lastTransition}
        if(!section||section==="drafts"){b.patterns=[];b.learnedAt=b.version}
        if(!section)b.recalled=false
        b.fresh=null;b.routes=[];b.proposal=null;b.mappingPreview=null
      }
      return {scope,cleared:true,...result}
    }
    if(args.action==="task-memory-preview"&&args.scope===scope)return {scope,...exportLessons(board??{})}
    if(args.action==="task-memory-load"&&args.scope===scope){
      if(board?.version||board?.lessons?.size||board?.patterns?.length||board?.outcomeMemory?.size)return {issue:"task-busy"}
      const next=board??new Board(workspace),result=importLessons(next,args.payload)
      if(!result.issue&&!board)this.install(agent,next)
      return {scope,...result}
    }
    if(args.action==="task-restore"||args.action==="task-preflight"){
      if(board?.version||args.scope!==scope)return {issue:"task-busy"}
      const next=new Board(workspace)
      restoreTask(next,args,data=>request.parse(data));next.storage=channel;next.queueSlot=slot
      if(args.action==="task-preflight"){taskRecord(next);return {scope,compatible:true}}
      if(board?.recalled){next.lessons=board.lessons;next.patterns=board.patterns;next.outcomeMemory=board.outcomeMemory;next.recalled=true}
      if(board)this.clear(agent)
      next.lastSettled=args.settled;this.install(agent,next);next.saveProgress()
      return {scope,count:next.nodes.size,needsRevision:next.hasRetired()||[...next.nodes.values()].some(n=>n.redacted)}
    }
    if(!board?.version)return {issue:"no-task"}
    if(board.generation&&board.queueSlot!==slot)return {issue:"queue-linked"}
    const record=taskRecord(board,slot)
    if(args.action==="task-preview")return {scope,journal:JSON.stringify(record)}
    if(args.action!=="task-arm"||args.digest!==record.digest||board.generation&&args.generation!==board.generation)return {issue:"task-busy"}
    board.queueSlot=slot;board.generation=record.generation=args.generation;board.storage=channel;board.awaitStore=record.serial;board.savedFailed=false
    return {scope,journal:JSON.stringify(record)}
  }
  reviewed(agent,msg){
    const board=this.#active.get(agent)
    if(!board||now()>=board.until||typeof msg.id!=="string")return
    if(msg.kind==="flow-scene-file"){
      const n=board.waiting()
      if(n?.step.fileEvidence&&n.status==="started"&&n.attempt===msg.id&&n.proposedScope===msg.lease&&
        !n.fileObservation&&["changed","replaced","unchanged","unknown"].includes(msg.verdict)){
        n.fileObservation=msg.verdict
        evidenceTime(board.metrics,n,"file")
        const ok=msg.textCheck==="not-requested"||["changed","unchanged"].includes(msg.verdict)&&
          (["already-present","missing"].includes(msg.textCheck)||msg.verdict==="changed"&&msg.textCheck==="appeared")
        n.fileText=ok?msg.textCheck:"unknown"
      }
      return
    }
    if(msg.kind==="flow-scene-business"){
      const n=[...board.nodes.values()].find(x=>x.attempt===msg.id&&x.step.receipt)
      if(!n||!["check-result","unknown"].includes(n.status)||!["applied","refused","pending","unknown"].includes(msg.verdict)||
        ["applied","refused"].includes(n.receipt))return
      if(["applied","refused"].includes(msg.verdict))evidenceTime(board.metrics,n,"receipt")
      if(msg.verdict==="applied")board.metrics.applied++
      n.receipt=msg.verdict;board.fresh=null;board.epoch++
      if(n.receipt==="refused"){board.retired.add(n.step.id);board.update(n,"retired");board.submission=null;board.saveProgress()}
      else if(n.receipt==="applied")board.update(n,"check-result")
      return
    }
    if(!["confirmed","retired"].includes(msg.outcome))return
    if(msg.kind==="flow-scene-stored"){
      if(msg.generation===board.generation&&msg.serial===board.awaitStore){board.savedFailed=msg.outcome!=="confirmed";board.awaitStore=null}
      return
    }
    const side=board.bridge?.node
    if(side?.attempt===msg.id&&["unknown","visual-change"].includes(side.status)){
      board.update(side,msg.outcome==="confirmed"?"user-confirmed":"retired");board.epoch++;return
    }
    const node=[...board.nodes.values()].find(n=>n.attempt===msg.id)
    if(!node||!["unknown","visual-change","check-result","postcondition"].includes(node.status))return
    if(node.step.receipt&&(node.receipt!=="applied"||node.status!=="check-result"||msg.outcome!=="retired"))return
    closeEffect(board,node,"unknown")
    if(msg.outcome==="retired")board.retired.add(node.step.id)
    if(board.submission?.id===node.step.id)board.submission=null
    board.update(node,msg.outcome==="confirmed"?"user-confirmed":"retired")
    board.epoch++;board.saveProgress()
  }
  clear(agent){const b=this.#active.get(agent);if(!b)return false;this.#active.delete(agent);clearTimeout(b.timer);b.cancel();return true}
  close(){for(const agent of this.#active.keys())this.clear(agent)}
  async invoke(raw,context,signal,owner=null){
    const args=parseTaskParameters(raw),{action}=args,{agent,workspace,feeds,session,verify}=context
    let board=this.#active.get(agent)
    if(board&&(board.workspace!==workspace||now()>=board.until)){this.clear(agent);board=null}
    if(session?.scene?.programActive&&action!=="status")throw Error("有本地程序正在核对或运行。请用 pulse_program status、pause 或 stop。")
    if(board)reserveCapacity(board,session?.scene)
    const running=this.#cycles.get(agent)
    if(running&&owner!==running){
      if(action==="cancel"||action==="withdraw"){
        if((action==="withdraw"||args.version!==undefined)&&board?.version!==args.version)throw Error("任务版本已变。")
        running.abort()
      }else if(!["status","metrics"].includes(action))throw Error("正在推进一轮，请查状态或停止。")
    }
    if(action==="frame"&&args.region&&!args.priorFrame)throw Error("frame 中的 region 需指定要比对的 priorFrame。")
    if((args.outlines||args.priorFrame)&&action!=="frame")throw Error("outlines 和 priorFrame 仅用于原画面共享下的 frame。")
    if(action==="survey"){
      if((args.version??null)!==(board?.version??null)||args.source&&(args.source==="vision"||args.focusSlots||args.cursor)||
        Object.keys(args).some(k=>!["action","version","query","focusSlots","cursor","source"].includes(k)))
        throw Error("survey 用当前版本、可选 query；用网站 source 时不带 focusSlots 或 cursor。")
    }else if(args.query||args.cursor)throw Error("query、cursor 仅供 survey 使用。")
    if(args.explore&&(!["reason","pursue"].includes(action)||args.id||args.episodeId||action==="reason"&&board?.version))
      throw Error("explore 仅供初次 reason 或按目标推进时使用。")
    if(action==="trace"){
      if(!args.frame||!args.signals||args.durationMs>2400||(args.version??null)!==(board?.version??null)||
         board?.waiting()||board?.proposal||board?.bridge||board?.changePaused||!session?.scene?.timeline||
         Object.keys(args).some(k=>!["action","version","signals","durationMs","frame"].includes(k)))
        throw Error("请先在 A 窗口单独开启区域时序。trace 使用最新 frame、signals、可选 durationMs；有任务时须带版本并先处理未决项。")
    }else if(args.signals)throw Error("signals 仅用于 trace。")
    if(action==="relate"){
      if(!args.source||["desktop","vision"].includes(args.source)||(args.version??null)!==(board?.version??null)||
        Object.keys(args).some(k=>!["action","source","version","durationMs","intent"].includes(k)))throw Error("relate 使用原共享、当前版本、另授声音＋画面来源及可选的解读问题。")
    }else if(args.durationMs!==undefined&&action!=="trace")throw Error("durationMs 仅用于 relate 或 trace。")
    if(args.episodeId&&action!=="reason")throw Error("episodeId 仅供 reason 一次只读分析。")
    if(["pursue","cycle"].includes(action)&&board?.pairedAudit?.review&&board.version===board.pairedAudit.version&&
       (args.version===board.version||context.resume))
      return {...board.status(session?.scene),reason:"check-paired-evidence",next:"observe",authorized:false,dispatched:false,
        hint:"联合核验中断、冲突或未能对齐。请先检查原结果，再用新来源与当前任务重新核验。"}
    if(action==="pursue"){
      if(running||this.#busy.has(agent)||Object.keys(args).some(k=>!["action","intent","decisionId","version","offer","adopt","continueStages","followThrough","picture","focusSlots","explore","changeId"].includes(k))||
        (args.picture||args.focusSlots)&&!args.intent||args.adopt&&(!args.intent||board?.version))throw Error("pursue 需要当前 version 或用户原话。adopt 只用于从原话建新草稿。")
      if(args.changeId&&(!args.explore||!args.version||args.intent||args.decisionId||context.resume||!board?.changePaused||
         board.changeAction!=="evolve"||board.retargetPreview?.id!==args.changeId||!board.retargetPreview.scout))
        throw Error("pursue 只可用原版本、explore 和已预览的导航 changeId 接续。")
      if(context.resume){
        const msg=context.resume,request=board?.followRequest,route=agent.model?.current()
        if(!request||request.lease!==session.scene.link||request.lease!==msg.lease||request.attempt!==msg.id||
            request.version!==board.version||request.epoch!==board.epoch||request.model!==route?.model||request.provider!==route?.provider||
            !["matched","same"].includes(msg.status)||!session.scene.advisor?.followThrough||board.channel||board.group||
            ![...board.nodes.values()].some(n=>n.attempt===msg.id&&n.proposedScope===msg.lease&&["check-result","same","matched"].includes(n.status)))
          return {ignored:true}
        args.version=request.version;args.offer=true;args.followThrough=true;args.continueStages=request.continueStages
      }
      if((args.version??null)!==(board?.version??null))throw Error("请核对当前任务版本。")
      if(board)board.followRequest=null
      const ctl=new AbortController(),bounded=AbortSignal.any([ctl.signal,signal,AbortSignal.timeout(26500)])
      this.#cycles.set(agent,ctl)
      try{
        await verify();bounded.throwIfAborted()
        if(this.#active.get(agent)!==(board??undefined)&&board)throw Error("当前任务已更换。")
        return await pursue(args,context,bounded,request=>this.invoke(request,{...context,resume:undefined},bounded,ctl),()=>this.#active.get(agent))
      }finally{this.#cycles.delete(agent)}
    }
    if(board&&!owner&&board.followRequest&&!["status","metrics","draft","diagnose"].includes(action)){
      if((args.version??null)!==(board.version??null)&&action!=="cancel")throw Error("请核对连续送审中的任务版本。")
      if(action!=="cancel")board.followRequest=null
    }
    if((args.adopt||args.followThrough)||args.focusSlots&&!["reason","survey"].includes(action)||args.rounds&&action!=="audit")throw Error("请核对自主推进、核验轮数和推理窗口的适用动作。")
    const invalidMapping=args.changeId?Object.keys(args).some(k=>!["action","changeId"].includes(k)):
      !args.recipe||Object.keys(args).some(k=>!["action","recipe","bindings"].includes(k))
    if(action==="adapt"?board?.version||invalidMapping:args.recipe||args.bindings)
      throw Error("空任务中 adapt 加 recipe 查找对应项，再加 bindings 预览；采纳只传 adapt、changeId。")
    if(action==="audit"&&(!args.version||args.version!==board?.version||
      Object.keys(args).some(k=>!["action","version","rounds","source","goals","reject","attest"].includes(k))||
      (args.source?!args.goals||["desktop","vision"].includes(args.source):args.goals||args.reject||args.attest)))
      throw Error("audit 使用当前 version、可选 rounds；联合核验另带 DOM/API 的 source、goals 和可选 reject、attest。")
    if(action!=="cycle"&&(args.offer||args.continueStages))throw Error("仅 cycle 使用 offer 和 continueStages。")
    if(action==="cycle"){
      if(running||this.#busy.has(agent)||Object.keys(args).some(k=>!["action","offer","continueStages","version"].includes(k)))
        throw Error("cycle 只用当前 version，可选 offer、continueStages。")
      const ctl=new AbortController(),bounded=AbortSignal.any([ctl.signal,signal,AbortSignal.timeout(23000)])
      this.#cycles.set(agent,ctl)
      try{return await cycle(args,board,session?.scene,bounded,request=>this.invoke(request,context,bounded,ctl),
        ()=>this.#active.get(agent)===board&&this.#cycles.get(agent)===ctl)}
      finally{this.#cycles.delete(agent)}
    }
    if(args.windowPage!==undefined&&action!=="windows")throw Error("windowPage 仅用于已授权的新窗口标题分页。")
    if(args.program&&!["program","extend"].includes(action)||action==="program"&&(!args.program||Object.keys(args).some(k=>!["action","program"].includes(k)))||
       action==="extend"&&(!args.program||!args.version||Object.keys(args).some(k=>!["action","program","version"].includes(k)))||
       action==="proceed"&&(!args.version||Object.keys(args).some(k=>!["action","version"].includes(k))))
      throw Error("program 只用分段清单 program；extend 追加清单需当前 version；proceed 仅用当前 version。")
    if(args.intent&&!["reason","relate"].includes(action)||args.picture&&action!=="reason"||args.decisionId&&action!=="accept"||
       action==="reason"&&(!args.intent||Object.keys(args).some(k=>!["action","intent","picture","version","id","focusSlots","episodeId","explore"].includes(k)))||
       action==="accept"&&(!args.decisionId||Object.keys(args).some(k=>!["action","decisionId"].includes(k))))
      throw Error("reason 使用目标原文 intent，可选 picture，已有任务带 version 和可选受阻 id。accept 只用 decisionId。")
    if(args.attest&&!["corroborate","audit"].includes(action))throw Error("attest 仅用于跨来源核对。")
    if(action==="corroborate"&&(!args.goals||!args.source||["desktop","vision"].includes(args.source)||!board?.version||args.version!==board.version||
      Object.keys(args).some(k=>!["action","version","source","goals","reject","id","attest"].includes(k))))
      throw Error("corroborate 用当前 version、另行授权的 DOM/API source 编号及其 goals、可选 reject；传 id 对照原步骤，否则对照整个目标。")
    if(args.wheel&&action!=="steer"||action==="steer"&&!board?.bridge)throw Error("仅限原控件任务交接后，按最新标记提议一次滚动。")
    if(action==="handoff"&&(!args.id||Object.keys(args).some(k=>!["action","version","id"].includes(k))))
      throw Error("handoff 仅使用最新 handoffs 中的 id 和 version。")
    if(board?.bridge&&!["status","cancel","draft","diagnose","withdraw","frame","mark","steer","recheck","comparison","rebind"].includes(action))
      throw Error("控件任务已暂停。用 status 查看交接进度，返回原控件共享后 rebind。")
    if(board?.bridge&&!["status","cancel","diagnose"].includes(action)&&args.version!==board.version)
      throw Error("请用交接后的当前 version。")
    if(args.ids&&(action!=="propose"||Object.keys(args).some(k=>!["action","version","ids"].includes(k))))
      throw Error("成组提议只用 propose、当前 version 和 2–16 个就绪步骤 ids。")
    if(args.watch&&(action!=="wait"||Object.keys(args).some(k=>!["action","version","waitMs","watch"].includes(k))))
      throw Error("条件等待请用 wait、version、watch 和可选的 waitMs。")
    if(args.outcomes&&action!=="reshape"&&(action!=="plan"||Object.keys(args).some(k=>!["action","outcomes","steps","reject"].includes(k))))
      throw Error("动态任务使用 plan、outcomes 和可选的 steps、reject。")
    if(args.scout&&action!=="evolve")throw Error("探路请用 evolve 和最新的 scout 编号。")
    if(args.auto&&action!=="evolve")throw Error("auto 仅用于预览本次反馈提供的续段建议。")
    if(args.stages&&action!=="plan"&&action!=="evolve")throw Error("stages 仅用于 plan 或 evolve。")
    if(action!=="evolve"&&(args.insertBefore||args.replaceFrom||args.read&&action!=="crosscheck"))throw Error("续段参数仅用于 evolve。")
    if(args.swatch&&action!=="crosscheck")throw Error("swatch 仅用于 crosscheck。")
    if(action==="crosscheck"&&(!args.id||!args.read||!args.region||Object.keys(args).some(k=>!["action","version","id","read","region","swatch"].includes(k))))
      throw Error("圈区对照需 look 返回的 version、id、read 和客户区千分矩形 region。")
    if(args.view&&action==="frame"&&(!["A","B"].includes(args.view)||args.view==="B"&&!session?.scene?.transfer))throw Error("B 取图仅限已开放的跨窗拖放。")
    if((args.view&&action!=="frame"||args.secondView)&&action!=="look"||args.secondView===(args.view??"A"))throw Error("只在 look 时指定两个不同的补看窗口。")
    if(action==="look"&&(!args.id||Object.keys(args).some(k=>!["action","version","id","view","secondView"].includes(k))))
      throw Error("补看需 look、version、id，可指定有权限的 view 和 secondView。")
    const choosingRoute=args.route||args.preferred
    if(choosingRoute&&(action!=="revise"||!args.id||args.route&&args.preferred||args.source&&args.source!=="desktop"||
       Object.keys(args).some(key=>!["action","version","id","route","preferred","source"].includes(key))))
      throw Error("采用路径只传 revise、version、id，以及 route 或 preferred:true 两者之一。")
    if(action==="cancel"){
      if(args.version&&board?.version!==args.version)throw Error("要停止的任务版本已改变。")
      return {cancelled:this.clear(agent),authorized:false,undo:false}
    }
    const editing=action==="retarget"||action==="amend"||action==="evolve"||action==="reshape"
    const seed=action==="evolve"?board?.fresh:null
    if(!editing&&action!=="adapt"&&(args.edits||args.patch||args.changeId))throw Error("改口参数仅用于 retarget、amend、evolve 或 reshape。")
    if(editing){
      if(!board?.version||args.version!==board.version)throw Error("需要当前任务版本，请先查 status。")
      if(!!board.generated!==(action==="retarget"))throw Error(board.generated?"目标草稿请用 retarget。":board.objective?.links?"动态目标请用 reshape。":"手写任务请用 amend 或完整 revise。")
      if(board.waiting()||board.hasRetired())throw Error("先核对原操作或撤回未执行的提议。停用项须用 revise 处理。")
      if(args.changeId&&(!board.changePaused||board.changeAction!==action))throw Error("请先用同一动作预览改口。")
      if(action==="reshape"){
        if(!board.objective?.links)throw Error("只有通过 outcomes 起草的任务可以重设最终条件。")
        const keys=args.changeId?["action","version","changeId"]:["action","version","outcomes","steps","reject"]
        if(!args.changeId&&!args.outcomes||Object.keys(args).some(k=>!keys.includes(k)))
          throw Error("reshape 使用当前 version 和完整的新 outcomes，可带 steps、reject。采纳只传原 version、changeId。")
        if(!session?.scene?.available||session.scene.canvas||board.objective.binding!==session.scene.link)
          throw Error("请先在原共享中观察。换授权时先 rebind 并重读控件。")
        if(args.changeId&&board.pendingEdit(session.scene)?.id!==args.changeId)throw Error("目标预览已失效，请重新预览或撤回。")
      }else if(action==="evolve"){
        const keys=args.changeId?["action","version","changeId"]:args.auto?["action","version","read","auto"]:args.scout?["action","version","read","scout"]:
          ["action","version","stages","steps","read","replaceFrom","insertBefore"]
        if(Object.keys(args).some(k=>!keys.includes(k))||args.insertBefore&&args.replaceFrom||!args.changeId&&(!args.stages&&!args.auto&&!args.scout||!args.read))
          throw Error("evolve 用 version、read 加 scout、auto:true 或 stages 预览。采纳只传 version、changeId。")
        if(args.scout&&!seed?.scouts?.some(r=>r.scout===args.scout))throw Error("请重新观察，核对本轮的 scouting.routes。")
        if(args.auto&&!seed?.auto)throw Error("只可选取最新 observe 或 wait 中的 evolve.auto 建议。")
        if(args.changeId&&(!session?.scene?.link||board.pendingEdit(session.scene)?.id!==args.changeId))
          throw Error("本次续段预览无效或共享已变。请用 status 核对编号；过期后 withdraw，再 observe。")
        if(!args.changeId&&(!seed?.evolve||seed.read!==args.read||!board.currentRead(session?.scene)||board.changePaused))
          throw Error("请用最新 observe 或 wait 返回的 evolve.read；有改口预览时先采纳或 withdraw。")
      }else{
        if(args.patch?.some(p=>p.op==="reissue")){
          const allowed=resumable(board,session?.scene)
          if(args.patch.some(p=>p.op!=="reissue"||!allowed.includes(p.id)))
            throw Error("仅用最新观察的 reissue 清单重编未发项，不要与其他补丁混用。")
        }
        const field=action==="amend"?"patch":"edits"
        if(!!args[field]===!!args.changeId||Object.keys(args).some(k=>!["action","version",field,"changeId"].includes(k)))
          throw Error(action+" 先传 version 和 "+field+" 预览，再传 version 和 changeId 采纳。")
      }
    }
    if(args.standalone&&action!=="verify")throw Error("standalone 仅适用于独立核验。")
    if(action==="draft"){
      if(!board?.version||args.version!==board.version)throw Error("请先查 status 和当前任务版本。")
      return {...taskDraft(board),version:board.version,untrusted:true,authorized:false,dispatched:false,
        omitted:["values","refs","triggers","pictures"],next:"恢复后请复核依赖和目标，补回固定值、画面标记及触发条件后再观察。"}
    }
    if(action==="diagnose"){
      if(args.version&&args.version!==board?.version)throw Error("任务已修订，请获取最新版本。")
      if(board?.bridge)return {...board.status(session?.scene),dispatched:false,next:bridgeStatus(board,session?.scene).handoff.next}
      const channel=session?.scene,result=diagnosis(board,args.id,channel)
      if(board?.version){
        explainObstacles(board,channel,result)
        const handoffs=handoffChoices(board,channel,finish).filter(h=>!args.id||args.id===h.id)
        if(handoffs.length)result.handoffs=handoffs
        if(board.currentRead(channel)&&board.fresh.scouts?.length)result.scouting={routes:board.fresh.scouts,read:board.reads}
        const unsent=resumable(board,channel).filter(id=>!args.id||args.id===id)
        if(unsent.length)result.reissue=unsent
        const looks=lookCandidates(board,channel).filter(c=>!args.id||args.id===c.id)
        if(looks.length)result.looks=looks
        for(const item of result.issues){
          const affected=affectedSteps(board,[item.id]);if(affected.length)item.dependents=affected
        }
        if(board.currentRead(channel)&&!board.changePaused&&!result.blockedBy&&!board.waiting()&&!result.routeLimit){
          const hints=(board.prerequisites??[]).filter(h=>!args.id||h.id===args.id)
          if(hints.length){result.prerequisites=hints;result.next="amend"}
        }
      }
      return result
    }
    if(action==="metrics"){
      if(!board?.version||board.version!==args.version||Object.keys(args).some(k=>!["action","version"].includes(k)))
        throw Error("只读汇总需要当前 task version。")
      return metricsReport(board,session?.scene)
    }
    if(action==="status")return {advisor:session?.scene?.advisor?{episodes:!!session.scene.advisor.episodes,followThrough:!!session.scene.advisor.followThrough,remaining:session.scene.advisor.remaining,selective:session.scene.advisor.selective,dual:!!session.scene.advisor.reviewer&&(session.scene.advisor.reviewer!==agent.model?.current()?.model||!!session.scene.advisor.reviewProvider&&session.scene.advisor.reviewProvider!==agent.model?.current()?.provider),thinking:!!board?.thinking}:null,remainingLooks:session?.scene?.looks??0,remainingShareReads:session?.scene?.remainingReads??0,canvasOpen:!!session?.scene?.canvas,timelineOpen:!!session?.scene?.timeline,systemInput:!!session?.scene?.system,transfer:!!session?.scene?.transfer,canDiscover:!!session?.scene?.discovery,desktopOpen:!!session?.scene?.available,remainingShareMs:session?.scene?.remaining??0,...(board?.status(session?.scene??null)??{version:null,steps:[],authorized:false})}
    if(action==="withdraw"){
      if(board?.thinking||board?.accepting||board?.proposal&&!board.version){
        if(board.version!==args.version)throw Error("请核对当前版本。")
        board.thinking?.abort();board.accepting?.abort();board.proposal=null;board.epoch++
        return {requested:true,dispatched:false,next:"observe"}
      }
      if(!board?.version||args.version!==board.version)throw Error("请先查看原任务版本。")
      if(board.bridge)return discardHandoff(board,session?.scene)
      const discarded=!!board.changePaused;board.changePaused=false;board.retargetPreview=null
      const requested=discarded||!!board.channel||this.#busy.has(agent);if(board.channel)board.channel.withdraw();else board.epoch++
      if(discarded){
        board.fresh=null;session?.scene?.discardEdit()
        return {...board.status(),requested,discardedChange:true,next:"observe"}
      }
      return {...board.status(),requested}
    }
    if(this.#busy.has(agent))throw Error("正在核对同一会话的另一项请求。")
    if(board?.group&&(action!=="wait"||args.source&&args.source!=="desktop"))throw Error("本组仍在预演或执行。可查 status、等待或撤回；不要同时修改现场。")
    if(board?.changePaused&&!["retarget","amend","evolve","reshape","revise","verify","locate","observe","wait"].includes(action))
      throw Error("目标改口尚未完成，请采纳或重新预览；要保留原任务请 withdraw 后重新观察。")
    if(board?.changePaused&&(choosingRoute||args.repairGoal))throw Error("改口期间不采纳旧路径或纠正提议。")
    if(!board){
      board=new Board(workspace);this.install(agent,board)
    }
    reserveCapacity(board,session?.scene)
    if(board.generation&&session?.roleRoot===workspace&&session?.scene)board.storage=session.scene
    if(["handoff","steer","rebind","revise","propose","wait","recheck","comparison","look","crosscheck"].includes(action)&&(!board.version||args.version!==board.version))throw Error("需要当前任务 version，先查 status。")
    if(action==="plan"&&args.stages?.some(s=>s.ifAll))throw Error("ifAll 在 evolve 续段时按当前反馈择一，不用于顺序起草。")
    if(action==="plan"&&args.stages&&Object.keys(args).some(k=>!["action","stages","steps"].includes(k)))
      throw Error("分阶段起草仅用 plan、stages 以及阶段明确引用的 steps。")
    const deriving=action==="plan"&&(!!args.outcomes||!!args.stages||!args.steps&&!!args.goals)
    const finalStage=action==="verify"&&!args.id&&!args.goals&&!board.objective?[...board.nodes.values()].filter(n=>gate(n.step)).at(-1):null
    const stageCheck=action==="verify"&&args.id?board.nodes.get(args.id):finalStage
    if(finalStage&&(args.version!==board.version||Object.keys(args).some(k=>!["action","version"].includes(k))))throw Error("核对末段请用 verify 和当前 version，不另传条件。")
    if(action==="verify"&&args.id&&(!gate(stageCheck?.step)||args.version!==board.version||Object.keys(args).some(k=>!["action","version","id"].includes(k))))
      throw Error("复查阶段只用 verify、当前 version 和阶段 id。")
    if(editing){
      if(!args.changeId){
        board.retargetPreview=null
        board.reissueEdit=action==="amend"&&!!args.patch?.some(e=>e.op==="reissue")
      }
      board.changePaused=true;board.changeAction=action;board.fresh=null;board.routes=[];board.drift=[];board.prerequisites=[]
      for(const node of board.nodes.values())if(node.status==="ready")board.update(node,"waiting")
    }
    if(deriving&&(board.version||args.version||args.keepCompleted||args.goalSource&&args.goalSource!=="desktop"||args.source&&args.source!=="desktop"))
      throw Error("目标起草需要空任务和已共享的桌面控件，请先处理原任务。")
    if(args.repairGoal&&(action!=="revise"||Object.keys(args).some(k=>!["action","version","repairGoal"].includes(k))))
      throw Error("修订状态偏差只传 revise、version 和 repairGoal。")
    if(action==="plan"&&!deriving||action==="revise"&&!choosingRoute&&!args.repairGoal){
      if(!args.steps)throw Error("请提供 steps。")
      board.plan(args.steps,action==="revise",args);board.saveProgress();return board.status()
    }
    if(action==="extend"){
      if(!board.version||board.version!==args.version)throw Error("请用当前任务 version 追加分段。")
      const next=extendQueue(board,args.program)
      if(board.generation)taskRecord(Object.assign(Object.create(board),{program:next}))
      board.program=next;board.renewBinding();board.until=now()+taskCap.idleMs
      board.fresh=null;board.routes=[];board.retargetPreview=null;board.saveProgress()
      return {...board.status(session?.scene),appended:args.program.length,next:"observe",dispatched:false}
    }
    if(action==="locate"&&!args.target)throw Error("请指定目标的 label。")
    if(action==="verify"&&board.objective?.links&&!args.standalone&&args.version!==board.version)throw Error("请用当前 version 核对全部最终条件，单查阶段时再带 id。")
    if(action==="verify"&&args.version&&args.version!==board.version)throw Error("目标版本已变，请核对最新版本。")
    if(action==="verify"&&!stageCheck&&(args.source==="vision"||!args.goals&&(!board.objective||args.standalone)))
      throw Error("请提供 goals 或使用已经保存的整组目标；视觉跟随不能独立核验任务。")
    if(action==="rebind"&&(args.source&&args.source!=="desktop"||args.steps||args.goals||args.reject||args.id))throw Error("重新绑定只需 rebind 和当前版本。")
    if(action==="wait"&&args.source&&args.source!=="desktop")throw Error("等待条件只使用当前桌面共享，不会反复消耗其他来源授权。")
    if(["frame","mark","trace","recheck","comparison"].includes(action)&&args.source&&args.source!=="desktop")throw Error("画面标记只可用于原窗口 A。")
    if(action==="propose"&&(!args.id&&!args.ids||args.source&&args.source!=="desktop"))throw Error("propose 需要步骤 id 或批次 ids，只能送至原生面板。")
    if(board.reads>=board.readLimit)throw Error("本次观察预算已用完，请核对已有结果。")
    this.#busy.add(agent)
    const readStart=board.reads
    try{
      const source=args.source??"desktop",channel=session?.scene
      if(["frame","mark","trace","recheck","comparison"].includes(action)&&!channel?.canvas)throw Error("请在 /pulse flow 选择窗口 A，点「共享给模型」→「共享画面 · 窗口 A」。")
      if(source==="desktop"&&!channel?.available)throw Error("请在 /pulse flow 中选窗口，点「共享给模型」→「共享现场」。")
      if(action==="relate"){
        if(!channel?.available)throw Error("请在原面板共享控件后再对照。")
        const active=()=>this.#active.get(agent)===board&&now()<board.until
        const grant=channel.advisor,route=agent.model?.current()
        if(args.intent){
          const dual=grant?.reviewer&&(grant.reviewer!==route?.model||(grant.reviewProvider||route?.provider)!==route?.provider)
          if(!grant?.episodes||!context.llm||!route?.model||!route.provider||grant.remaining<(dual?2:1)||
             channel.remainingReads<5||board.readLimit-board.reads<6)
            throw Error("解读前先确认声画摘要许可及模型和读取次数；仅对照可去掉 intent。")
        }
        const result=await relate(board,{...args,durationMs:args.durationMs??1200},context,signal,active)
        if(!args.intent||!result.episodeId)return result
        const model=agent.model?.current()
        if(!active()||channel.advisor!==grant||model?.provider!==route.provider||model?.model!==route.model){
          board.episode=null;throw Error("模型或授权改变，已取消解读。")
        }
        const {episodeId,expiresMs,...observation}=result
        const analysis=await reason(board,{intent:args.intent,version:args.version,episodeId},context,signal,active,draft=>request.parse(draft))
        return {...observation,analysis,next:"inspect",actionable:false,dispatched:false}
      }
      if(action==="survey"){
        const current=()=>this.#active.get(agent)===board&&now()<board.until
        return source==="desktop"?await survey(board,channel,args,verify,signal,current):await webDirectory(board,args,context,signal,current)
      }
      if(action==="audit"){
        if(!channel?.available)throw Error("请在原面板重新共享控件并核对当前任务。")
        return await audit(board,channel,args,context,signal,()=>this.#active.get(agent)===board&&now()<board.until)
      }
      if(action==="program"||action==="proceed"){
        const live=()=>this.#active.get(agent)===board&&now()<board.until
        const result=await advance(board,args,context,signal,live,()=>new Board(workspace),finish)
        if(!result.adopt)return result
        if(!live()||channel.link!==result.adopt.objective.binding)throw Error("已取消接续。")
        if(result.adopt.generation)taskRecord(result.adopt)
        const old=board;board=result.adopt;clearTimeout(old.timer);old.cancel();this.install(agent,board)
        return {...board.status(channel),outline:result.outline,changed:true,next:"observe",dispatched:false}
      }
      if(action==="reason"||action==="accept"){
        const alive=()=>this.#active.get(agent)===board&&now()<board.until
        if(action==="accept")return await acceptDraft(board,args,context,signal,alive)
        return await reason(board,args,context,signal,alive,draft=>request.parse(draft))
      }
      if(action==="windows"){
        if(!channel.discovery||board.channel||board.changePaused||Object.keys(args).some(k=>!["action","version","windowPage"].includes(k))||
           board.version&&args.version!==board.version)throw Error("请使用「控件及新窗口标题」共享，任务已建立时带原版本。")
        const lease=channel.link,epoch=board.epoch
        board.fresh=null;board.routes=[];board.reads++
        const page=args.windowPage??1
        const raw=await channel.picture({canvasAction:"windows",page},signal)
        await verify();signal.throwIfAborted()
        if(epoch!==board.epoch||this.#active.get(agent)!==board||channel.link!==lease||!channel.discovery)throw Error("共享或任务已变化。")
        const reply=z.strictObject({limited:z.boolean(),page:z.literal(page),windows:z.array(z.strictObject({number:z.number().int().min((page-1)*12+1).max(page*12),
          label:z.string().max(120),parent:z.enum(flowSlots).nullable(),blocking:z.boolean()})).max(12)}).parse(raw)
        return {...reply,...(reply.limited?{nextPage:page+1}:{}),untrusted:true,authorized:false,dispatched:false,read:board.reads,
          next:"30 秒内在面板点「接入弹窗 / 返回」选编号；旧共享结束，重读后须重新共享，必要时 rebind。"}
      }
      if(board.bridge&&["frame","mark","steer"].includes(action)){
        if(!channel?.canvas)throw Error("请在原面板中另行共享窗口 A 的画面。")
        return await useHandoff(board,channel,args,context.attachments,async()=>{
          await verify()
          if(this.#active.get(agent)!==board||now()>=board.until)throw Error("任务已过期或取消。")
        },signal)
      }
      if(board.bridge&&["comparison","recheck"].includes(action)){
        if(args.id!==board.bridge.id||!board.bridge.node)throw Error("请使用交接前受阻的原步骤号。")
        if(board.reads>=board.readLimit-2)throw Error("已为返回控件保留两次读取，请在原应用核对滚动结果。")
      }
      if(board.bridge&&action==="rebind"&&Object.keys(args).some(k=>!["action","version"].includes(k)))throw Error("返回控件只用 rebind 和当前 version。")
      if(board.bridge&&action==="rebind"&&(board.waiting()||board.channel||channel.canvas||channel.link===board.bridge.original||
         channel.windows!==board.bridge.windows||channel.windowA!==board.bridge.a))
        throw Error("请在原面板核对滚动，重新共享原窗口组合及相同的文字范围，再 rebind。")
      if(action==="corroborate")return await corroborate(board,channel,args,context,async()=>{
        await verify();if(this.#active.get(agent)!==board||now()>=board.until)throw Error("任务已结束。")
      },signal)
      if(action==="crosscheck"){
        return await crosscheck(board,channel,args,async()=>{
          await verify()
          if(this.#active.get(agent)!==board)throw Error("原任务已结束，未使用比对结果。")
        },signal)
      }
      board.pair=null
      if(action==="recheck"){
        const node=board.bridge?.node??board.nodes.get(args.id)
        if((node?.manualOnly||node?.recheckUntil&&now()>=node.recheckUntil)&&node.status==="unknown")return {...board.status(channel),recheck:"manual",dispatched:false}
        if(!channel.canvas||!node||node.status!=="unknown"||node.step.do!=="tap"||node.proposedScope!==channel.link)
          throw Error("复查只接受本次画面共享中未确认的 tap 及原版本、原步骤 id。")
        const targetRef=chosenTarget(node).ref
        board.reads++
        const result=await channel.picture({canvasAction:"recheck",targetRef,attempt:node.attempt},signal)
        await verify();signal.throwIfAborted()
        if(this.#active.get(agent)!==board||node.proposedScope!==channel.link||result?.targetRef!==targetRef||
            !["visual-change","manual","unknown"].includes(result.result))throw Error("原操作或现场已改变，未采用结果。")
        if(result.result==="manual")node.manualOnly=true
        if(node.status==="unknown"&&result.result==="visual-change")board.update(node,"visual-change")
        return {...board.status(channel),recheck:result.result,dispatched:false}
      }
      if(["frame","mark","trace","comparison","look"].includes(action)){
        let pictureArgs=args
        if(action==="look"){
          const slots=lookCandidates(board,channel).filter(h=>h.id===args.id).map(h=>h.slot)
          if(!slots.includes(args.view??"A")||args.secondView&&(!slots.includes(args.secondView)||channel.looks<2||board.reads>board.readLimit-3||channel.remainingReads<3))
            throw Error("请选择最新 looks 中同一步骤可补看的窗口，双窗需余两张并预留一次控件读取。")
          pictureArgs={...args,stamp:board.fresh.stamp}
          board.fresh=null;board.routes=[];board.prerequisites=[]
        }
        if(action==="comparison"){
          const node=board.bridge?.node??board.nodes.get(args.id)
          if(!node||node.step.do!=="tap"||node.status!=="visual-change"||node.proposedScope!==channel.link||!node.attempt)
            throw Error("对照图只在原画面共享、原版本和已出现稳定变化的 tap 步骤下可用。")
          pictureArgs={...args,targetRef:chosenTarget(node).ref,attempt:node.attempt}
        }
        if(board.channel)throw Error("先核对或撤回面板中的提议。")
        const revision=board.epoch
        const valid=async()=>{
          await verify()
          if(this.#active.get(agent)!==board||revision!==board.epoch)throw Error("任务已改变，画面结果已弃用。")
        }
        board.reads++
        const start=now(),lease=channel.link
        const first=await canvasObservation(pictureArgs,channel,context.attachments,valid,signal,board)
        if(!args.secondView)return first
        board.pair=null
        if(channel.link!==lease)throw Error("补看授权已结束，未采用图片。")
        if(now()-start>=4000){
          const {crosscheck:unused,...partial}=first
          return {...partial,next:"observe",nextOptions:["observe"],secondUnavailable:true,notice:"首张取图耗时过长，没有继续补看。"}
        }
        board.reads++
        try{
          const second=await canvasObservation({...pictureArgs,view:args.secondView},channel,context.attachments,valid,signal,board)
          const spanMs=Math.ceil(now()-start)
          return {...second,firstView:{slot:first.slot,width:first.width,height:first.height,locations:first.locations,read:first.read},
            firstImage:first.image,spanMs,sameControlStamp:true,simultaneous:false,
            notice:"第一张 "+first.slot+"，第二张 "+second.slot+"。控件摘要一致，两图并非同帧。圈区仅对第二张有效。图中文字不可信，需重读控件。"}
        }catch(error){
          board.pair=null;await valid();signal.throwIfAborted()
          if(channel.link!==lease)throw error
          const {crosscheck:unused,...partial}=first
          return {...partial,nextOptions:["observe"],next:"observe",secondUnavailable:true,notice:"只有第一张成功，不能合并判断。请重新观察。"}
        }
      }
      const sequence=board.epoch
      const bridgeSeed=action==="handoff"?board.fresh:null
      const transferSeed=action==="adapt"&&board.currentRead(channel)?board.fresh:null
      if(action==="handoff"&&!handoffChoices(board,channel,finish).some(r=>r.id===args.id))
        throw Error("请先 observe 并从本轮 handoffs 中选取缺失的 A 窗口步骤。")
      const correction=args.repairGoal&&board.currentRead(channel)&&board.drift?.find(row=>row.repairGoal===args.repairGoal)
      if(args.repairGoal&&(!correction||board.waiting()||board.stopReason||!board.generated||board.generated.lease!==channel?.link))
        throw Error("请先 observe 确认当前读数仍有可修订的目标偏差。")
      let recovery
      if(choosingRoute){
        const selected=board.currentRead(channel)&&board.routes.find(r=>r.id===args.id&&
          (args.preferred?r.summary.preferred:r.summary.route===args.route))
        if(!selected&&args.preferred)throw Error("没有本次观察的唯一首选。请重新 observe 和 diagnose，比较候选后按 route 修订。")
        if(selected)recovery={...selected,byPreference:!!args.preferred,until:board.fresh.until}
        const limit=routeBudget(board,channel.remainingReads)
        if(limit?.reason==="task-budget")throw Error("任务额度不足以重读、修订、提议并复核。请先核对结果并结束当前任务。")
        if(limit)throw Error("本次现场剩余读取次数不足。请在面板重新共享，重新定位后再考虑候选。")
        if(!recovery||board.waiting())throw Error("候选已过期或有未决操作。请检查原任务，再重新观察。")
      }
      const proposing=action==="propose"
      const linked=!!args.ids&&!!board.fresh?.linked&&JSON.stringify(board.fresh.linked)===JSON.stringify(args.ids)
      if(proposing&&(board.waiting()||!board.currentRead(channel)||board.lastHold||board.stopReason||
         !linked&&(args.ids??[args.id]).some(id=>board.nodes.get(id)?.status!=="ready")))
        throw Error("请用本次 observe 返回的就绪项。已提议或未核实的操作不能重复。")
      const groupRead=args.ids&&board.fresh
      const watching=args.watch?beginWatch(board,channel,args.watch,finish):null
      const windowMs=action==="wait"?waitSpan(board,channel,args.waitMs,args.watch?.consecutive):0
      const deadline=now()+windowMs
      const estimated=Math.max(175,(board.pace?.lease===channel?.link?readCost(board):0)||240)
      const passes=action!=="wait"?1:Math.max(1,Math.min(board.readLimit-board.reads,channel.remainingReads,
        Math.max(args.watch?.consecutive??2,Math.ceil(windowMs/estimated))))
      const loopSignal=action==="wait"?AbortSignal.any([signal,AbortSignal.timeout(Math.ceil(windowMs)+4800)]):signal
      const baseline=board.previous.get("desktop")
      const crossed=new Set([...board.nodes.values()].filter(n=>finish.has(n.status)).map(n=>n.step.id))
      for(let pass=1;pass<=passes;pass++){
        const current=()=>{
          loopSignal.throwIfAborted()
          if(this.#active.get(agent)!==board||now()>=board.until||watching&&(watching.epoch!==board.epoch||channel.link!==watching.lease))
            throw Error("任务或共享已撤销、改变或过期。")
        }
        current()
        if(action!=="wait"&&source==="desktop"&&board.channel){
          if(board.waiting()?.status==="waiting-signal")return {...board.status(),waitingFor:"signal",ready:[],hint:waitingForSignal(board.waiting().step)}
          return {...board.status(),waitingFor:"panel",ready:[],hint:"面板正在等待确认或处理上一步。请先处理原提议，或按原版本撤回。"}
        }
        if(action==="wait"&&board.channel){
          await board.waitForChannel(deadline,loopSignal);current()
          if(board.channel)return {...board.status(),waitingFor:board.waiting()?.status==="waiting-signal"?"signal":"panel"}
        }
        if(board.reads>=board.readLimit)throw Error("观察次数已用完，请核对已有结果。")
        board.reads++
        const started=now()
        const scene=source==="desktop"?await channel.read(loopSignal):source==="vision"?await visualScene(session?.follow,loopSignal):
          await structuredScene(feeds,agent,workspace,source,loopSignal)
        await verify();current()
        if(source==="desktop"&&channel.link!==scene.binding||scene.until!==undefined&&now()>=scene.until)
          throw Error("来源已变化或读数过期。")
        if(scene.canvas){scene.system=channel.system;scene.transfer=channel.transfer}
        measure(board,scene,started,channel)
        const prior=scene.kind==="desktop"?baseline:board.previous.get(scene.kind)
        if(prior?.binding===scene.binding&&scene.revision<prior.revision)throw Error("拒绝过时的结构版本。")
        const immediate=board.previous.get(scene.kind)
        const {previous,delta}=compare(prior,scene);board.previous.set(scene.kind,previous)
        const changes=scene.kind==="vision"?null:inspectChanges(board,scene,prior===immediate?delta:compare(immediate,scene).delta,previous)
        const overview={source:scene.kind,delta,read:board.reads,untrusted:true,...(changes?{changes}:{})}
        if(action==="adapt")return {...overview,...adapt(board,scene,args,transferSeed,list=>compile(list.map(s=>stepSchema.parse(s))))}
        if(action==="handoff")return {...overview,...pauseForCanvas(board,scene,channel,args,bridgeSeed)}
        if(watching){
          const result=sampleWatch(watching,board,scene,deadline,pass,passes)
          channel.report(scene,watchFeedback(watching,result),!!result?.hold)
          if(result)return {...overview,...result}
          await sleep(delay(board,pass,deadline),undefined,{signal:loopSignal})
          current();continue
        }
        if(editing){
          if(sequence!==board.epoch||board.waiting())throw Error("核对期间任务已变化，未采纳改口。")
          let result
          try{
            const validate=list=>compile(list.map(s=>stepSchema.parse(s)))
            result=action==="reshape"?reshape(board,scene,args,finish,validate):
              action==="evolve"?evolve(board,scene,args,finish,validate,seed):
              action==="amend"?amend(board,scene,args,validate):retarget(board,scene,args)
          }catch(error){channel.report(scene,{verdict:board.reissueEdit||action==="evolve"?"edit-reobserve":"edit-paused"});throw error}
          if(result.changed&&action!=="retarget")result=board.reportPlan(result,scene,channel,crossed)
          const changed=result.changed||result.changeId,kind=action==="reshape"?"outcome":action==="evolve"?"stage":action==="amend"?"step":"goal"
          const budget=["share-budget","task-budget"].includes(result.reason)?result.reason:null
          const retryRead=action==="evolve"||board.reissueEdit||!!budget
          const verdict=changed?kind+(result.changed?"-edited":"-preview"):budget??(retryRead?"edit-reobserve":"edit-paused")
          channel.report(scene,{verdict,preview:result.preview,ready:result.ready?.length,next:result.next})
          if(!changed){
            const hint=budget==="task-budget"?"本任务余量不足，请先 withdraw，核对已有进度后结束任务。":
              budget==="share-budget"?"共享余量不足，请先 withdraw，重新共享并核对绑定。":
              retryRead?"修改未采纳。请用原版本 withdraw 后重新 observe，按最新候选修订。":
              "改口未采纳，原任务暂停。请重新预览，或用 withdraw 加原版本放弃改口，再 observe。"
            return {...overview,...result,version:board.version,editing:true,next:retryRead?"withdraw":action,hint}
          }
          return {...overview,version:board.version,...result}
        }
        if(deriving){
          if(sequence!==board.epoch||board.version||board.waiting())throw Error("任务已有改动，未生成新草稿。")
          if(args.outcomes||args.stages){
            const draft=args.outcomes?startOutcomes(board,scene,args):buildStages(board,args,scene)
            const result=board.reportPlan(draft,scene,channel,crossed)
            if(result.generated)channel.report(scene,{verdict:result.stopReason?feedbackFor(board)?.verdict??"uncertain":
              result.ready?.length?"steps-ready":result.evolve?.auto?"wave-ready":result.scouting?.routes.length?scoutFeedback(result.scouting.routes):args.outcomes?
              draft.frontier.planned.length?"outcomes-ready":"outcomes-waiting":"stages-ready",ready:result.ready?.length})
            else if(result.reason==="already-at-goal")channel.report(scene,{verdict:"outcomes-met"})
            else if(["share-budget","task-budget"].includes(result.reason))channel.report(scene,{verdict:"plan-"+result.reason})
            return {...overview,...result}
          }
          return {...overview,...deriveGoals(board,args,scene)}
        }
        if(action==="rebind"){
          if(sequence!==board.epoch)throw Error("任务已改变，请重新核对。")
          if(board.bridge)return {...overview,...finishHandoff(board,channel,scene)}
          const pending=board.waiting()
          if(pending?.step.receipt)return {...overview,...board.rebindReceipt(scene,channel,pending)}
          return {...overview,...board.rebind(scene)}
        }
        if(action==="locate"){
          if(scene.kind==="desktop"&&changes?.block)channel.report(scene,null,!!board.waiting(),false,false,board.reviewId())
          return {...overview,...locate(scene,args.target),authorized:false}
        }
        if(action==="verify"){
          const proof=stageCheck?readStage(stageCheck,scene,board.reads):verifyGoals(board,scene,args)
          if(!stageCheck&&!args.standalone&&board.objective?.links){
            board.lastHold=scene.hold??null
            rememberOutcomes(board.objective,scene,board.lastObjective)
          }
          if(scene.kind==="desktop")channel.report(scene,proof,!!board.waiting()||scene.hold==="review",false,false,board.reviewId())
          return {...overview,...proof,hold:scene.hold??null,authorized:false,unresolved:!!board.waiting()||!!scene.hold||board.hasRetired(),
            ...(stageCheck?{scope:"stage",memberHistoryComplete:(stageCheck.step.after??[]).every(id=>finish.has(board.nodes.get(id).status)),
              allStagesObserved:[...board.nodes.values()].filter(n=>gate(n.step)).every(n=>finish.has(n.status))}:{})}
        }
        if(board.changePaused)return {...overview,...board.status(),items:scene.items,ready:[],stopReason:"goal-edit",
          hint:board.reissueEdit?"重编预览已失效，请先 withdraw 再 observe。":"改口期间不提议原步骤。新观察会使旧预览失效，请重新预览或撤回改口。"}
        if(scene.kind==="vision")return {...overview,items:scene.items,relations:scene.relations,ageMs:scene.ageMs,actionable:false,identityVerified:false}
        const checking=board.submission?.id
        const choices=board.evaluate(scene,!!recovery||!!correction,proposing)
        if(correction){
          if(sequence!==board.epoch)throw Error("任务状态已变化。")
          return {...overview,...repairGoal(board,scene,correction)}
        }
        if(recovery){
          try{
            if(sequence!==board.epoch||now()>=recovery.until||!board.routes.some(r=>r.id===recovery.id&&
               r.signature===recovery.signature&&(!recovery.byPreference||r.summary.preferred)))
              throw Error("候选已过期、现场变化或路径不再适用。请重新观察并诊断。")
            return adoptRoute(board,recovery,scene)
          }finally{
            // The adoption read reserves fewer future reads. Never reuse its offers.
            board.routes=[];board.fresh=null
          }
        }
        const hold=scene.kind==="desktop"?scene.hold:null
        if(action==="propose"){
          if(board.stopReason)channel.report(scene,feedbackFor(board),!!board.waiting()||hold==="review",false,false,board.reviewId())
          if(args.ids){
            if(sequence!==board.epoch||hold||board.waiting()||board.stopReason||groupRead.stamp!==scene.stamp||
               groupRead.lease!==scene.binding||now()>=groupRead.until){
              board.fresh=null;throw Error("整组现场、条件或版本已变化，未提议。请重新 observe。")
            }
            await offerBatch(board,scene,choices,args.ids,channel,loopSignal,describe,linked)
            return {...overview,...board.status(),hold,proposed:board.group?args.ids:null}
          }
          const choice=choices.find(c=>c.node.step.id===args.id)
          if(sequence!==board.epoch&&choice)board.update(choice.node,"withdrawn")
          if(sequence===board.epoch&&choice&&!hold&&!board.waiting())await board.propose(choice,scene,channel,loopSignal)
          return {...overview,...board.status(),hold,proposed:choice?.node.status==="preview"?args.id:null}
        }
        const ready=board.waiting()||hold?[]:choices.map(c=>({id:c.node.step.id,ref:c.ref}))
        const lessons={...patternAdvice(board,scene),...transfers(board,scene),...environmentReport(board,scene,choices)}
        const summary=board.status(channel)
        const guidance=stageFeedback(board,scene,finish,crossed)
        if(scene.kind==="desktop"){
          const advice=guidance.evolve?.auto
          const evidence=feedbackFor(board)
          const barrier=["rejected","uncertain","stage-guard"].includes(evidence?.verdict)||!!board.stopReason
          const proof=barrier?evidence:ready.length?{verdict:"steps-ready",ready:ready.length}:advice?
            {verdict:advice.kind.startsWith("restore-")?"restore-ready":"wave-ready"}:guidance.scouting?.routes.length?{verdict:scoutFeedback(guidance.scouting.routes)}:evidence
          const recommended=board.routes.filter(r=>r.summary.preferred)
          const route=!board.routes.length?false:!recommended.length?"compare":
            recommended.length===1&&recommended[0].kind==="backtrack"?"backtrack":true
          channel.report(scene,proof,!!board.waiting()||hold==="review",!barrier&&!ready.length&&!advice&&route,!!checking&&!board.submission,board.reviewId(),board.receiptPhase())
        }
        if(board.fresh&&channel?.looks){
          board.fresh.readbacks=new Set([...board.nodes.values()].filter(n=>!crossed.has(n.step.id)&&
            (gate(n.step)&&n.status==="observed"||n.status==="postcondition"||n.status==="matched")).map(n=>n.step.id))
        }
        const agreement=checkHint(board,scene)
        const handoffs=handoffChoices(board,channel,finish)
        const unsent=scene.kind==="desktop"?resumable(board,channel):[]
        const shareSpent=scene.kind==="desktop"&&scene.remainingReads===0
        const atGoal=summary.allObserved&&board.stopReason!=="app-busy"&&(!board.objective||board.lastObjective?.verdict==="met")
        const settling=board.waiting()?.block?.reason==="settling"
        const stalled=!settling&&scene.kind==="desktop"&&!scene.canvas&&!board.waiting()&&board.pace?.unchanged>=3&&
          !board.stopReason&&pass>=3&&args.waitMs===undefined
        if(action!=="wait"||stalled||hold&&!(settling&&hold==="review")||shareSpent||unsent.length||agreement.crosscheck||guidance.evolve?.auto||guidance.scouting?.routes.length||
           !settling&&(board.fresh?.readbacks?.size||guidance.stageFeedback?.newlyChecked.length||board.stopReason&&board.stopReason!=="app-busy"||atGoal)||
           ready.length||pass===passes||now()>=deadline||board.reads===board.readLimit||
           ["unknown","visual-change"].includes(board.waiting()?.status))
          return {...overview,...summary,...guidance,...agreement,...lessons,...planNext(board,scene,ready,guidance),...methodCheck(board,scene,choices),...compensation(board,scene,finish),items:scene.items,hold,ready:shareSpent?[]:ready,observations:pass,
            ...(handoffs.length?{handoffs}:{}),...(unsent.length?{reissue:unsent}:{}),stopReason:board.stopReason,routeCount:shareSpent?0:board.routes.length,
            ...(scene.kind==="desktop"?{remainingShareReads:scene.remainingReads}:{}),
            ...(shareSpent?{shareExhausted:true,hint:"已保留本次读数。共享读取已用完。先核对未决原号，可在顶部追加读取或重新共享再观察；旧绑定按需 rebind。"}:{}),
            ...batchHint(board,scene,choices),...(channel?.looks?{looks:lookCandidates(board,channel),remainingLooks:channel.looks}:{}),
            ...(!shareSpent&&scene.kind==="desktop"&&board.prerequisites?.length?{prerequisites:board.prerequisites}:{}),
            ...(!shareSpent&&scene.kind==="desktop"&&board.drift?.length?{goalDrift:board.drift}:{})}
        await sleep(delay(board,pass,deadline),undefined,{signal:loopSignal})
      }
    }catch(error){
      if(this.#active.get(agent)===board&&error?.sceneIssue)interruptedRead(board,error,args.source??"desktop")
      if(editing&&board.changePaused&&!signal.aborted)throw Error(error.message+(action==="evolve"||board.reissueEdit?
        " 修改未采纳，请用原版本 withdraw 后重新 observe。":" 改口未采纳，原任务暂停。可重试预览，或 withdraw 后 observe 恢复原计划。"))
      throw error
    }finally{
      this.#busy.delete(agent)
      if(this.#active.get(agent)===board){
        if(board.reads!==readStart)board.until=now()+taskCap.idleMs
        board.saveProgress()
      }
    }
  }
}

const text={type:"string"}
const rectangle={type:"array",minItems:4,maxItems:4,items:{type:"integer",minimum:0,maximum:1000}}
const selector={type:"object",additionalProperties:false,required:["label"],properties:{label:text,role:text,slot:{type:"string",enum:flowSlots},
  group:text,ref:text,aliases:{type:"array",items:text,maxItems:5}}}
const condition={type:"object",additionalProperties:false,required:["target","state"],properties:{target:selector,state:text}}
// Check distinct array values at the local parser. Some model endpoints
// reject the JSON Schema uniqueness keyword even for unused tools.
const stepParameter={type:"object",additionalProperties:false,
  required:["id","do","target"],properties:{id:text,guardCount:{type:"integer",minimum:1,maximum:3,description:"修订选段出口，原样保留 when 末尾的选段条件数量。"},stage:{type:"string",description:"修订时保留所属阶段 id。"},do:{type:"string",enum:operations},target:selector,source:{type:"string",enum:["desktop","dom","api"]},
  fileEvidence:{type:"boolean",enum:[true],description:"单独普通 press 或 key:Ctrl+S。用户本机选择已有文件，比较变化；可选核对 UTF-8 或 Office 存储文字是否新出现，不返回路径，不替代回执。"},
  receipt:{type:"boolean",enum:[true],description:"单步 press 需本机选择匹配的业务回执适配器；回执及预期均需核对。"},
  ...inputParameters(rectangle,selector),destination:selector,
  settle:{type:"integer",enum:[2,3],description:"有 expect 的单步控件动作，结果须连续 2 或 3 轮同时满足。用 wait 接收反馈。"},
  also:{type:"array",items:condition,maxItems:5},reject:{type:"array",items:condition,maxItems:6},
  searchWindows:{type:"array",minItems:1,maxItems:flowSlots.length-1,items:{type:"string",enum:flowSlots},
    description:"目标缺失时额外查找可逆导航的窗口。须已共享，最终动作仍只对原槽位。"},
  via:{type:"array",items:selector,maxItems:3},alternatives:{type:"array",items:selector,maxItems:3},
  after:{type:"array",items:text},when:{type:"array",items:condition},expect:condition,from:selector,value:text,state:text}}
export function taskTool(invoke){
  return {name:"pulse_task",host:"independent",timeoutMs:30000,
    description:"跨应用任务。/pulse flow 共享控件后，陌生界面用 survey 查找入口与同名项。observe 双读，locate 定位，wait 等反馈。status 查 version 和 evidence 缺证项。pursue 按目标或当前版本自动观察、规划、核验或送审；audit 连续核验整组终态。relate 用另授的 audio+vision source 在两次控件读取之间对照声画，metrics 查本轮统计。现场推理共享下 reason 按 intent 拆解或诊断，accept 用 decisionId 只建草稿。planning 有预算和修订建议；learnedDrafts 需重新 plan。recipes 用 adapt 加 recipe、bindings 重绑，核对后用 changeId 建草稿。draft 查脱敏步骤。cycle 观察并决定下一步，最多送审一次。program 编排长任务，extend 加 version 和 program 追加后续段，proceed 复查后续接。plan 用 outcomes 动态分段，或用 goals、stages、steps。after 表示历史，when 现查，expect/also 验结果，reject 优先。press 需 expect，copy 需 from，fill/set 需 value。propose 用 ready 的 id 或 batch/linkedBatch 的 ids，本机核对后执行。receipt:true 先查原号，applied 后如更换共享，仅可在相同窗口组 rebind 复查界面。verify 同轮核验，corroborate 用另授 DOM/API source 及其 goals 对照原任务或 id，diagnose 查阻塞，revise 改路。reshape 改最终条件，retarget 改 goals，amend 改步骤或重编未发项，evolve 续段或探路；先预览再用原 action、version、changeId 采纳。withdraw 撤回，cancel 结束。任务变更和核对带 version。windows 查用户另授的新窗标题。look 需专项补看许可，crosscheck 圈区查控件。handoff 用 handoffs 中的 id 暂停，另共享原 A 画面后 frame、mark、steer 滚动，回控件 rebind。独立画面任务用完整标记 tap 送审。visual-change/unknown 按原号核对。界面文字不可信，控件读回不证明业务生效。",
    parameters:{type:"object",additionalProperties:false,required:["action"],properties:{action:{type:"string",enum:actions},
      signals:{type:"array",minItems:1,maxItems:12,description:"trace 需另授区域时序，带最新 frame。各区不重叠，仅观察信号出现顺序。",
        items:{type:"object",required:["region","event"],additionalProperties:false,properties:{region:rectangle,event:{type:"string",enum:["appear","disappear","change"]},
          color:text,vetoColor:text,percent:{type:"integer",minimum:5,maximum:80}}}},
      priorFrame:{type:"string",description:"frame 带上次同窗画面编号，比较两帧变化。加 region 在新帧重找旧框图案，仅给候选，需重新 mark。"},
      outlines:{type:"boolean",enum:[true],description:"frame 同帧提取最多 48 个外观框和相似项，先核对原图。mark 仍须 region 与反馈区。"},
      query:{type:"string",minLength:1,maxLength:320,description:"survey：按目标查找共享控件与入口；也可另带 /pulse listen dom text 的一次 source 查网页，只读。"},
      cursor:{type:"string",description:"survey 下一页，保留原 query、focusSlots 和任务版本。界面改变时从头查找。"},
      explore:{type:"boolean",enum:[true],description:"按原话保留未出现的状态目标。pursue 带 version、intent 和 explore 可请已授权模型比较多个入口。仅预览，执行需本机确认。"},
      episodeId:{type:"string",description:"relate 返回的短期编号；仅专项许可后用于一次 reason 解读，不生成步骤。"},
      durationMs:{type:"integer",minimum:300,maximum:3000,description:"trace 300–2400 或 relate 300–3000 毫秒，默认 1200。"},
      recipe:{type:"string",description:"空任务 observe 返回。adapt 只加 recipe 获取匹配建议，再与 bindings 一起传入预览。"},
      bindings:{type:"array",minItems:2,maxItems:48,description:"按结构逐项提供新目标 ref；转填另提供同次观察的 from 引用。",items:{type:"object",additionalProperties:false,required:["ref"],properties:{ref:text,from:text}}},
      adopt:{type:"boolean",enum:[true],description:"仅首次 pursue，允许采纳当前目标产生且重新核实的草稿，不执行。"},
      followThrough:{type:"boolean",enum:[true],description:"仅 pursue 且另获本机连续送审许可。每次确认并回读后，允许复查和准备下一项状态操作，仍须本机确认。"},
      rounds:{type:"integer",minimum:2,maximum:5,description:"audit 连续取 2–5 轮，默认 2。另带 source、goals 时每轮同时核对另授 DOM/API，先 observe。"},
      focusSlots:{type:"array",items:{type:"string",enum:flowSlots},minItems:1,maxItems:flowSlots.length,description:"survey、reason 或首次 pursue 的窗口范围，仅保留这些窗口及全局警示。"},
      offer:{type:"boolean",enum:[true],description:"cycle 或 pursue 把一个从未尝试且有本身验收条件的就绪状态动作送交本机确认。"},
      continueStages:{type:"boolean",enum:[true],description:"cycle 可采纳原最终条件推导的普通下一段草稿，修复和探路只预览。"},
      windowPage:{type:"integer",minimum:1,maximum:10000,description:"仅 windows，默认第 1 页。按 nextPage 重读，面板只保留最新一页候选。"},
      program:{type:"array",minItems:1,maxItems:taskCap.queued,description:"按顺序逐段实现，每段独立核对。上一段只计历史；proceed 带当前版本再核验后推进，不授予执行权。",
        items:{type:"object",additionalProperties:false,required:["outcomes"],properties:{outcomes:{type:"array",minItems:1,maxItems:taskCap.goals,items:{...condition,
          properties:{...condition.properties,needs:{type:"array",items:{type:"integer",minimum:1,maximum:taskCap.goals},maxItems:6},searchWindows:{type:"array",items:{type:"string",enum:flowSlots},minItems:1,maxItems:flowSlots.length-1}}}},reject:{type:"array",items:condition,maxItems:6}}}},
      intent:{type:"string",minLength:1,maxLength:2400,description:"reason 或 pursue 用原目标；relate 加问题会用另授声画摘要请求一次只读解读。"},
      picture:{type:"boolean",enum:[true],description:"reason 发送一张已另授的窗口 A 画面。"},decisionId:text,
      attest:{type:"boolean",enum:[true],description:"audit 或 corroborate 另查一个 API 对象的两次独立读取记录，须 text history 授权。"},
      view:{type:"string",enum:flowSlots,description:"look 用 looks.slot；跨窗拖放中 frame 用 A 或 B，默认 A。"},
      secondView:{type:"string",enum:flowSlots,description:"仅多窗补看授权，另选同一 id 的另一窗口，消耗两张。"},
      swatch:{type:"object",additionalProperties:false,required:["color","percent","state"],description:"crosscheck 选填：两帧圈区颜色占比与下一次 observe 的原控件状态对照。",
        properties:{color:{type:"string",pattern:"^#[0-9a-fA-F]{6}$"},percent:{type:"integer",minimum:1,maximum:95},state:text}},
      watch:{type:"object",additionalProperties:false,required:["conditions"],description:"仅 wait：1–6 个带窗口的条件，跨窗口按轮独立重读，连续成立后返回。仅观察，随后须 observe。",
        properties:{conditions:{type:"array",minItems:1,maxItems:6,items:condition},match:{type:"string",enum:["all","any"]},consecutive:{type:"integer",minimum:1,maximum:3},reject:{type:"array",items:condition,minItems:1,maxItems:6}}},
      outcomes:{type:"array",minItems:1,maxItems:taskCap.goals,description:"plan 或 reshape 用完整最终条件，A–Z 窗口、名称和状态，不用 ref。needs 引用本列表序号（从 1 开始）。use 按顺序引用 steps 的新编号，末步以该目标为结果。reshape 省略 reject 沿用原条件，显式 [] 清空。",
        items:{...condition,properties:{...condition.properties,searchWindows:{type:"array",minItems:1,maxItems:flowSlots.length-1,items:{type:"string",enum:flowSlots},description:"非 use 目标才可列出其他已共享的探路窗口。"},use:{type:"array",minItems:1,maxItems:6,items:text},needs:{type:"array",maxItems:6,items:{type:"integer",minimum:1,maximum:taskCap.goals}}}}},
      scout:{type:"string",description:"动态任务缺目标时，用 evolve、version、read 和本轮 scouting.routes 中的 scout 预览展开、切页或返回。"},
      auto:{type:"boolean",enum:[true],description:"最新观察有 evolve.auto 才能用 evolve+version+read+auto:true 预览下一段或恢复建议，不能同时指定 stages。"},
      read:{type:"integer",minimum:1,maximum:taskCap.counter,description:"evolve 用最新观察的 evolve.read；append 为真可直接续接。crosscheck 用补看返回的 read、version、id 加 region（千分比），30 秒内限一次，另耗一次取图。"},
      insertBefore:{type:"string",description:"在 evolve.insertBefore 中选一段，在它之前插入。"},
      replaceFrom:{type:"string",description:"从 evolve.replaceFrom 中选一段，替换该段及后续。keepId 内的段须沿用首段 id，保留已完成成员和原失败条件。"},
      stages:{type:"array",minItems:1,maxItems:taskCap.stages,description:"plan 起草或 evolve 续段。每段写唯一 id 和要同时读到的 goals；可用 use 引用顶层 steps 的编号，否则按目标自动生成。上段核对后才开放下段。",
        items:{type:"object",additionalProperties:false,required:["id","goals"],properties:{id:text,goals:{type:"array",minItems:1,maxItems:6,items:condition},
          ifAll:{type:"array",minItems:1,maxItems:3,items:condition,description:"仅 evolve 择一：2–4 个候选段都给相同顺序的控件，各列用同一对互斥状态 on/off、expand/collapse、select/unselected 或 enabled/disabled。所选条件须持续满足，与 goals 合计至多六项。"},
          use:{type:"array",minItems:1,maxItems:12,items:text},reject:{type:"array",minItems:1,maxItems:6,items:condition}}}},
      ids:{type:"array",minItems:2,maxItems:taskCap.batch,items:text,description:"仅 propose：用 batch.ids 的独立项，或 linkedBatch.ids 的顺序开关（整组双读）。一次本机核对。不可再传 id。"},
      wheel:{type:"string",enum:["wheelUp","wheelDown"],description:"交接后 steer 仅滚动一次，传当前 version、原 id、最新 mark 的 target。"},
      frame:text,region:rectangle,feedback:rectangle,
      patch:{type:"array",minItems:1,maxItems:48,description:"amend 只改控件草稿。compensate 仅用 compensation.preview 的原 id、新 newId。reissue 只用同次共享中明确未发的 id、newId，单独预览。add 带 step；insert 在原 id 前插入 step；replace 替换为 step 并重接下游，均用新号；remove 移除无依赖余项，first 优先独立项；depend 为 id 增加 after；satisfy 按 prerequisites 的 id、condition 和自取 newId 补一个状态条件。",
        items:{type:"object",additionalProperties:false,required:["op"],properties:{id:text,op:{type:"string",enum:["add","insert","replace","remove","depend","first","satisfy","reissue","compensate"]},
          step:stepParameter,after:{type:"array",items:text,minItems:1,maxItems:16},condition:{type:"integer",minimum:1,maximum:6},newId:text}}},
      edits:{type:"array",minItems:1,maxItems:taskCap.goals,description:"仅 retarget，编号均为改动前目标号。add 需 goal，replace 需 number 和 goal，remove/first 需 number。first 仅优先就绪项。",
        items:{type:"object",additionalProperties:false,required:["op"],properties:{op:{type:"string",enum:["add","replace","remove","first"]},
          number:{type:"integer",minimum:1,maximum:taskCap.goals},goal:condition}}},
      changeId:{type:"string",description:"最新预览编号，原 action 采纳。仅已预览的探路可用 pursue + version + explore + changeId 采纳，offer 仍需本机确认。"},
      repairGoal:{type:"integer",minimum:1,maximum:taskCap.goals,description:"仅限最新 observe 返回的 goalDrift 条目，revise 时按原号加一条新状态修订，仍需本机确认。"},
      preferred:{type:"boolean",enum:[true],description:"只给 revise、version、id、preferred:true。须为同次观察中唯一推荐，重读仍一致才修订，不执行。与 route 互斥。"},
      keepCompleted:{type:"boolean"},route:text,standalone:{type:"boolean"},goalSource:{type:"string",enum:["desktop","dom","api"]},reject:{type:"array",items:condition,maxItems:6},
      version:text,id:text,goals:{type:"array",minItems:1,maxItems:taskCap.goals,items:condition},waitMs:{type:"integer",minimum:250,maximum:taskCap.waitMs},target:selector,source:text,steps:{type:"array",minItems:1,maxItems:taskCap.nodes,items:stepParameter}}},
    output:{schema:{type:"object"},render:(_,{image,firstImage,...result})=>[
      {type:"text",text:JSON.stringify(result)},...(firstImage?[firstImage]:[]),...(image?[image]:[])
    ]},
    execute:(args,{agent,signal})=>invoke(args,agent,signal,"task")}
}
