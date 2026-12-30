// A local re-read may refresh the UI, but cannot resolve a failed audit
// against a different source. An unstarted step has no receipt to query.
export function partHold(board){
  const conflict=board.pairedAudit?.review&&board.pairedAudit.version===board.version
  let receipt=false,file=false
  for(const n of board.nodes.values()){
    if(n.rejected||n.status==="unknown"||n.status==="visual-change"||n.status==="retired")return "check-original"
    if(!n.attempt)continue
    if(n.step.receipt&&n.receipt!=="applied")receipt=true
    if(n.step.fileEvidence&&(n.fileObservation!=="changed"||!["appeared","not-requested"].includes(n.fileText)))file=true
  }
  return conflict?"check-paired-evidence":receipt?"review-receipt":file?"review-file":null
}
