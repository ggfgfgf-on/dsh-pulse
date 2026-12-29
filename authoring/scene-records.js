import {z} from "zod"
import {randomUUID} from "node:crypto"
import {checkOwner} from "./motion-journal.js"
import {instanceRow,instanceSample,sameBinding,sameOwner,sameItem,overlaps} from "./identity-memory.js"
import {now} from "./sense/native.js"
import {maxSceneFrames} from "./visual-scene.js"

const alias=z.string().regex(/^[a-zA-Z\u4e00-\u9fff][a-zA-Z0-9_\u4e00-\u9fff-]{0,15}$/)
const record=instanceRow.omit({box:true}).extend({name:alias})
const expected=z.array(record).min(2).max(8)
const evidence=instanceSample.extend({challenge:z.string().uuid(),ordinal:z.number().int().positive().max(maxSceneFrames)})
const distinct=items=>new Set(items.map(v=>v.key)).size===items.length&&new Set(items.map(v=>JSON.stringify([v.container,v.instance]))).size===items.length

// A record may veto a visual candidate. It cannot add a region or replace a lost track.
export class SceneRecords {
  #reader;#expected;#owner;#binding;#source;#origin;#signal;#latest;#ended=false;#clock
  constructor(reader,ticket,owner,names,clock=now){
    this.#owner=checkOwner(reader,owner,ticket)
    this.#binding=instanceSample.shape.binding.parse(reader.binding)
    this.#expected=expected.parse(reader.sceneTargets)
    if(typeof reader.sceneAt!=="function"||this.#expected.length!==names.length||!distinct(this.#expected)||
        new Set(names).size!==names.length||this.#expected.some((r,i)=>r.name!==names[i]))throw Error("场景记录和对象名不匹配。")
    this.#reader=reader;this.#source=ticket.source;this.#origin=ticket.origin;this.#clock=clock
    this.#signal=ticket.readerLife.signal
    this.counts={matched:0,missing:0,ambiguous:0,stale:0,changed:0,unavailable:0}
  }
  #check(targets,frame){
    const r=this.#reader,{ordinal,acquired,ready}=frame
    if(this.#ended||!r||r.lifetime.aborted||this.#signal.aborted)return "unavailable"
    if(!Number.isFinite(acquired)||!Number.isFinite(ready)||acquired<this.#origin||ready<acquired||
        this.#clock()-acquired>=120)return "stale"
    const challenge=randomUUID()
    const raw=r.sceneAt({source:this.#source,origin:this.#origin,ordinal,stamp:acquired,through:ready,challenge,signal:this.#signal})
    if(typeof raw?.then==="function"){Promise.resolve(raw).catch(()=>{});return "missing"}
    const parsed=evidence.safeParse(raw)
    if(!parsed.success)return "missing"
    const v=parsed.data,at=this.#clock(),last=this.#latest
    if(v.source!==this.#source||v.origin!==this.#origin||!sameOwner(v.owner,this.#owner)||!sameBinding(v.binding,this.#binding))return "unavailable"
    if(v.challenge!==challenge||v.ordinal!==ordinal||v.stamp<this.#origin||v.stamp>acquired||v.through<ready||v.through>at+3||
        at<acquired||at-acquired>=120||last&&(ordinal<=last.ordinal||v.stamp<last.stamp||v.through<last.through||v.revision<last.revision))return "stale"
    if(!distinct(v.items))return "ambiguous"
    const linked=this.#expected.map(a=>v.items.find(b=>b.key===a.key))
    if(linked.some((item,i)=>item&&!sameItem(this.#expected[i],item)))return "changed"
    if(linked.some(item=>!item))return "missing"
    this.#latest={ordinal,stamp:v.stamp,through:v.through,revision:v.revision}
    if(targets.length!==linked.length||targets.some((t,i)=>t.slot!==i+1||!t.region||t.state!=="candidate"))return "missing"
    for(const [i,t]of targets.entries()){
      const hits=v.items.filter(item=>overlaps(item.box,t.region))
      if(hits.length>1)return "ambiguous"
      if(hits[0]!==linked[i])return "missing"
    }
    return "matched"
  }
  assess(targets,frame){
    let status
    try{status=this.#check(targets,frame)}catch{status="missing"}
    if(this.#ended||this.#reader?.lifetime.aborted||this.#signal.aborted)status="unavailable"
    this.counts[status]++
    if(status==="unavailable"||status==="changed")this.close()
    return status
  }
  report(current){return {required:true,current:current??null,...this.counts}}
  close(){this.#ended=true;this.#reader=null;this.#expected=null;this.#latest=null;this.#binding=null;this.#owner=null;this.#source=null}
}
