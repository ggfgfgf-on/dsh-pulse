import {eventProbe,probeEvent} from "./time-events.js"
import {z} from "zod"

// Offline only. An omitted frame breaks continuity; it never adds to dwell time.
export const eventPreview=eventProbe.extend({stress:z.literal("dropOne").optional()})

export function previewEvents({stress,...input}){
  if(!stress)return probeEvent(input)
  const frames=input.frames
  if(!frames||frames.length<2||frames.length>48)throw Error("单帧压力试跑需要 2–48 帧合成点。")
  const baseline=probeEvent(input),fewer=[],moved=[],more=[]
  for(let i=0;i<frames.length;i++){
    const reduced=frames.filter((_,j)=>j!==i)
    if(i<reduced.length)reduced[i]={...reduced[i],gap:true}
    const other=probeEvent({...input,frames:reduced}).ordinals.map(n=>n>i?n+1:n)
    const dest=other.length<baseline.ordinals.length?fewer:other.length>baseline.ordinals.length?more:moved
    if(other.length!==baseline.ordinals.length||other.some((v,k)=>v!==baseline.ordinals[k]))dest.push(i+1)
  }
  return {...baseline,stress:{kind:stress,cases:frames.length,unchanged:frames.length-fewer.length-more.length-moved.length,
    fewer,more,moved,notice:"序号从 1 起。每次移除一帧，比较提醒次数和原始序号。仅为当前输入的敏感性，不判定真实业务对错。"}}
}
