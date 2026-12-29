import {createHash,randomUUID} from "node:crypto"
import {setTimeout as sleep} from "node:timers/promises"
import {SemanticPair,propose} from "../field.js"

const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex")
const reject=(reason,previous)=>({status:"abstain",reason,mode:"advice",authorized:false,verified:false,
  requiresFreshReview:true,replanned:!!previous,steps:[],next:"请重新核对目标与来源；换实例、换应用或核验过期后从新任务开始。"})

// A continuation only identifies the last proposal. It grants no read or write.
// Keep digests and a revision, never labels, coordinates, examples or approval.
export class LivePlans {
  #latest=new WeakMap()
  revoke(agent){this.#latest.delete(agent)}
  close(){this.#latest=new WeakMap()}
  async read(agent,args,feed,signal){
    const {target,input,continueFrom}=args
    if(!feed.readOnce?.semantic||!feed.collect)throw Error("实时建议只接受已授权的结构与文字来源。")
    const previous=this.#latest.get(agent);this.revoke(agent)
    if(continueFrom&&(!previous||previous.id!==continueFrom||performance.now()>=previous.until))return reject("expired-plan",true)
    const pair=new SemanticPair(target),stop=AbortSignal.any([signal,AbortSignal.timeout(1200)])
    const before=await feed.readOnce(stop),firstExpires=feed.readOnce.validUntil()
    const initial=pair.read(before)
    if(initial.reason!=="need-second-read")return reject(initial.reason,continueFrom)
    await sleep(80,null,{signal:stop})
    const after=await feed.readOnce(stop),secondExpires=feed.readOnce.validUntil()
    stop.throwIfAborted()
    const row=pair.read(after)
    if(row.status!=="candidate")return reject(row.reason,continueFrom)
    if(before.values.structure.revision!==row.revision)return reject("changing-snapshot",continueFrom)
    const {key,instance,role,state,revision}=row
    const binding=digest([after.values.structure.sourceId,feed.readOnce.liveBinding,key,instance,role])
    if(continueFrom&&(previous.binding!==binding||revision<=previous.revision||performance.now()>=previous.until))return reject("stale-or-replaced",true)
    const proposal=propose({action:"plan",input:{...input,current:{key,instance,role,state,revision}}})
    stop.throwIfAborted()
    if(performance.now()>=Math.min(firstExpires,secondExpires,feed.expires))return reject("expired-observation",continueFrom)
    const context={...proposal,observedRevision:revision,replanned:!!continueFrom,observations:2}
    if(proposal.status!=="candidate")return context
    const id=randomUUID()
    this.#latest.set(agent,{id,binding,revision,until:performance.now()+60000})
    return {...context,continuation:id}
  }
}
