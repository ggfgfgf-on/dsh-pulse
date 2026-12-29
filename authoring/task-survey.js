import {setTimeout as delay} from "node:timers/promises"
import {randomUUID,createHash} from "node:crypto"
import {compare} from "./task-world.js"
import {sampleCost} from "./task-metrics.js"
import {inspectChanges} from "./task-changes.js"
import {selectedPeer} from "./task-strategy.js"

const fold=s=>(s??"").normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ")
function terms(value){
  const out=new Set()
  for(const word of value.match(/[\p{Script=Han}]+|[\p{L}\p{N}]+/gu)??[]){
    if(/\p{Script=Han}/u.test(word)&&word.length>1){
      for(let i=1;i<word.length;i++)out.add(word.slice(i-1,i+1))
    }else out.add(word)
  }
  return out
}

export function returnable(scene,item){
  if(!item?.enabled||!item.stable)return false
  if(item.op==="branch")return item.state==="collapse"
  return item.op==="tab"&&item.state==="unselected"&&!!selectedPeer(scene,item)
}

// Sorting is for discovery only. A match is never an identity or a proposed action.
function directory(scene,slots,query){
  const text=fold(query),wanted=terms(text),windows=new Map(),names=new Map(),matches=[],alerts=[]
  for(const x of scene.items){
    if(x.feedback==="alert")alerts.push(x.key)
    if(slots&&!slots.includes(x.slot))continue
    let info=windows.get(x.slot)
    if(!info){info={slot:x.slot,count:0,stable:0,entrances:0,roles:{},matches:0};windows.set(x.slot,info)}
    const entrance=returnable(scene,x),label=fold(x.label),group=fold(x.group),id=x.slot+":"+label
    names.set(id,(names.get(id)??0)+1)
    info.count++;if(x.stable)info.stable++;if(entrance)info.entrances++
    info.roles[x.op]=(info.roles[x.op]??0)+1
    const words=terms(label+" "+group),common=[...words].filter(t=>wanted.has(t)).length
    const exact=!!text&&text===label
    const rank=!text?0:exact?1000:label&&text.includes(label)?800:label.includes(text)?600:
      group&&(text.includes(group)||group.includes(text))?400:common?200*common/Math.max(words.size,wanted.size):0
    if(text&&!rank&&!entrance)continue
    if(rank)info.matches++
    matches.push({id,rank,entry:{key:x.key,slot:x.slot,label:x.label,group:x.group,role:x.op,state:x.state,
      enabled:x.enabled,stable:x.stable,entrance,match:!text?"catalog":exact?"exact":rank?"related":"entrance-only",
      ...(x.stable?{ref:x.ref}:{}),...(x.feedback?{feedback:x.feedback}:{})}})
  }
  if(slots?.some(s=>!windows.has(s)))throw Error("所选窗口未共享或当前没有可读对象。")
  matches.sort((a,b)=>b.rank-a.rank||Number(b.entry.entrance)-Number(a.entry.entrance)||a.entry.key.localeCompare(b.entry.key,"en"))
  return {windows:[...windows.values()],alerts,items:matches.map(m=>({...m.entry,sameName:names.get(m.id)}))}
}

export async function survey(board,channel,args,verify,signal,current){
  const lease=channel.link,version=board.version,epoch=board.epoch,clock=()=>performance.now()
  if(!lease||channel.canvas||board.waiting()||board.channel||board.hasRetired()||
     board.proposal?.lease===lease&&clock()<board.proposal.until||channel.remainingReads<1)
    throw Error("请先核对未决操作或草稿，使用当前控件共享和足够的读取次数。")
  const signature=createHash("sha256").update(JSON.stringify([args.query??"",[...args.focusSlots??[]].sort()])).digest("hex")
  const page=args.cursor?board.directory:null
  if(args.cursor&&(!page||page.id!==args.cursor||page.signature!==signature||page.lease!==lease||page.version!==version||
     page.epoch!==epoch||page.read!==board.reads||clock()>=page.until))throw Error("目录已失效，请去掉 cursor 从当前现场重新查找。")
  const started=clock()
  board.directory=null;board.routes=[];board.fresh=null;board.reads++
  const scene=await channel.read(signal);await verify();signal.throwIfAborted()
  if(!current()||channel.link!==lease||scene.binding!==lease||scene.canvas||scene.hold||board.epoch!==epoch||version!==board.version||board.waiting())
    throw Error("现场或任务已变化，目录作废。")
  const {delta,previous}=compare(board.previous.get("desktop"),scene)
  inspectChanges(board,scene,delta,previous);board.previous.set("desktop",previous)
  const base={version:version??null,read:board.reads,extraVisibleText:scene.textIncluded,untrusted:true,authorized:false,dispatched:false,remainingReads:channel.remainingReads}
  if(page&&(page.stamp!==scene.stamp||clock()>=page.until))return {...base,reason:"directory-changed",next:"survey"}
  const {items,windows,alerts}=directory(scene,args.focusSlots,args.query)
  board.metrics.surveys++;sampleCost(board.metrics,"survey",clock()-started)
  const start=page?.offset??0,entries=items.slice(start,start+24),offset=start+entries.length
  if(offset<items.length){
    board.directory={id:randomUUID(),signature,stamp:scene.stamp,offset,lease,epoch,version,read:board.reads,until:clock()+Math.min(channel.remaining,60000)}
  }
  const changes={baseline:delta.reset,added:delta.added.length,removed:delta.removed.length,
    changed:delta.changed.length,renumbered:delta.moved.length}
  return {...base,windows,changes,total:items.length,offset:start,entries,alertCount:alerts.length,alerts:alerts.slice(0,24),
    warning:scene.changes?.block?.reason??null,more:offset<items.length,cursor:board.directory?.id??null,
    hint:"仅查找。相关名称、同名数和导航入口不能代替身份。继续翻页请保留原参数；提议操作前重新 observe。"}
}

