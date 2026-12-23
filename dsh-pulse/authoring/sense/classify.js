import {spawn} from "node:child_process"
import {existsSync} from "node:fs"
import {createInterface} from "node:readline"
import {sourceFile} from "./native.js"

export const installed=()=>existsSync(sourceFile("../../.pulse-audio/yamnet.tflite")) && existsSync(sourceFile("../../.pulse-audio/ai_edge_litert"))

// A one-shot process bounds retention, including the inference interpreter tensors.
function validActivity(a,duration){
  if(!a||a.command!==false||a.verified!==false||a.scope!=="clip"||typeof a.sufficient!=="boolean"||
    !Number.isInteger(a.windows)||a.windows<1||a.windows>20||a.hopMs!==160||![480,880].includes(a.windowMs)||
    !Number.isFinite(a.maxEvidence)||a.maxEvidence<0||a.maxEvidence>1)return false
  const valid=rows=>Array.isArray(rows)&&rows.length<=a.windows&&rows.every(({startMs:s,endMs:e},i)=>
    Number.isFinite(s)&&Number.isFinite(e)&&s>=0&&s<e&&e<=duration&&(!i||rows[i-1].endMs<=s))
  return valid(a.segments)&&valid(a.refined)&&a.speechCandidate===(a.segments.length>0)&&
    a.refined.every(v=>a.segments.some(r=>v.startMs>=r.startMs&&v.endMs<=r.endMs))
}

function validVad(v,duration,steady=false){
  if(!v||v.verified!==false||v.command!==false)return false
  if(v.available===false)return v.reason==="missing-webrtcvad"
  return v.available===true&&v.scope==="clip"&&v.frameMs===20&&v.frames===Math.floor(duration/20)&&
    Number.isInteger(v.minimumFrames)&&v.minimumFrames>0&&v.minimumFrames<=150&&v.sufficient===(v.frames>=(steady?Math.max(v.minimumFrames,15):v.minimumFrames))&&
    Array.isArray(v.segments)&&v.segments.length<=50&&Array.isArray(v.localized)&&v.localized.length<=25&&
    v.localized.every(({startMs:s,endMs:e},i)=>Number.isFinite(s)&&Number.isFinite(e)&&s<e&&s>=0&&e<=duration&&
      (!i||v.localized[i-1].endMs<=s)&&v.segments.some(seg=>seg.localSupport&&seg.startMs<=s&&seg.endMs>=e))&&
    v.segments.every(({startMs:s,endMs:e,localSupport},i)=>
      Number.isInteger(s)&&Number.isInteger(e)&&s>=0&&s%20===0&&e%20===0&&e<=duration&&e-s>=20*v.minimumFrames&&
      (!i||v.segments[i-1].endMs<=s)&&typeof localSupport==="boolean")
}

