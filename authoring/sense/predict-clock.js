// Estimate the next local luminance edge; it is not an object or action prediction.
const base=80
const median=values=>[...values].sort((a,b)=>a-b)[values.length>>1]
export class PredictClock {
  constructor(){this.reset()}
  reset(){
    this.last=null;this.grid=null;this.cell=-1;this.edges=[];this.credit=0;this.on=false
  }
  observe(grid,workMs,at,received=at){
    const floor=Math.min(160,Math.max(32,Math.ceil((Number.isFinite(workMs)?workMs:0)*2)))
    const idle=reason=>({interval:Math.max(base,floor),fallback:true,reason,route:"fixed"})
    if(!Array.isArray(grid)||grid.length!==16||!grid.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
       !Number.isFinite(at+received+workMs)||workMs<0||workMs>80||received<at||received-at>80||
       (this.last!==null&&(at<=this.last||at-this.last>250))){
      this.reset();return idle("timing")
    }
    const prior=this.grid
    if(prior)this.credit=Math.min(80,Math.max(-80,this.credit+at-this.last-base))
    this.grid=grid.slice();this.last=at
    if(!prior)return idle("reset")
    const changes=grid.map((v,i)=>v-prior[i])
    const strong=changes.reduce((a,d,i)=>Math.abs(d)>.18?[...a,i]:a,[])
    if(strong.length>1 || strong.length&&this.cell!==-1&&strong[0]!==this.cell){
      this.reset();return idle("ambiguous")
    }
    if(strong.length){
      this.cell=strong[0]
      if(changes[this.cell]>.18&&!this.on){
        const gap=at-this.edges.at(-1)
        if(gap<160||gap>1200)this.edges=[]
        this.edges.push(at);if(this.edges.length>6)this.edges.shift()
        this.on=true
      }else if(changes[this.cell]<-.18)this.on=false
    }
    if(this.edges.length&&at-this.edges.at(-1)>1200){this.reset();return idle("lost")}
    if(this.edges.length<4)return idle("acquiring")
    const intervals=this.edges.slice(1).map((edge,i)=>edge-this.edges[i])
    const period=median(intervals),tolerance=Math.max(20,period*.12)
    if(intervals.some(n=>Math.abs(n-period)>tolerance))return idle("phase")
    // The native timer schedules from capture start, not from delivery of this packet.
    const remaining=this.edges.at(-1)+period-at
    if(remaining< -tolerance){this.reset();return idle("lost")}
    // Pay for a shorter approach interval with an earlier, longer quiet interval.
    const wish=remaining>155?Math.min(125,remaining-65):remaining>80?Math.max(48,remaining-50):Math.max(32,remaining)
    const interval=Math.ceil(Math.max(floor,received-at+1,base-this.credit,Math.min(160,wish)))
    return {route:"forecast",reason:"forecast",interval,fallback:false,periodMs:Math.round(period),
      untilMs:Math.max(0,Math.round(remaining)),support:intervals.length}
  }
}
