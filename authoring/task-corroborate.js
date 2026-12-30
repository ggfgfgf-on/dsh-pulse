import {taskCap} from "./task-capacity.js"
import {structuredScene,readStructured,compare,locate} from "./task-world.js"
import {assess,assessContract} from "./task-outcome.js"
import {inspectChanges} from "./task-changes.js"

export function checkOther(args,{agent,workspace,feeds}){
  if([...args.goals,...args.reject??[]].some(g=>g.target.slot||g.target.group||g.target.role==="canvas"))
    throw Error("另一来源的条件使用其自身的标签、角色和状态，不带桌面窗口或分组。")
  if(args.attest&&(args.goals.length!==1||!feeds.list(agent,workspace).some(s=>s.source===args.source&&s.practice)))
    throw Error("attest 需要一个 API 条件以及支持独立读取记录的 text history 授权。")
}

// Only compare overlapping fresh observations. A source that reads the same
// underlying system is not necessarily an independent transaction receipt.
export async function corroborate(board,channel,args,context,validate,signal,series=null){
  const {agent,workspace,feeds}=context,seed=series?.seed??board.fresh,o=board.objective
  const node=args.id&&board.nodes.get(args.id),step=node?.step
  const plan=args.id?null:o
  if((series?seed.lease!==channel.link||seed.version!==board.version||seed.epoch!==board.epoch||performance.now()>=seed.until:!board.currentRead(channel))||channel.canvas||board.channel||board.changePaused||board.waiting()||board.hasRetired()||
     board.lastHold||channel.remainingReads<1||board.reads>board.readLimit-2||board.stopReason&&board.stopReason!=="already-at-goal")
    throw Error("先在原控件共享中 observe，处理未决、变更或告警后再跨来源核对。")
  if(args.id?(!step?.expect||node.boundLease!==channel.link||!node.attempt||node.omitted||
      !["postcondition","user-confirmed"].includes(node.status)):(!plan||plan.source!=="desktop"||plan.binding!==channel.link))
    throw Error("使用原桌面最终目标，或一个已核对且有 expect 的原操作 id。")
  if(!series)checkOther(args,context)
  const epoch=board.epoch,start=performance.now(),span={},windows=channel.windows
  const bounded=AbortSignal.any([signal,AbortSignal.timeout(4500)])
  board.fresh=null;board.routes=[];board.reads+=2;board.joint=null
  const read=board.reads
  const capture=async(key,run)=>{
    const from=performance.now();const value=await run();span[key]={from,to:performance.now()};return value
  }
  const responses=await Promise.allSettled([capture("controls",()=>channel.read(bounded)),
    capture("external",()=>series?readStructured(series.feed,bounded,args.attest?args.goals[0].target:null):
      structuredScene(feeds,agent,workspace,args.source,bounded,args.attest?args.goals[0].target:null))])
  await validate();bounded.throwIfAborted()
  if(!channel.available||channel.link!==seed.lease||channel.windows!==windows||board.epoch!==epoch||board.version!==args.version||
    board.reads!==read||board.waiting()||board.changePaused||board.channel||board.bridge||
    (node&&(board.nodes.get(args.id)!==node||node.boundLease!==channel.link))||board.objective!==o)
    throw Error("原任务、窗口组合或共享已更换，未采用对照。")
  for(const r of responses)if(r.status==="rejected")throw r.reason
  const [controls,other]=responses.map(r=>r.value),end=performance.now()
  if(controls.binding!==seed.lease||!["api","dom"].includes(other.kind)||controls.canvas||controls.hold||
    end>=other.until||end>=seed.until||end-start>2500)throw Error("对照读数范围不一致、已过期或有未决操作。请重新观察。")
  const prior=board.previous.get(other.kind)
  if(prior?.binding===other.binding&&other.revision<prior.revision)throw Error("来源版本倒退，未采用对照。")
  if(series?.source&&(series.source!==other.binding||series.kind!==other.kind))throw Error("联合核验来源已更换。")
  if(args.attest&&(!other.proof||series?.receipts.has(other.proof.number)))throw Error("缺少本轮独立读取记录。")
  const side={changes:null,submission:null,nodes:board.nodes,incidents:[],reads:board.reads,waiting:()=>null}
  for(const scene of [controls,other]){
    const last=board.previous.get(scene.kind),{delta,previous}=compare(last,scene)
    inspectChanges(scene===controls?board:side,scene,delta,previous)
    board.previous.set(scene.kind,previous)
  }
  const local=plan?assessContract(controls,plan,series?.localPins??new Map(plan.pins),board.reads):
    assess(controls,[step.expect,...step.also??[]],[...step.reject??[],...(o?.source==="desktop"?o.reject:[])],new Map(node.pins),board.reads)
  if(series){
    series.source=other.binding;series.kind=other.kind
    if(args.attest)series.receipts.add(other.proof.number)
  }
  const remote=assess(other,args.goals,args.reject??[],series?.remotePins??new Map(),board.reads)
  const a=span.controls,b=span.external,overlap=Math.min(a.to,b.to)-Math.max(a.from,b.from)
  const refs=remote.results.map(x=>x.ref).filter(Boolean)
  const repeated=new Set(refs).size!==refs.length
  const conflict=local.verdict==="rejected"||remote.verdict==="rejected"
  const uncertain=!!(controls.changes?.block||other.changes?.block)||overlap<=0||controls.stamp!==seed.stamp||repeated||[local,remote].some(v=>v.verdict==="uncertain")
  const verdict=conflict?"veto":uncertain?"uncertain":local.verdict==="met"&&remote.verdict==="met"?"consistent":
    local.verdict===remote.verdict?"waiting":"divergent"
  const timing={spanMs:Math.ceil(end-start),overlapMs:Math.max(0,Math.floor(overlap)),finishSkewMs:Math.ceil(Math.abs(a.to-b.to))}
  const joint={id:args.id??null,read:board.reads,verdict,timing,source:other.kind,version:board.version,historical:true,
    ...(other.changes?.block?{externalHold:other.changes.block.reason}:{})}
  if(!series)board.joint=joint
  if(!series)channel.report(controls,{verdict:"watch-ended",scope:"watch",watchNote:"控件与另一来源："+
    ({consistent:"均满足所列条件",veto:"发现拒绝条件",uncertain:"未能对齐",divergent:"结果有分歧",waiting:"均有未满足项"})[verdict]+"。未操作，不代表业务成功。"})
  if(series)series.controls=controls
  return {...joint,controls:local,external:remote,...(other.proof?{readReceipt:other.proof}:{}),operation:node?.attempt??null,untrusted:true,authorized:false,
    simultaneous:false,dispatched:false,businessConfirmed:false,causal:false,next:verdict==="consistent"?"verify-original":"inspect-before-retry"}
}

