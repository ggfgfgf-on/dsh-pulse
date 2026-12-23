import {fit,lines} from "./auto-clock.js"

const median=grid=>{const s=grid.slice().sort((x,y)=>x-y);return (s[7]+s[8])/2}
const limited=(n,low,high)=>Math.min(high,Math.max(low,n))

// Compare contrast relative to the background. Never use the absolute position or
// luminance of a known test target. The driving line itself is not a response.
function relation(history,cell,model){
  const values=history.map(row=>row.contrast[cell])
  const lo=Math.min(...values),span=Math.max(...values)-lo
  if(span<.115)return null
  const peaks=[];let quiet=0,conflicts=0,near=0
  for(let j=0;j<history.length;j++){
    const r=history[j],p=model.phaseAt(r.at),on=values[j]-lo>=.64*span
    if(!on){if(p>.42&&p<.90)quiet++;continue}
    if(p>.45&&p<.91){conflicts++;continue}
    if(p>.35&&p<.95)near++
    if(!peaks.length||r.at-peaks.at(-1)>.56*model.period)peaks.push(r.at)
  }
  if(quiet<2||peaks.length<2||conflicts||history.at(-1).at-peaks.at(-1)>model.period*2.4)return null
  return {cell,count:peaks.length,near,lo,span}
}

// Only realized, previously scheduled reads can affect future confidence.
// No outcomes from unobserved times, other targets or previous grants are kept.
export class DiscoveryClock {
  constructor(confirmation="feedback"){
    if(!["two","three","variable","feedback"].includes(confirmation))throw Error("Unknown confirmation policy")
    this.confirmation=confirmation;this.reset()
  }
  reset(){this.rows=[];this.current=null;this.history=new Map();this.pending=null;this.pause=0}
  observe(grid,work,at,ready=at){
    const safe=()=>limited(Number.isFinite(work)?Math.ceil(2*work):80,80,160)
    const fixed=(reason,confirm=0)=>{
      this.current=null;this.pending=null
      return {policy:"discover",route:"fixed",cell:null,interval:safe(),reason,confirm,fallback:true}
    }
    const prior=this.rows.at(-1)
    if(!Array.isArray(grid)||grid.length!==16||!grid.every(x=>Number.isFinite(x)&&x>=0&&x<=1)||
       !Number.isFinite(at+work+ready)||work<0||work>80||ready<at||ready-at>80||
       (prior&&(at<=prior.at||at-prior.at>178))){this.reset();return fixed("timing")}
    const bg=median(grid),contrast=grid.map(x=>Math.abs(x-bg))
    if(prior&&(Math.abs(bg-prior.bg)>.17||grid.filter((v,j)=>Math.abs(v-prior.grid[j])>.16).length>=9)){
      this.reset();return fixed("scene")
    }
    const sample={grid:grid.slice(),contrast,bg,at}
    this.rows.push(sample);if(this.rows.length>12)this.rows.shift()
    const feedback=this.confirmation==="feedback"
    if(feedback&&this.pending){
      const {cell,key,due,lo,span}=this.pending
      if(Math.abs(at-due)<=24){
        const memory=this.history.get(key)??[]
        memory.push({at,ok:contrast[cell]-lo>=span*.60})
        if(memory.length>4)memory.shift()
        this.history.set(key,memory)
      }
      this.pending=null
    }
    for(const [key,values] of this.history){
      while(values.length&&values[0].at<at-1250)values.shift()
      if(!values.length)this.history.delete(key)
    }
    if(this.rows.length<5)return fixed("acquiring")
    const periodWindow=this.rows.slice(-7),possible=[]
    for(const [id,line] of lines.entries()){
      const model=fit(periodWindow,line);if(!model)continue
      for(let cell=0;cell<16;cell++){
        if(line.includes(cell))continue
        const match=relation(this.rows,cell,model);if(!match)continue
        possible.push({...match,key:16*id+cell,model})
      }
    }
    const priorLock=this.current
    if(possible.length!==1){
      if(priorLock)this.pause=2
      return fixed(possible.length>1?"ambiguous":priorLock?"lost":"searching")
    }
    const {key,cell,count,lo,span,near,model}=possible[0]
    if(priorLock&&(key!==priorLock.key||Math.abs(model.period/priorLock.period-1)>.18)){
      this.rows=[sample];this.history.clear();this.pause=2;return fixed("lost")
    }
    const recent=this.history.get(key)??[],miss=recent.filter(r=>!r.ok).length
    const adaptive=this.confirmation!=="two"&&this.confirmation!=="three"
    const extra=model.error>.055||near>0||this.pause>0||miss>=1
    const confirm=this.confirmation==="three"||adaptive&&extra?3:2
    if(this.pause>0)this.pause--
    if(count<confirm)return fixed("checking",confirm)
    if(feedback&&miss>=2&&recent.slice(-2).every(x=>!x.ok))return fixed("cooldown",confirm)
    this.current={key,period:model.period}
    const due=(1-model.phase)*model.period+22
    const target=due>138?due/Math.ceil(due/104):due
    const interval=limited(Math.round(target),Math.max(32,Math.ceil(2*work),Math.ceil(ready-at)+1),160)
    if(feedback&&due<=138)this.pending={key,cell,lo,span,due:at+due}
    return {policy:"discover",route:"periodic",cell:cell+1,periodMs:Math.round(model.period),interval,
      fallback:false,reason:"discovered",confirm,recent:recent.length,misses:miss}
  }
}
