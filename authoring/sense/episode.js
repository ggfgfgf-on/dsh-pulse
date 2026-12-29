import {randomUUID} from "node:crypto"
import {compare} from "../task-world.js"
import {inspectChanges} from "../task-changes.js"
import {assessContract} from "../task-outcome.js"
import {measure} from "../task-pilot.js"

// The application, microphone, mix and desktop grant may originate from different
// windows. Timing narrows the interval but never proves a common actor.
export function episode(report){
  const sounds=report.events,history=report.audioHistory
  if(!sounds||!history)return null
  const uncertain=report.status!=="observed"||!history.coverage?.complete||history.quality?.signal!=="usable"||
    !sounds.complete||!!sounds.dropped||!!sounds.omitted||report.rejected>0||!!report.missing?.length||!!report.interpretationWithheld
  const labels={app:"application-output",mic:"microphone",mix:"mixed-output"}
  const list=sounds.bursts.map((row,i)=>{
    const links=row.related.filter(x=>["before-sound","after-sound"].includes(x.order))
    const unclear=row.related.some(x=>!["before-sound","after-sound"].includes(x.order))
    const kind=uncertain?"unknown":row.character==="varying-voiced"?"voice-like":
      row.stableTone?"tone-like":row.character==="impulse"?"transient":"irregular"
    return {number:i+1,startMs:row.startMs,endMs:row.endMs,kind,group:uncertain?null:row.acousticGroup,
      relations:uncertain?[]:links.map(x=>({channel:x.kind,order:x.order,range:x.offsetRangeMs})),
      ambiguous:uncertain||unclear}
  })
  return {source:labels[sounds.origin]??"unknown",usable:!uncertain,intervals:list,
    confirmedOrder:list.reduce((a,r)=>a+r.relations.length,0),ambiguous:list.filter(r=>r.ambiguous).length,
    groups:new Set(list.map(r=>r.group).filter(Boolean)).size,historical:true,causal:false,identityVerified:false,
    command:false,authorized:false,actionable:false}
}

export async function relate(board,args,ctx,signal,current){
  const channel=ctx.session.scene,lease=channel.link,epoch=board.epoch,version=board.version
  if(!lease||channel.canvas||board.proposal||board.changePaused||board.waiting()||board.channel||board.hasRetired()||
     Math.min(channel.remainingReads,board.readLimit-board.reads)<2||channel.remaining<args.durationMs+2000)
    throw Error("需已共享控件、单独授予的同期声音与画面来源，以及两次控件读取余量。请先处理未决项。")
  const active=()=>{
    signal.throwIfAborted()
    if(!current()||board.epoch!==epoch||board.version!==version||channel.link!==lease||board.waiting())throw Error("任务或共享变化，未保留对照。")
  }
  board.episode=null;board.fresh=null;board.routes=[]
  const read=async()=>{
    active();const start=performance.now();board.reads++
    const scene=await channel.read(signal);await ctx.verify();active()
    if(scene.binding!==lease||scene.canvas||scene.hold)throw Error("现场忙碌或授权已变，不能对照。")
    measure(board,scene,start,channel)
    const {previous,delta}=compare(board.previous.get("desktop"),scene)
    inspectChanges(board,scene,delta,previous);board.previous.set("desktop",previous)
    return scene
  }
  const first=await read()
  if(first.changes?.block)return {reason:"check-feedback",next:"observe",dispatched:false,authorized:false}
  const before=performance.now()
  const sample=await ctx.sample({action:"sample",source:args.source,channels:["audio","vision"],mode:"window",durationMs:args.durationMs},signal)
  active();const end=performance.now()
  const last=await read(),clip=sample.episode
  const delta=compare(compare(null,first).previous,last).delta
  const stable=first.stamp===last.stamp&&!last.changes?.block
  const eligible=stable&&clip?.usable&&sample.source===args.source&&sample.clock==="monotonic-ms"&&
    sample.binding!==undefined&&ctx.session.bus?.epoch===sample.epoch
  const objective=scene=>board.objective?.binding===lease?assessContract(scene,board.objective,new Map(board.objective.pins),board.reads).verdict:null
  const result={version:version??null,before:objective(first),after:objective(last),controlsStable:stable,
    controls:{added:delta.added.length,removed:delta.removed.length,changed:delta.changed.length,moved:delta.moved.length},
    episode:clip??null,spanMs:Math.ceil(end-before),sameWindowVerified:false,sameInstant:false,authorized:false,
    actionable:false,dispatched:false,businessConfirmed:false,next:eligible?"inspect-episode":"observe"}
  if(eligible&&channel.advisor?.episodes){
    const id=randomUUID(),until=Math.min(board.until,performance.now()+Math.min(15000,channel.remaining))
    board.episode={id,lease,stamp:last.stamp,read:board.reads,epoch,version,preview:sample.epoch,clip,until}
    const cleanup=setTimeout(()=>{if(board.episode?.id===id)board.episode=null},Math.max(1,Math.ceil(until-performance.now())));cleanup.unref?.()
    result.episodeId=id;result.expiresMs=Math.max(0,Math.floor(until-performance.now()))
  }
  return result
}
