// Join a review with an independent, normalized audit from an authorized adapter.
// The review prediction, including its most likely class, cannot resolve a request.
export function reconcile({review:r,audit:a}){
  const unknown=reason=>({status:"unresolved",reason,verified:false})
  const id=s=>typeof s==="string" && s.trim().length>0 && s.length<=96
  if(!r||!a||!id(r.request)||!id(r.target)||!Number.isSafeInteger(r.generation)||r.generation<1||
     r.request!==a.request||r.target!==a.target||r.generation!==a.generation)return unknown("identity")
  if(![80,180,280,380].includes(r.at) || !Number.isFinite(a.at) || a.at<r.at)return unknown("stale")
  if(r.verified!==false||r.needsAudit!==true||!Number.isSafeInteger(a.attempts)||a.attempts!==1)return unknown("scope")
  if(r.status!=="reported"&&r.status!=="unresolved")return unknown("review")
  if(r.status==="unresolved" && r.reported!==undefined)return unknown("review")
  if(a.ledger==="uncertain"||a.receipts===0)return unknown("missing")
  if(a.receipts!==1)return unknown("conflict")
  const applied=a.ledger==="verified" && a.changes===1
  const refused=a.ledger==="not_applied" && a.changes===0
  if(!applied&&!refused)return unknown("conflict")
  const result=applied?"applied":"refused"
  if(r.status==="reported" && r.reported!==result)return unknown("conflict")
  return {status:"matched-record",reported:result,basis:"external-ledger",verified:false}
}
