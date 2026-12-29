// Fit only the most recent measured segment. Forecast coordinates are private
// gates; neither frames nor forecasts go into the tool result or history.
export const norm=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
export const center=b=>[(b[0]+b[2])/2,(b[1]+b[3])/2]
export const side=b=>Math.min(b[2]-b[0],b[3]-b[1])
export function texture(a,b){
  if(a===b)return 0
  if(!a||!b||a.length!==b.length)return Infinity
  let sum=0
  for(let i=0;i<a.length;i++)sum+=(parseInt(a[i],16)-parseInt(b[i],16))**2
  return Math.sqrt(sum/a.length)
}
export function appearance(a,b){
  const light=texture(a.shade,b.shade),colour=texture(a.detail??null,b.detail??null)
  return Math.max(light,colour*1.15)
}
export const separated=(a,b)=>{
  const gap=k=>Math.abs(a.xy[k]-b.xy[k])/((a.box[k+2]-a.box[k]+b.box[k+2]-b.box[k])/2)
  return Math.max(gap(0),gap(1))>1.18
}
export const sizeOK=(a,b,pad=.19)=>[0,1].every(k=>{
  const ratio=(a[k+2]-a[k])/(b[k+2]-b[k]);return ratio>=1/(1+pad)&&ratio<=1+pad
})
export const successor=(prior,o,ms)=>prior&&ms-prior.ms>=10&&ms-prior.ms<=120&&
  sizeOK(prior.box,o.box)&&appearance(prior,o)<=1.2&&norm(prior.xy,o.xy)<18+1.1*(ms-prior.ms)
export function project(slot,ms,adaptive=false){
  const last=slot.points.at(-1).xy,dt=ms-slot.seen
  const points=slot.points.filter(p=>slot.seen-p.ms<=180)
  let sum=0,x=0,y=0
  // Least squares anchored to the last actual observation. Limit history
  // after a change of direction rather than averaging through the turn.
  const use=slot.cool?points.slice(-2):points
  for(const p of use){
    const t=p.ms-slot.seen,w=1/(1+Math.abs(t)/60)
    sum+=w*t*t;x+=w*t*(p.xy[0]-last[0]);y+=w*t*(p.xy[1]-last[1])
  }
  const fitted=use.length>=2&&sum>=80&&dt>0&&dt<=120
  const scale=fitted?Math.min(1,1.25*sum/(Math.hypot(x,y)||1))/sum:0
  const speed=[x*scale,y*scale],drift=norm(speed,[0,0]),horizon=Math.min(100,dt)
  const linear=last.map((v,i)=>v+speed[i]*horizon)
  const prev=use.at(-2),span=prev?slot.seen-prev.ms:0
  const immediate=span>=10&&span<=120?last.map((v,i)=>v+Math.max(-1.1,Math.min(1.1,(v-prev.xy[i])/span))*horizon):linear
  const candidates=[linear,last,immediate]
  const mode=adaptive&&fitted&&slot.fit?.n>=6?slot.fit.mode:0
  const xy=candidates[mode]
  const unit=side(slot.box)
  const range=Math.min(220,Math.max(30,.55*unit)+dt*.37+drift*horizon*.22)
  return {last,xy,range,dt,fitted,unit,mode,candidates}
}
export function learnModel(slot,prediction,point){
  if(!prediction.fitted)return
  const fit=slot.fit
  for(const [i,xy] of prediction.candidates.entries()){
    const observed=Math.min(2,norm(xy,point.xy)/Math.max(10,prediction.unit))
    fit.loss[i]=fit.n ? .8*fit.loss[i]+.2*observed:observed
  }
  fit.n++
  const best=fit.loss.indexOf(Math.min(...fit.loss))
  if(fit.n>=6&&fit.loss[best]+.04<fit.loss[fit.mode])fit.mode=best
}
export function grade(prediction,obs){
  const error=norm(prediction.xy,obs.xy),stationary=norm(prediction.last,obs.xy)
  return {error,stationary,miss:prediction.fitted&&error>Math.max(18,prediction.unit*.55)&&error>stationary+8}
}
export function motionSummary(stats){
  const {samples,nearer,farther,changes,unavailable}=stats
  return {samples,nearer,farther,similar:samples-nearer-farther,changes,unavailable,modelUse:{...stats.modelUse},
    meanResidual:samples?Math.round(stats.total*10/samples)/10:null,
    meanStationary:samples?Math.round(stats.baseline*10/samples)/10:null,
    units:"client-thousandths",scope:"accepted consecutive observations only",historical:true}
}
export function motionStats(){return {samples:0,nearer:0,farther:0,total:0,baseline:0,changes:0,unavailable:0,modelUse:{linear:0,stationary:0,recent:0}}}
export function observeMotion(stats,prediction,obs){
  if(!prediction.fitted){stats.unavailable++;return null}
  const estimate=grade(prediction,obs);stats.samples++;stats.total+=estimate.error;stats.baseline+=estimate.stationary
  stats.modelUse[["linear","stationary","recent"][prediction.mode??0]]++
  if(estimate.error+1<estimate.stationary)stats.nearer++
  if(estimate.stationary+1<estimate.error)stats.farther++
  if(estimate.miss)stats.changes++
  return estimate
}

// Distances are measured in the normalized client plane, never translated
// into clickable coordinates. Break continuity on loss, a gap or a new slot.
export class RelativeMotion {
  #previous=new Map();#recent=[];#total=0
  reset(){this.#previous.clear();this.#recent=[];this.#total=0}
  observe(targets,ms,broken){
    const current=new Map(),rows=[]
    for(let i=0;i<targets.length;i++)for(let j=i+1;j<targets.length;j++){
      const left=targets[i],right=targets[j]
      if(!left.region||!right.region)continue
      const ids=[left,right].map(v=>[v.generation??1,v.slot,v.segment].join(":")),key=ids.join("/")
      const before=!broken&&this.#previous.get(key),dt=ms-before?.ms
      const distance=norm(center(left.region),center(right.region)),size=Math.max(1,side(left.region),side(right.region))
      const continuous=!!before&&dt>=8&&dt<=120
      const delta=continuous?distance-before.distance:null
      const tolerance=Math.max(2,.04*size),trend=!continuous?"reacquiring":Math.abs(delta)<=tolerance?"steady":delta<0?"closing":"separating"
      const streak=continuous&&trend===before.trend?before.streak+1:1
      const confirmed=continuous&&streak>=2?trend:"uncertain"
      const near=distance<2*size
      const state={ms,distance,trend,streak,confirmed,near};current.set(key,state)
      const event={slots:[left.slot,right.slot],tracks:ids,trend:confirmed,near,frames:streak,atMs:Math.floor(ms)}
      if(continuous&&confirmed!=="uncertain"&&(confirmed!==before.confirmed||near!==before.near)){
        this.#total++;this.#recent.push(event);if(this.#recent.length>24)this.#recent.shift()
      }
      rows.push({...event,distance:Math.round(distance),change:delta===null?null:Math.round(delta)})
    }
    this.#previous=current;return rows
  }
  history(){return {changes:this.#total,events:this.#recent.map(e=>({...e,slots:[...e.slots],tracks:[...e.tracks]})),historical:true}}
}
