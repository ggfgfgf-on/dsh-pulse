import {isDeepStrictEqual as equal} from "node:util"
import {inspectHandoff,planHandoff} from "./handoff.js"
import {bounded} from "./sense/structured.js"

// Only observations enter through the transcript channel. It never carries a confirmation.
const stopWords=new Set(["停","停止","暂停","先停一下","不要继续","取消填写","先别动","取消操作","stop"])
const stopPunctuation=/[。！？.!?，,]+$/u
const times={frame:350,review:15000,turn:60000}

// A short-lived review belongs to one host and one immutable set of proposed changes.
// The ledger still owns the intent, write barrier, journal query and recovery.
export class FlowReview {
  #controller=new AbortController()
  #reason=null;#clock;#started;#last;#tables;#plan;#approve;#read
  #binding;#step;#busy=false;#lastVoice=-1;#lastFrame=-1;#lastCapture=-1
  constructor({scope,operation,owner,tables,read,approve,now=()=>performance.now(),completed=0}){
    this.#tables=inspectHandoff(tables)
    this.#plan=planHandoff(this.#tables).changes
    if(![scope,operation].every(s=>typeof s==="string"&&/^[A-Za-z0-9_.:-]{1,80}$/.test(s))||
       !Number.isSafeInteger(owner)||owner<0||!Number.isSafeInteger(completed)||completed<0||completed>this.#plan.length||
       typeof approve!=="function"||typeof read!=="function"||typeof now!=="function")throw Error("Invalid review context")
    this.#step=completed+1;this.#binding={scope,operation,owner}
    this.#clock=now;this.#started=this.#last=now();this.#approve=approve;this.#read=read
    if(!Number.isFinite(this.#started))throw Error("Invalid clock")
  }
  get signal(){return this.#controller.signal}
  get reason(){return this.#reason}
  stop(){this.#halt("stopped")}
  #halt(reason){
    if(!this.signal.aborted){this.#reason=reason;this.#controller.abort()}
    return false
  }
  #time(){
    const t=this.#clock()
    if(!Number.isFinite(t)||t<this.#last||t-this.#started>=times.turn)throw Error("expired")
    return this.#last=t
  }
  transcript(event){
    if(this.signal.aborted)return false
    try{
      const {sequence,text,at,final}=event
      if(typeof text!=="string"||text.length>120)return this.#halt("ambiguous")
      const command=text.trim().replace(stopPunctuation,"").toLowerCase()
      // An explicit stop wins even over an old, duplicated or partial event.
      if(stopWords.has(command))return this.#halt("stopped")
      if(!Number.isSafeInteger(sequence)||sequence<=this.#lastVoice||!Number.isFinite(at)||at<this.#started||
         at>this.#time()||this.#last-at>=times.frame||typeof final!=="boolean")return this.#halt("stale-transcript")
      this.#lastVoice=sequence
      if(!final||!command)return this.#halt("ambiguous")
      if(/改为|改成|换成|改一下|重新选择/.test(command))return this.#halt("replan")
      if(!["继续","确认","好的"].includes(command))return this.#halt("ambiguous")
      return "observed"
    }catch{return this.#halt("stale-transcript")}
  }
  observe(frame){
    if(this.signal.aborted)return false
    try{
      const {sequence,at,visible,complete,table}=frame,now=this.#time()
      if(!Number.isSafeInteger(sequence)||sequence<=this.#lastFrame||!Number.isFinite(at)||at<this.#started||
         at<this.#lastCapture||at>now||now-at>=times.frame)return this.#halt("stale-frame")
      if(visible!==true||complete!==true)return this.#halt("incomplete")
      // A permutation is safe. A same-looking replacement or a skipped row changing is not.
      const {right}=inspectHandoff({...this.#tables,right:table})
      if(!equal(right,this.#tables.right))return this.#halt("source-changed")
      this.#lastFrame=sequence;this.#lastCapture=at
      return true
    }catch{return this.#halt("invalid-frame")}
  }
  async review(intent,{signal}){
    if(this.signal.aborted)return false
    if(this.#busy)return this.#halt("overlap")
    this.#busy=true
    const deadline=AbortSignal.timeout(times.review)
    try{
      const started=this.#time(),expected=this.#plan[this.#step-1]
      const sealed={...this.#binding,...expected,binding:this.#tables.target.binding,
        revision:this.#tables.target.revision+this.#step-1,step:this.#step,attempt:1}
      if(!expected||!equal(intent,sealed))return this.#halt("intent-changed")
      const stop=AbortSignal.any([this.signal,signal,deadline])
      const fresh=async()=>this.observe(await bounded(stop,()=>this.#read({signal:stop})))
      if(!await fresh())return false
      const accepted=await bounded(stop,()=>this.#approve(structuredClone(intent),{signal:stop}))
      if(accepted!==true)return this.#halt("declined")
      if(!await fresh())return false
      stop.throwIfAborted()
      if(this.#time()-started>=times.review)return this.#halt("expired")
      if(!equal(intent,sealed))return this.#halt("intent-changed")
      this.#step++
      return true
    }catch{return this.#halt(deadline.aborted?"expired":"interrupted")}
    finally{this.#busy=false}
  }
}
