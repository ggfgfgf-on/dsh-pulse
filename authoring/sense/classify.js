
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