const inverse={on:"off",off:"on",expand:"collapse",collapse:"expand"}
export function captureInverse(board,node,scene,ref){
  board.inverse=null
  const s=node.step,x=scene.items.find(i=>i.ref===ref)
  if(!x?.stable||!x.enabled||!x.slot||s.stage||board.objective||s.when?.length||s.via?.length||node.exploration||node.correction||
    !["on","off","expand","collapse","set"].includes(s.do))return
  const value=s.do==="set"?x.state.match(/^set (-?[0-9]{1,9}(?:[.][0-9]{1,6})?)$/)?.[1]:null
  if(s.do==="set"?!value||Number(value)===Number(s.value):x.state!==inverse[s.do])return
  board.inverse={id:s.id,ref,grant:scene.binding,version:board.version,before:x.state,value,expected:s.do==="set"?"set "+s.value:s.do}
}

// A compensation is a new guarded amendment. Never undo an uncertain dispatch,
// erase an earlier receipt, restore text, or infer a reversal of external effects.
export function compensation(board,scene,done,newId){
  const a=board.inverse,n=a&&board.nodes.get(a.id)
  if(!n||a.version!==board.version||a.grant!==scene.binding||a.request!==n.attempt||!a.request||board.offers!==a.offer||
    !["matched","postcondition"].includes(n.status)||scene.hold||scene.changes?.block||board.waiting()||board.stopReason||n.amendment?.op==="compensate"||
    board.nodes.size+board.archive.length>=taskCap.nodes||board.offers>=board.offerLimit||Math.min(scene.remainingReads,board.readLimit-board.reads)<(newId?3:5)||
    [...board.nodes.values()].some(v=>!done.has(v.status)||v.step.stage||v.redacted))return {}
  const x=locate(scene,n.step.target,a.ref).item
  if(!x?.enabled||x.state!==a.expected||x.ref!==a.ref)return {}
  const target={slot:x.slot,role:x.op,label:x.label,ref:x.ref},id=newId??"restore_"+board.reads
  if(board.nodes.has(id)||board.retired.has(id))return {}
  const step={id,do:a.value?"set":a.before,target,after:[a.id],when:[{target,state:a.expected}],
    expect:{target,state:a.before},settle:2,...(a.value?{value:a.value}:{}),...(n.step.reject?{reject:n.step.reject}:{})}
  if(newId)return {step}
  return {compensation:{forStep:a.id,operation:a.request,preview:{action:"amend",version:board.version,patch:[{op:"compensate",id:a.id,newId:id}]},
    restores:"control-only",dispatched:false,requiresReview:true}}
}
