import {readFileSync} from "node:fs"
import {Cadence} from "../../dsh-pulse/servo.js"
import {DuplexClock} from "../../dsh-pulse/authoring/sense/duplex.js"

export const arms=["fixed","liquid","V","VT","VA","VAT","T","AT"]
const weights=JSON.parse(readFileSync(new URL("../../dsh-pulse/servo-model.json",import.meta.url))).liquid
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))

// An optional timing prior only. Never return a value, action or identity.
export class CueReserve {
  constructor(needsSound=true){this.paired=needsSound;this.reset()}
  reset(){this.onset=null;this.textAt=null;this.lastLoud=-Infinity;this.target=null}
  receive(kind,value,at){
    if(kind==="sound" && value[7]>.018){
      if(at-this.lastLoud>=72)this.onset=at
      this.lastLoud=at
    }
    if(kind!=="text" || !value.trim())return
    this.textAt=at
    const lag=at-this.onset
    this.target=(!this.paired || (this.onset!==null && lag>=8 && lag<=64))?at+128:null
  }
  suggest(due,at,base){
    if(this.target===null)return base
    const gap=this.target-due
    if(this.target<=at || gap<32){this.target=null;return base}
    if(gap>160 || gap-base>48)return base
    this.target=null
    return clamp(gap,Math.max(32,base-48),Math.min(160,base+48))
  }
}

export class Policy {
  constructor(name,lastTick=60,maxTicks=10){
    if(!arms.includes(name))throw Error("Unknown policy")
    this.name=name;this.lastTick=lastTick;this.maxTicks=maxTicks
    this.due=0;this.index=0;this.audio=Array(8).fill(0);this.lastAudio=-Infinity
    if(name.startsWith("V"))this.duplex=new DuplexClock()
    else if(name!=="fixed")this.liquid=new Cadence("liquid",weights)
    if(name==="T"||name==="AT")this.reserve=new CueReserve(name==="AT")
  }
  cue({kind,payload,ready}){
    if(kind==="sound" && this.duplex && this.name.includes("A")){
      const empty=Math.max(0,Math.round((ready-this.lastAudio)/16)-1)
      this.audio=payload.map((v,i)=>.55**(empty+1)*this.audio[i]+.45*v)
      this.duplex.hear(this.audio,ready);this.lastAudio=ready
    }
    if(kind==="text" && this.duplex && this.name.includes("T"))this.duplex.fragment(payload,ready)
    this.reserve?.receive(kind,payload,ready)
  }
  // Only the due frame is visible here. No seed, class, slot positions or truth.
  decide(view,at){
    const due=this.due, remaining=12-this.index++
    if(!remaining){this.due=Infinity;return {due,next:null,raw:null,base:null,adjusted:false}}
    let base=80
    if(this.name==="fixed")base=(this.lastTick-due)*16/remaining
    else if(view && this.duplex)base=this.duplex.observe(view.light,view.workMs,at).interval
    else if(view){
      const a=view.pixels,old=this.previous
      let changes=0
      if(old)for(let i=0;i<a.length;i+=3){
        if(Math.abs(a[i]-old[i])+Math.abs(a[i+1]-old[i+1])+Math.abs(a[i+2]-old[i+2])>65)changes++
      }
      this.previous=a
      base=this.liquid.observe({ms:at,workMs:view.workMs,pending:false,delta:changes*3/a.length})
    }
    const raw=view && this.reserve?this.reserve.suggest(due*16,at,base):base
    const min=Math.max(2,this.lastTick-due-(remaining-1)*this.maxTicks)
    const max=Math.min(this.maxTicks,this.lastTick-due-2*(remaining-1))
    if(min>max)throw Error("Infeasible budget")
    const project=v=>due+clamp(Math.round(v/16),min,max)
    this.due=project(raw)
    return {due,next:this.due,raw,base,adjusted:this.due!==project(base)}
  }
}

export function select(frame){
  const pixels=Buffer.from(frame.rgb,"base64")
  if(pixels.length!==64*36*3||frame.light.length!==16)throw Error("Incomplete capture")
  return {pixels,light:frame.light,workMs:frame.sent-frame.issued}
}

export function asText(s){return s.trim().replace(/ +/g," ")+"\n"}