// One grant, two readings, no stable aliases manufactured from page order.
export async function webDirectory(board,args,context,signal,current){
  const {agent,workspace,feeds,verify}=context,epoch=board.epoch,version=board.version
  const start=performance.now()
  if(board.channel||board.waiting()||board.hasRetired()||board.proposal||board.changePaused)
    throw Error("请先完成待核对的操作或处理草稿。")
  if(!feeds.list(agent,workspace).some(s=>s.source===args.source&&s.label==="Pulse dom · structure+text"))
    throw Error("请先用 /pulse listen dom text 授权当前受控网页，再用本轮来源号。")
  const spec={action:"sample",source:args.source,channels:["structure","text"],mode:"window",durationMs:2000}
  const bounded=AbortSignal.any([signal,AbortSignal.timeout(spec.durationMs)])
  board.fresh=null;board.routes=[];board.reads++
  const check=async stop=>{
    await verify();stop.throwIfAborted()
    if(!current()||version!==board.version||epoch!==board.epoch||board.waiting())throw Error("现场或任务已变，未采用网页目录。")
  }
  const result=await feeds.use(agent,workspace,spec,bounded,async(feed,stop)=>{
    if(!feed.readOnce?.directory)throw Error("授权不含网页目录。")
    const a=await feed.readOnce.directory(stop),until=feed.readOnce.validUntil()
    await delay(80,undefined,{signal:stop})
    const b=await feed.readOnce.directory(stop)
    await check(stop)
    if(performance.now()>=Math.min(until,feed.readOnce.validUntil(),feed.expires)||
       JSON.stringify(a.values)!==JSON.stringify(b.values))return {reason:"page-unstable",entries:[],next:"renew-source"}
    const {structure,text}=b.values,labels=new Map(text.map(t=>[t.key,t.label]))
    const items=structure.items.map((x,i)=>({key:String(i+1),label:labels.get(x.key)??"",role:x.role,
      state:x.state,box:x.box,enabled:!["disabled","busy","hidden"].includes(x.state)}))
    const names=new Map(),q=fold(args.query),wanted=terms(q),choices=[]
    for(const x of items){
      const label=fold(x.label),common=[...terms(label)].filter(w=>wanted.has(w)).length
      names.set(label,1+(names.get(label)??0))
      const score=!q?0:label===q?1000:label&&q.includes(label)?800:label.includes(q)?600:common?common:0
      if(!q||score||["alert","alertdialog","status"].includes(x.role))choices.push({x,score})
    }
    choices.sort((a,b)=>b.score-a.score)
    const entries=choices.slice(0,32).map(({x,score})=>({...x,match:!q?"catalog":score===1000?"exact":score?"related":"feedback",
      sameName:x.label?names.get(fold(x.label)):null,stable:false}))
    return {entries,visible:items.length,matched:choices.length,truncated:structure.truncated||entries.length<choices.length,
      hint:"仅当次可见网页，框为视口千分坐标；同名数只计已读范围。没有可执行引用，不能用作业务回执。"}
  })
  await check(bounded);board.metrics.surveys++;sampleCost(board.metrics,"survey",performance.now()-start)
  return {...result,version:version??null,read:board.reads,source:"dom",untrusted:true,authorized:false,actionable:false,dispatched:false}
}
