import {isDeepStrictEqual as equal} from "node:util"

// Recheck a fresh service binding on both sides of every document read. Never
// synthesize a changed owner, a witness or a new approval for an unavailable file.
export async function recoverDocument(guard,job,{identify,read,resolve}){
  let fault=null
  const interrupt=reason=>{fault=reason;throw Error("Unconfirmed document")}
  const binding=async signal=>{
    signal.throwIfAborted()
    const b=await identify({signal})
    if(!b||b.instance!==job.tables.target.binding.instance)return interrupt("identity-unresolved")
    if(b.owner!==job.owner)return interrupt("owner-changed")
    if(!Number.isSafeInteger(b.revision)||b.revision<0)return interrupt("revision-changed")
    return {instance:b.instance,owner:b.owner,revision:b.revision}
  }
  const adapter={
    async read({signal}){
      const start=await binding(signal)
      const tables=await read({...start,signal})
      if(!equal(start,await binding(signal))||tables?.target?.revision!==start.revision)
        return interrupt("revision-changed")
      return {owner:start.owner,tables}
    },
    resolve
  }
  const result=await guard.recover({...job,adapter})
  if(fault&&result.status==="pending"&&result.reason==="unavailable")return {...result,reason:fault}
  return result
}
