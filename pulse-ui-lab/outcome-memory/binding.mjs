import {createHash} from "node:crypto"

// Synthetic routing IDs are independent of scenario and disposition. The viewer
// encodes the stable slot; the surrounding replay session fixes the generation.
export function binding(name,group,index){
  if(name==="pilot")return {request:`job-${index+1}`,target:`slot-${index+1}`,generation:1}
  const key=createHash("sha256").update(`${name}/${group}/job-${index+1}`).digest("hex").slice(0,20)
  return {request:"req-"+key,target:`slot-${index+1}`,generation:1+group+(name==="second"?1000:0)}
}
