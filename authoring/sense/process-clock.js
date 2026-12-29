import {bounded} from "./structured.js"

// A pipe exists only for an already opened process. Late replies for an expired
// challenge are consumed here, never passed on to a planner or a receipt handler.
export function processClock(agent,workspace,signal,send){
  const local=new AbortController(),life=AbortSignal.any([signal,local.signal])
  const expired=new Set()
  let pending
  const peer={life,async probe(request){
    if(request.agent!==agent||request.workspace!==workspace||pending)throw Error("Clock is not available")
    const stop=AbortSignal.any([request.signal,life])
    const current=pending={id:request.id,...Promise.withResolvers()}
    try{
      return await bounded(stop,()=>{send({kind:"clock-probe",id:request.id});return current.promise})
    }finally{
      if(pending===current)pending=undefined
      if(stop.aborted&&!life.aborted){
        expired.add(current.id)
        if(expired.size>8)expired.delete(expired.values().next().value)
      }
    }
  }}
  return {
    at(owner,root){return !life.aborted&&owner===agent&&root===workspace?peer:null},
    receive(message){
      if(message?.kind!=="clock-reply")return false
      if(expired.delete(message.id))return true
      // Let the common validator reject an unexpected challenge, never silently
      // turn it into a retryable timeout.
      if(!life.aborted&&pending){
        const {kind,...reply}=message
        pending.resolve(reply)
      }
      return true
    },
    close(){local.abort();expired.clear()}
  }
}

export async function clockWorkspace(ctx,agent,signal){
  try{
    const stop=AbortSignal.any([signal,AbortSignal.timeout(650)])
    const address=await bounded(stop,()=>ctx.get("workspaceFiles")?.scopeOf(agent.id,stop))
    if(!stop.aborted&&address?.sessionId===agent.id)return address.workspaceRoot
  }catch{}
  return null
}
