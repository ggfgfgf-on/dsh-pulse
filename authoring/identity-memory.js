import {z} from "zod"
import {checkOwner} from "./motion-journal.js"

const token=z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/).refine(v=>!v.startsWith("local:"))
const count=z.number().int().nonnegative().safe(),coord=count.max(1000)
const binding=z.strictObject({instance:token,version:token,context:token})
const row=z.strictObject({key:token,instance:token,container:token,generation:count,
  box:z.tuple([coord,coord,coord,coord]).refine(([l,t,r,b])=>l<r&&t<b)})
const owner=z.strictObject({pid:z.number().int().positive(),birth:token,window:z.string().regex(/^[1-9][0-9]{0,19}$/)})
const sample=z.strictObject({owner,binding,source:z.string().uuid(),origin:z.number().finite(),
  stamp:z.number().finite(),through:z.number().finite(),revision:count,complete:z.literal(true),items:z.array(row).max(32)})
const sameBinding=(a,b)=>a.instance===b.instance&&a.context===b.context&&a.version===b.version
const sameOwner=(a,b)=>a.pid===b.pid&&a.birth===b.birth&&a.window===b.window
const sameItem=(a,b)=>a.key===b.key&&a.instance===b.instance&&a.container===b.container&&a.generation===b.generation
function overlaps([a,b,c,d],[x,y,r,s]){
  const area=Math.max(0,Math.min(c,r)-Math.max(a,x))*Math.max(0,Math.min(d,s)-Math.max(b,y))
  return area/((c-a)*(d-b)+(r-x)*(s-y)-area)>=.45
}
export const motionStatus=z.enum(["start","hold","move","jump","none"])
export const instanceStatus=z.enum(["idle","bound","same","changed","unknown","ambiguous"])
export function validMotion(mode,stage,quality,travel){
  if(!mode)return travel===undefined
  if(!stage)return travel==="none"||travel==="jump"&&quality==="ok"
  return travel==="start"||travel==="hold"||travel==="move"
}

// Only the operator can name a registered adapter. It supplies a synchronous, already-published snapshot.
export class InstanceCheck {
  constructor(reader,ticket,actual){
    this.owner=checkOwner(reader,actual,ticket)
    this.binding=binding.parse(reader.binding)
    this.reader=reader;this.source=ticket.source;this.origin=ticket.origin
    this.signal=ticket.readerLife?.signal??reader.lifetime
    this.currentBox=null;this.start=null;this.latest=null
  }
  clear(){this.start=null;this.currentBox=null}
  read(frame,clock){
    const at=Math.min(frame.acquired,frame.stamp),r=this.reader
    if(!r||r.lifetime.aborted||this.signal.aborted||clock-at>40||clock<Math.max(frame.acquired,frame.stamp))return "unknown"
    if(frame.stage){
      const region=z.tuple([coord,coord,coord,coord]).safeParse(frame.hitBox)
      if(!region.success||region.data[0]>=region.data[2]||region.data[1]>=region.data[3])return "unknown"
      this.currentBox=region.data
    }
    if(!this.currentBox)return "unknown"
    let raw
    try{
      raw=r.associationAt({source:this.source,origin:this.origin,stamp:at,through:Math.max(frame.acquired,frame.stamp),signal:this.signal})
      if(typeof raw?.then==="function"){Promise.resolve(raw).catch(()=>{});return "unknown"}
      const parsed=sample.safeParse(raw);if(!parsed.success||r.lifetime.aborted||this.signal.aborted)return "unknown"
      const v=parsed.data
      if(v.source!==this.source||v.origin!==this.origin||!sameOwner(v.owner,this.owner)||!sameBinding(v.binding,this.binding)||
        v.stamp<this.origin||v.stamp>at||v.through<Math.max(frame.acquired,frame.stamp)||v.through>clock+3||clock-v.through>40)return "unknown"
      const last=this.latest
      if(last&&(v.stamp<last.stamp||v.revision<last.revision||v.revision===last.revision&&v.stamp!==last.stamp))return "unknown"
      const hits=v.items.filter(q=>overlaps(q.box,this.currentBox))
      if(hits.length>1||new Set(v.items.map(q=>q.key)).size!==v.items.length)return "ambiguous"
      if(!hits.length)return "unknown"
      const item=hits[0]
      if(last&&last.revision===v.revision&&!sameItem(last.item,item))return "unknown"
      this.latest={stamp:v.stamp,revision:v.revision,item}
      if(!this.start){this.start=item;return "bound"}
      return sameItem(this.start,item)?"same":"changed"
    }catch{return "unknown"}
  }
  close(){this.clear();this.latest=null;this.reader=null}
}

export class Association {
  constructor(mode){
    this.mode=mode;this.counts={bound:0,changed:0,unknown:0,ambiguous:0,moved:0,jumps:0,corroborated:0,visualOnly:0};this.last="idle"
  }
  assess(gate,stage,travel,evidence){
    const needs=gate.level>0||gate.armed&&stage===1
    if(travel==="jump")this.counts.jumps++
    if(travel==="move")this.counts.moved++
    if(this.mode==="motion"){
      if(evidence!==undefined)throw Error("纯视觉路径不接受应用证据。")
      this.last=travel==="jump"?"jump":"visual";return false
    }
    if(!needs){this.last="idle";return false}
    const valid=evidence===(gate.level?"same":"bound")
    const code=valid?evidence:evidence==="changed"||evidence==="ambiguous"?evidence:"unknown"
    this.last=code;if(code!=="same")this.counts[code]++
    return !valid
  }
  fired(){if(this.mode==="record")this.counts.corroborated++;else this.counts.visualOnly++}
  report(){return {mode:this.mode,...this.counts,last:this.last}}
}

// The scene gate validates the same owner, binding and business record as stage rules.
export {row as instanceRow,sample as instanceSample,sameBinding,sameOwner,sameItem,overlaps}
