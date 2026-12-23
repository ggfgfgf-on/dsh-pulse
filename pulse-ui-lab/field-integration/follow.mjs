// Portable review skill. Bind a prior selection to an explicit business key and
// optional instance; never treat a similar-looking rectangle as the same item.
export function follow({observation,memory,meta}){
  const s=observation?.values?.structure
  const stop=reason=>({status:"handoff",reason})
  if(!s||s.truncated||!Array.isArray(s.items))return stop("unavailable")
  const {key,instance,sourceId,version,role,revision,start,steps=0}=memory??{}
  if(typeof key!=="string" || key.startsWith("local:") || !instance || !sourceId || !version || !role ||
    sourceId!==s.sourceId || version!==s.version)return stop("identity")
  if(!Number.isSafeInteger(revision)||s.revision<revision||meta.seq!==steps+1)return stop("stale")
  const rows=s.items.filter(v=>v.key===key)
  if(rows.length!==1 || rows[0].role!==role || rows[0].instance!==instance)return stop("identity")
  const {box,state}=rows[0]
  if(!Array.isArray(box)||box.length!==4||!Array.isArray(start)||start.length!==4)return stop("unknown")
  if(steps===0)return {status:"again",afterMs:50,memory:{...memory,revision:s.revision,steps:1,first:box}}
  if(!memory.first.every((x,i)=>Math.abs(x-box[i])<=2))return stop("conflict")
  return {status:"done",value:{key,role,state,box,moved:box.some((x,i)=>Math.abs(x-start[i])>2),verified:false}}
}
