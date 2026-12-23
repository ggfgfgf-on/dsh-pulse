// A replay-time estimate for one appearance track. No UI, image, clock or
// future-label access. Times are relative to the start of this clip.
const round=x=>{
  const n=Math.round(x*1000)/1000
  return n===0?0:n // JSON numbers cannot retain a negative zero.
}
const norm=([x,y])=>Math.hypot(x,y)
const diff=(a,b)=>[a[0]-b[0],a[1]-b[1]]
const plus=(a,v,t)=>[a[0]+t*v[0],a[1]+t*v[1]]
const centre=([l,t,r,b])=>[(l+r)/2,(t+b)/2]
const size=([l,t,r,b])=>[r-l,b-t]
const median=v=>[...v].sort((a,b)=>a-b)[Math.floor(v.length/2)]
const intervals=[48,80,160]

export function historyOf(info,start,times,ready,{boxes,reason},motion=false,held=0){
  // An old replay may have only capture starts. Keep the original track
  // visible but do not invent arrival times for retrospective decisions.
  if(!boxes.length || ready.every(x=>x===undefined))return null
  if(times.length!==ready.length || times.some((t,i)=>!Number.isFinite(ready[i]) ||
    t>ready[i] || ready[i]>2000 || (i && (times[i-1]>=t || ready[i-1]>t))))throw Error("Invalid capture order")
  const rows=boxes.map((region,i)=>({sample:start+i,atMs:times[i],readyMs:ready[i],region,center:centre(region)}))
  // A motion sample remains provisional until the next frame has arrived, even
  // when there is no later break. This keeps earlier state queries causal.
  if(motion)for(const [i,row] of rows.entries())row.publishedMs=ready[i+1]??2000
  const k=rows.length
  const interruption=reason==="end"?null:{atMs:times[k],readyMs:ready[k],reason}
  if(held&&interruption)interruption.detectedAtMs=ready[k+held]
  return {rows,interruption,width:info.width,height:info.height,trimmed:!!info.trimmed}
}

// Position and velocity are normalized per axis; residuals use preview pixels.
export function distancePx(info,a,b){
  const [x,y]=diff(a,b)
  return Math.hypot(x*info.width/1000,y*info.height/1000)
}

export function velocity(rows,windowMs){
  const end=rows.at(-1).atMs,subset=rows.filter(r=>r.atMs>=end-windowMs)
  const mean=subset.reduce((s,r)=>s+r.atMs,0)/subset.length
  let sum=0,x=0,y=0
  for(const r of subset){
    const dt=r.atMs-mean
    sum+=dt*dt;x+=dt*(r.center[0]-subset[0].center[0]);y+=dt*(r.center[1]-subset[0].center[1])
  }
  return sum>0?[x/sum,y/sum]:[0,0]
}

function cadence(info,rows){
  // A stepped UI often repeats one pose over several captures. Only extrapolate
  // steps if at least four completed displacements agree in time and direction.
  const changes=[];let prev=rows[0]
  for(const row of rows.slice(1)){
    if(distancePx(info,prev.center,row.center)<2.5)continue
    changes.push({time:row.atMs,delta:diff(row.center,prev.center)});prev=row
  }
  if(changes.length<4)return null
  const tail=changes.slice(-5)
  const gaps=tail.slice(1).map((p,i)=>p.time-tail[i].time)
  const period=median(gaps),step=[0,1].map(i=>median(tail.map(p=>p.delta[i])))
  if(period<45 || period>180 || norm(step)<4 || gaps.some(g=>Math.abs(g-period)>period*.32))return null
  if(tail.some(p=>norm(diff(p.delta,step))>.48*norm(step)))return null
  const since=rows.at(-1).atMs-tail.at(-1).time
  if(since>1.25*period)return null
  return {step,period,since}
}

