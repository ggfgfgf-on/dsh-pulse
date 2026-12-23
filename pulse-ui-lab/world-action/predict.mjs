// The same pure function runs inside Pulse QuickJS and in direct offline replay.
// Only observed x and velocity affect the model. No branch labels or image access.
export function predict(input){
  const unknown=reason=>({kind:"abstain",reason})
  if(!input || Object.keys(input).sort().join(",")!=="environment,model,state")return unknown("scope")
  const {model:m,state:s,environment}=input
  if(environment!=="branch-board-v1" || m?.environment!==environment || m.schema!=="action-replay-v1")return unknown("domain")
  if(s?.status!=="ready")return unknown("no-stable-observation")
  if(Object.keys(s).sort().join(",")!=="status,v,x" || ![s.x,s.v].every(Number.isFinite))return unknown("input")
  if(s.x<80 || s.x>272 || Math.abs(s.v)>240 || Math.abs(s.v)<50)return unknown("range")
  const r=s.v/160,features=[1,r,r*Math.abs(r)]
  const round=v=>Math.round(v*10000)/10000||0
  const branches=m.actions.map((action,i)=>({action,steps:m.times.map((afterMs,h)=>{
    const dx=features.reduce((sum,v,k)=>sum+v*m.weights[i][k][h],0)
    return {afterMs,x:round(s.x+dx),radiusPx:m.radius[i][h]}
  })}))
  return {kind:"forecast",historical:true,verified:false,nominalCoverage:m.quantile,branches}
}
