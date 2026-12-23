// A line may suggest a cadence; it cannot identify a target or authorize an action.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const frac=x=>x-Math.floor(x)
const range=[0,1,2,3]
export const lines=[...range.map(y=>range.map(x=>4*y+x)),...range.map(x=>range.map(y=>4*y+x))]
const median=a=>{const s=a.slice().sort((a,b)=>a-b);return .5*(s[7]+s[8])}
const safe=work=>clamp(Number.isFinite(work)?Math.ceil(2*work):80,80,160)

// Invert a filled bar from its area, regardless of orientation and contrast polarity.
export function fit(samples,line){
  const values=samples.map(r=>line.map(i=>Math.abs(r.grid[i]-r.bg)))
  const scale=Math.max(...values.flat())
  if(scale<.10)return null
  const left=values.some(v=>v[0]-v[3]>.55*scale),right=values.some(v=>v[3]-v[0]>.55*scale)
  if(left===right)return null
  const phase=[]
  for(const v of values){
    const z=(right?v.reverse():v).map(x=>x/scale)
    if(z.some((x,i)=>i>0&&z[i-1]+.14<x)||z.filter(x=>x>.16&&x<.84).length>1)return null
    const area=z.reduce((s,x)=>s+x,0)
    if(z.some((x,j)=>Math.abs(x-clamp(area-j,0,1))>.21))return null
    phase.push(area/4)
  }
  const last=samples.length-1,elapsed=samples.map(s=>s.at-samples[last].at)
  const unwrapped=[phase[0]];let wraps=0
  for(let i=1;i<=last;i++){
    const gap=elapsed[i]-elapsed[i-1],step=frac(phase[i]-phase[i-1])
    if(step<.06||step<gap/310-.105||step>gap/112+.105)return null
    if(phase[i]<phase[i-1])wraps++
    unwrapped.push(unwrapped[i-1]+step)
  }
  if(!wraps)return null
  const mean=arr=>arr.reduce((a,b)=>a+b,0)/arr.length
  const t=mean(elapsed),y=mean(unwrapped)
  const rate=mean(elapsed.map((x,i)=>(x-t)*(unwrapped[i]-y)))/mean(elapsed.map(x=>(x-t)**2))
  if(!(rate>=1/300&&rate<=1/115))return null
  const offset=y-rate*t,error=Math.max(...unwrapped.map((u,i)=>Math.abs(u-offset-rate*elapsed[i])))
  if(error>.092)return null
  return {period:1/rate,phase:frac(offset),error,phaseAt:at=>frac(offset+rate*(at-samples[last].at))}
}

function linked(history,model){
  // Two separate, recent visible peaks near wrap plus a quiet phase are required.
  const low=Math.min(...history.map(r=>r.signal)),high=Math.max(...history.map(r=>r.signal))
  if(high-low<.115)return false
  let count=0,off=0,last=-Infinity
  for(const r of history){
    const p=model.phaseAt(r.at),on=r.signal>low+(high-low)*.64
    if(on){
      if(p>.47&&p<.89)return false
      if(r.at-last>model.period*.55){count++;last=r.at}
    }else if(p>.43&&p<.94)off++
  }
  return count>=2&&off>=2
}

export class AutoClock {
  constructor(event,cell){
    if(cell!==undefined&&(!Number.isInteger(cell)||cell<1||cell>16))throw Error("cell must be 1..16")
    this.event=event;this.focus=cell===undefined?[5,6,9,10]:[cell-1]
    this.available=lines.filter(ln=>!ln.some(i=>this.focus.includes(i)))
    this.reset()
  }
  reset(){
    this.samples=[];this.event?.reset();this.sound=this.text=this.used=-Infinity
    this.lastSound=0;this.lock=null
  }
  clearHints(){this.sound=this.text=this.used=-Infinity;this.lastSound=0;this.event?.reset()}
  hear(vector,at,origin){
    if(origin!=="app"||!Number.isFinite(at)||vector?.length!==8||!Array.from(vector).every(Number.isFinite))return
    const level=Math.max(...vector)
    if(level-this.lastSound>.28)this.sound=at
    this.lastSound=level
  }
  fragment(value,at){if(typeof value==="string"&&value.trim()&&Number.isFinite(at))this.text=at}
  observe(grid,workMs,at,ready=at){
    const last=this.samples.at(-1)
    const fixed=reason=>({policy:"auto",route:"fixed",reason,interval:safe(workMs),fallback:true,boost:false})
    if(!Array.isArray(grid)||grid.length!==16||!grid.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
       !Number.isFinite(workMs+ready+at)||workMs<0||workMs>80||ready<at||ready-at>80||
       (last&&(at<=last.at||at-last.at>178))){this.reset();return fixed("timing")}
    const bg=median(grid),signal=Math.max(...this.focus.map(i=>Math.abs(grid[i]-bg)))
    const row={at,grid:grid.slice(),bg,signal,work:workMs,ready};this.samples.push(row)
    if(this.samples.length>10)this.samples.shift()
    const history=this.samples
    const candidates=[]
    if(history.length>=5)for(const line of this.available){
      const window=history.slice(-7),model=fit(window,line)
      if(model&&linked(history,model))candidates.push({model,line})
    }
    const old=this.lock,one=candidates.length===1?candidates[0]:null
    if(old&&(!one||one.line!==old.line||Math.abs(old.model.period/one.model.period-1)>.17)){
      this.reset();this.samples.push(row);return fixed("lost")
    }
    if(one){
      this.lock=one;this.used=at
      const {phase,period}=one.model
      // The frame was sampled after capture started. Aim just inside the next visible interval.
      const due=(1-phase)*period+22
      const target=due>138?due/Math.ceil(due/104):due
      const interval=clamp(Math.round(target),Math.max(32,Math.ceil(2*workMs),Math.ceil(ready-at)+1),160)
      return {policy:"auto",route:"periodic",reason:"tracked",interval,fallback:false,boost:false,periodMs:Math.round(period)}
    }
    const cue=Math.max(...[this.sound,this.text].filter(t=>t<=at))
    const fresh=at-cue<=108&&cue>this.used
    const rise=last?signal-last.signal:0
    const local=last&&rise>.04&&rise<.19&&Math.abs(bg-last.bg)<.055
    if(fresh&&local&&this.event&&candidates.length===0){
      this.used=cue
      // No raw words, process names or off-target pixels are forwarded to the expert.
      const view=s=>s.grid.map((v,i)=>this.focus.includes(i)?v:s.bg)
      this.event.reset()
      this.event.observe(view(last),last.work,last.at,last.ready)
      this.event.fragment("signal",cue)
      const choice=this.event.observe(view(row),workMs,at,ready)
      if(!choice.fallback)return {policy:"auto",route:"event",reason:"matched",interval:clamp(Math.round(choice.interval/2),Math.max(32,Math.ceil(2*workMs),Math.ceil(ready-at)+1),160),fallback:false,boost:!!choice.boost}
    }
    return fixed(candidates.length>1?"ambiguous":fresh?"unrelated":history.length<5?"acquiring":"unlinked")
  }
}
