import {AudioTrack} from "./sense/acoustics.js"
import {capture,now} from "./sense/native.js"

// Only onsets within the uncertainty window are candidates. No nearest-frame
// guess for a silent gap or a dropped packet. A time relation is not a cause.
export function soundIndex(summary,coverage,cells){
  const base={scope:"process-tree",toleranceMs:80,coverage}
  if(!coverage.complete)return {...base,status:"incomplete",events:[]}
  const events=summary.events.map(({startMs,endMs},i)=>{
    const near=cells.filter(c=>Math.abs(c.atMs-startMs)<=80).map(c=>c.cell)
    return {id:`S${i+1}`,startMs,endMs,cells:near,
      relation:near.length>1?"ambiguous":near.length?"near":"unpaired"}
  })
  return {...base,status:events.length?"events":"quiet",events,omitted:summary.eventCount-events.length}
}

export function soundLabels(audio,cells){
  const markers=cells.map(c=>{
    const near=audio.events.filter(e=>e.cells.includes(c.cell))
    if(!near.length)return ""
    return near.slice(0,2).map(e=>e.id+(e.relation==="ambiguous"?"?":"")).join(" / ")+(near.length>2?" …":"")
  })
  const subtitle=audio.status==="incomplete"?"应用声缺测":audio.status==="quiet"?"未检出声音":"应用声 · 仅时间邻近"
  return {markers,subtitle}
}

// The source stays local. Neither the commands nor the model get a recording.
export class StoryAudio {
  constructor(native,open=capture){
    this.native=native;this.open=open;this.finished=Promise.withResolvers()
  }
  async prepare(binding,signal){
    const exe=await this.native.build()
    signal.throwIfAborted()
    if(this.ended)throw Error("分镜已停止。")
    const job=this.open(exe,{kind:"app",pid:binding.pid,birth:binding.birth},
      packet=>this.receive(packet),()=>this.end("source-lost"))
    this.job=this.native.track(job)
    const stop=()=>this.end("cancelled")
    signal.addEventListener("abort",stop,{once:true})
    try{
      await job.ready;signal.throwIfAborted()
      if(this.ended)throw Error("应用声已断开。")
    }finally{signal.removeEventListener("abort",stop)}
  }
  start(origin){
    if(this.ended)return
    this.origin=origin;this.until=origin+2000;this.track=new AudioTrack()
    this.timer=setTimeout(()=>this.end(),Math.max(0,this.until-now()+45))
    this.timer.unref()
  }
  receive(packet){
    if(!this.track||this.ended)return
    const start=packet.at,n=packet.data.length/4
    if(start>=this.until){this.end();return}
    // Keep only samples inside the same two seconds as the selected window.
    const left=Math.max(0,Math.ceil((this.origin-start)*48))
    const right=Math.min(n,Math.floor((this.until-start)*48))
    if(left>=right)return
    try{
      this.track.packet({...packet,at:start+left/48,data:packet.data.subarray(left*4,right*4)})
    }catch{this.end("clock");return}
    if(right<n)this.end()
  }
  end(reason){
    if(this.ended)return
    this.ended=true;clearTimeout(this.timer);this.job?.stop()
    const track=this.track
    try{
      if(reason || !track){
        this.finished.resolve({coverage:{complete:false,reason:reason??"no-data"}});return
      }
      track.flush()
      this.finished.resolve({summary:track.summary(this.origin),coverage:track.coverage(this.origin,this.until)})
    }finally{track?.close();this.track=null}
  }
  async index(cells){
    const {summary,coverage}=await this.finished.promise
    return soundIndex(summary,coverage,cells)
  }
}
