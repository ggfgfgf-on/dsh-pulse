import {AutoClock} from "./auto-clock.js"

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
// One borrowed slot returns to the original two-interval deadline. There is no
// catch-up queue and a cut or a new pulse supersedes the reserved slot.
export class AlignedClock extends AutoClock {
  constructor(event,cell,lag,restore=true){
    super(event,cell);this.lag=lag;this.restore=restore
  }
  reset(){super.reset();this.anchor=null}
  clearHints(){super.clearHints();this.anchor=null}
  observe(grid,workMs,at,ready=at){
    const advice=super.observe(grid,workMs,at,ready)
    const minimum=Math.max(32,Math.ceil(2*workMs),Math.ceil(ready-at)+1)
    if(advice.route==="event"){
      if(this.restore)this.anchor=at+160
      if(this.lag!=null){
        const offset=clamp((advice.interval-48)*.25,-6,6)
        advice.interval=clamp(Math.round(this.lag-(at-this.used)+offset),minimum,128)
      }
    }else if(this.anchor!==null){
      if(advice.route==="fixed"&&advice.reason!=="ambiguous"&&this.anchor>at){
        advice.interval=clamp(Math.round(this.anchor-at),minimum,160)
        advice.route="restore";advice.fallback=false;advice.reason="restore"
      }
      this.anchor=null
    }
    return advice
  }
}
