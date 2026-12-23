// Conservative long estimate plus a recent sign change test. No future outcomes.
export function blend(history,discount,margin){
  const {delta,timely,policy}=history,n=delta.length
  if(n<12||n!==timely.length)return null
  function estimate(values,lambda){
    let s=0,weight=0
    for(const value of values){s=lambda*s+Math.max(-56,Math.min(56,value));weight=lambda*weight+1}
    return s/weight
  }
  const recent=estimate(delta.slice(-4),.68),long=estimate(delta,discount)
  const opposite=recent*long<0,trend=delta.slice(-3).filter(x=>x*recent>0).length
  const fast=opposite&&trend>=2&&Math.abs(recent)>margin
  const result=fast?recent:.32*recent+.68*long
  if(Math.abs(result)<3||opposite&&!fast&&Math.abs(recent)>margin*.5)return null
  const t=timely.slice(fast?-3:-8).reduce((s,x)=>s+x,0)
  if(result*t>0&&Math.abs(t)>=2)return null
  return {suggested:result<0?policy:"uniform",mode:fast?"short":"blend",verified:false}
}
