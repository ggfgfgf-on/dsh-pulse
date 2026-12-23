import {DiscoveryClock} from "../../dsh-pulse/authoring/sense/discovery.js"
import {lines} from "../../dsh-pulse/authoring/sense/auto-clock.js"

export class Recovery extends DiscoveryClock {
  constructor(variant){super();this.variant=variant}
  reset(){super.reset();this.transferUntil=-Infinity}
  observe(grid,work,t,ready){
    const previous=this.current
    const last=this.rows.at(-1)
    const adaptive=this.confirmation
    if(this.variant!=="detach"&&t<=this.transferUntil)this.confirmation="two"
    const output=super.observe(grid,work,t,ready)
    this.confirmation=adaptive
    if(!this.current||!last)return output
    const row=this.rows.at(-1),j=this.current.key%16,line=lines[Math.floor(this.current.key/16)]
    const newSignal=row.contrast.some((v,i)=>i!==j&&!line.includes(i)&&v>.21&&v-last.contrast[i]>.17)
    if(previous&&previous.key===this.current.key&&row.contrast[j]<.045&&newSignal){
      if(this.variant!=="relearn"){
        this.reset();this.rows.push(row);this.transferUntil=t+800
        return {interval:80,route:"fixed",reason:"detached",confirm:0,cell:null}
      }
      this.transferUntil=t+800
    }
    return output
  }
}
