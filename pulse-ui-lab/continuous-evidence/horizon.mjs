// Re-score plausible horizons using their own strictly earlier prefixes. An
// incomplete operation journal or a changed binding never enters this routine.
function vote(delta,n){
  const last=delta.slice(-n).map(x=>Math.max(-52,Math.min(52,x)))
  const value=last.reduce((s,x)=>s+x,0)/last.length
  return {value,prefer:value<-3}
}
export function chooseHorizon(window,allowed=[2,4,8,16,32]){
  const n=window.delta.length
  if(n<12||n!==window.timely.length)return null
  const scores=allowed.map(horizon=>{
    let loss=0,w=0
    for(let i=Math.max(4,n-16);i<n;i++){
      const v=vote(window.delta.slice(0,i),horizon),weight=.86**(n-i-1)
      const cost=Math.max(-60,Math.min(60,window.delta[i]))
      loss+=weight*Math.max(0,v.prefer?cost:-cost);w+=weight
    }
    return {horizon,loss:loss/w}
  }).sort((a,b)=>a.loss-b.loss||b.horizon-a.horizon)
  const recent=window.delta.slice(-3).map(x=>Math.sign(x)),flip=recent.every(x=>x!==0&&x===recent[0])
  const horizon=flip?Math.min(4,scores[0].horizon):scores[0].horizon
  const chosen=vote(window.delta,horizon)
  const timely=window.timely.slice(-horizon).reduce((s,x)=>s+x,0)
  if(Math.abs(chosen.value)<5||chosen.value*timely>0)return null
  return {suggested:chosen.prefer?window.policy:"uniform",horizon:Math.min(n,horizon),verified:false}
}