export async function classify(track,signal,voiceHint=false,enhance=false,vad=false,steady=false){
  if(steady&&!vad)throw Error("Steady-noise comparison requires vad:true")
  if(vad&&!voiceHint)throw Error("VAD requires explicit speech evidence")
  if(enhance&&!voiceHint)throw Error("Enhancement requires the explicit replay speech hint")
  signal.throwIfAborted()
  if(!installed())throw Error("Local sound labels unavailable. Setup: python -I -B authoring/sense/audio_model.py setup")
  const child=spawn("python",["-I","-B",sourceFile(voiceHint?"voice_hint.py":"acoustic_profile.py"),"serve",...(enhance?["enhance"]:[]),...(vad?["vad"]:[]),...(steady?["steady"]:[])],{windowsHide:true,timeout:5500})
  const lines=createInterface({input:child.stdout}),job=Promise.withResolvers(),closed=Promise.withResolvers()
  const abort=()=>job.reject(Error("Audio inference cancelled"))
  signal.addEventListener("abort",abort,{once:true})
  child.stderr.resume();child.stdin.on("error",()=>{})
  child.once("error",()=>job.reject(Error("Local Python audio runtime unavailable")))
  child.once("close",()=>{closed.resolve();job.reject(Error("Local YAMNet inference failed"))})
  let pcm
  lines.on("line",line=>{
    try {
      if(line==="ready"){
        pcm=track.pcm()
        const header=Buffer.alloc(4);header.writeUInt32LE(pcm.length)
        child.stdin.write(header);child.stdin.end(pcm);return
      }
      const {candidates,local,voiceHint:hint}=JSON.parse(line)
      if(voiceHint && (!hint||typeof hint.candidate!=="boolean"||typeof hint.eligible!=="boolean"||
        hint.command!==false||hint.scope!=="clip"||!Number.isFinite(hint.score)||hint.score<0||hint.score>1))throw Error()
      if(voiceHint&&!validActivity(hint.activity,pcm.length/32))throw Error()
      if(vad&&!validVad(hint.vad,pcm.length/32))throw Error()
      if(steady&&!validVad(hint.steady,pcm.length/32,true))throw Error()
      if(enhance&&!validActivity(hint.enhanced,pcm.length/32))throw Error()
      if(enhance){
        const a=hint.activity,b=hint.enhanced
        const check=b.review
        if(!check||check.verified!==false||check.command!==false||![2,3].includes(check.required)||
          !["quiet","short","steady","varying","bursty"].includes(check.background)||
          !["overlap","insufficient","no-support"].includes(check.support))throw Error()
        hint.comparison=!a.sufficient||!b.sufficient?"insufficient":a.speechCandidate!==b.speechCandidate?"conflict":a.speechCandidate?"both-positive":"both-negative"
      }
      if(local && (typeof local.label!=="string"||local.label.length>80||!(local.score>=0 && local.score<=1)))throw Error()
      if(candidates.length!==5 || !candidates.every(c=>typeof c.label==="string"&&c.score>=0&&c.score<=1))throw Error()
      job.resolve({model:"YAMNet",candidates,...(voiceHint?{voiceHint:hint}:{}),...(local?{local}:{}),top:candidates[0].score>=.4?candidates[0].label:"unknown"})
    }catch{job.reject(Error("Invalid classifier response"))}
  })
  try {return await job.promise}
  finally {
    signal.removeEventListener("abort",abort);lines.close();child.kill();await closed.promise;pcm?.fill(0)
  }
}

// DSH 0.3.0-rc.2 has no standard audio content block. An audio provider can
// opt in on the host for its exact route, without treating WAV as text or an image.
export class AudioRoutes {
  #entries=new Map()
  register({provider,model,interpret}){
    if(!provider||!model||typeof interpret!=="function")throw Error("Invalid native audio adapter")
    const key=JSON.stringify([provider,model])
    if(this.#entries.has(key))throw Error("Audio route already registered")
    this.#entries.set(key,interpret)
    return ()=>{if(this.#entries.get(key)===interpret)this.#entries.delete(key)}
  }
  current(agent){
    const route=agent.model?.current?.()
    if(!route)return null
    const key=JSON.stringify([route.provider,route.model]),interpret=this.#entries.get(key)
    return interpret?{key,interpret}:null
  }
  async run(route,agent,track,signal){
    const match=()=>{const r=this.current(agent);return r && r.key===route.key && r.interpret===route.interpret}
    signal.throwIfAborted()
    if(!route||!match())throw Error("Audio model changed; renew the grant")
    const pcm=track.pcm(),stop=AbortSignal.any([signal,AbortSignal.timeout(4500)])
    const cancel=Promise.withResolvers(),abort=()=>cancel.reject(Error("Audio model cancelled or timed out"))
    stop.addEventListener("abort",abort,{once:true})
    try {
      const data=await Promise.race([route.interpret({agent,signal:stop,pcm16le:pcm,sampleRate:16000,channels:1}),cancel.promise])
      stop.throwIfAborted()
      if(!match()||typeof data!=="string"||data.length>2048)throw Error("Invalid or expired audio interpretation")
      return {role:"evidence",text:data}
    } finally {stop.removeEventListener("abort",abort);pcm.fill(0)}
  }
  close(){this.#entries.clear()}
}