function motion(info,rows){
  const last=rows.at(-1),end=last.atMs,span=end-rows[0].atMs
  if(rows.length<5 || span<96)return null
  const recent=rows.filter(r=>end-r.atMs<=160)
  if(recent.length<4 || end-recent[0].atMs<80)return null
  const v=velocity(recent,160),fast=velocity(recent,80)
  // Opposite velocities can cancel in a long window and mimic a stationary object.
  const older=recent.filter(r=>end-r.atMs>=80)
  const prior=older.length>=3?velocity(older,80):null
  const turning=prior && norm(prior)>.04 && norm(fast)>.04 &&
    prior[0]*fast[0]+prior[1]*fast[1]<.35*norm(prior)*norm(fast)
  const stopped=recent.every(r=>distancePx(info,r.center,last.center)<=2)
  const extent=Math.max(...size(last.region))
  const steps=stopped?null:cadence(info,rows.filter(r=>end-r.atMs<=900))
  const residual=median(recent.map(r=>distancePx(info,r.center,plus(last.center,v,r.atMs-end))))
  let rate=stopped?[0,0]:v,mode=stopped?"still":"drift"
  if(steps){mode="stepped";rate=steps.step.map(d=>d/steps.period)}
  else if(!stopped && (turning || norm(diff(fast,v))*80>extent*.25 || fast[0]*v[0]+fast[1]*v[1]<0))mode="changing"
  const [w,h]=size(last.region),[w0,h0]=size(recent[0].region)
  const scale=Math.sqrt(w*h/(w0*h0))
  const state={mode,windowMs:round(end-recent[0].atMs),velocityPerSecond:rate.map(n=>round(n*1000)),
    fitResidualPx:round(residual),scaleRatio:round(scale)}
  if(steps)state.stepMs=round(steps.period)
  return {state,rate,steps,fast,mode,extent,residual,scale}
}

function forecast(info,last,fit,atMs,horizonMs){
  const targetMs=round(atMs+horizonMs)
  const common={targetMs,horizonMs,kind:"estimate"}
  const skip=reason=>({...common,status:"withheld",reason})
  if(targetMs>2000)return skip("outside-clip")
  if(!fit)return skip("insufficient-history")
  const {rate,steps,fast,mode,extent,residual,scale}=fit
  const elapsed=targetMs-last.atMs
  if(atMs-last.atMs>50)return skip("old-sample")
  if(mode==="changing")return skip("changing-motion")
  if(scale<.8 || scale>1.25)return skip("scale-change")
  if(!steps && residual>Math.max(3,extent*Math.max(info.width,info.height)/1000*.20))return skip("poor-fit")
  const linear=plus(last.center,rate,elapsed)
  const center=steps?plus(last.center,steps.step,Math.floor((steps.since+elapsed)/steps.period)):linear
  if(center.some((x,i)=>x<size(last.region)[i]/2 || x>1000-size(last.region)[i]/2))return skip("edge")
  const spread=distancePx(info,center,plus(last.center,fast,elapsed))
  return {...common,status:"estimated",method:mode,center:center.map(round),disagreementPx:round(spread)}
}

// Pure prefix evaluation: a future break or future position cannot change the
// state returned as of a previous point. Validation is a separate opt-in step.
export function describeAt(history,atMs,horizonMs){
  if(!Number.isFinite(atMs) || atMs<0 || atMs>2000 || (horizonMs!==undefined && !intervals.includes(horizonMs)))
    throw Error("Invalid clip time or horizon")
  const {rows,interruption}=history
  const prefix=rows.filter(row=>(row.publishedMs??row.readyMs)<=atMs),last=prefix.at(-1)
  const base={atMs,units:"frame-0..1000",identityVerified:false}
  if(!last)return {...base,status:"not-yet-observed"}
  if(interruption && (interruption.detectedAtMs??interruption.readyMs)<=atMs)return {...base,status:"interrupted",
    reason:interruption.reason,lastSeenMs:last.atMs,breakAtMs:interruption.atMs,...(interruption.detectedAtMs?{detectedAtMs:interruption.detectedAtMs}:{})}
  if(atMs-last.atMs>90 || (history.trimmed && atMs===2000))return {...base,status:"stale",lastSeenMs:last.atMs}
  const fit=motion(history,prefix)
  const observed={sample:last.sample,atMs:last.atMs,readyMs:last.readyMs,ageMs:round(atMs-last.atMs),
    region:[...last.region],center:[...last.center],size:size(last.region),samples:prefix.length}
  if(last.publishedMs!==undefined)observed.publishedMs=last.publishedMs
  return {...base,status:"observed",observed,motion:fit?.state??null,
    ...(horizonMs!==undefined?{forecast:forecast(history,last,fit,atMs,horizonMs)}:{})}
}

export function verifyAt(history,prediction){
  if(prediction?.status!=="estimated")return {status:"no-forecast"}
  const row=history.rows.find(r=>r.atMs>=prediction.targetMs)
  if(!row || row.atMs-prediction.targetMs>24){
    const cut=history.interruption
    return {status:"unverified",reason:cut && cut.atMs<=prediction.targetMs+24?"interrupted":"no-sample"}
  }
  return {status:"compared",sample:row.sample,atMs:row.atMs,readyMs:row.readyMs,center:[...row.center],
    offsetMs:round(row.atMs-prediction.targetMs),errorPx:round(distancePx(history,row.center,prediction.center))}
}
