// Host-only producers own the clock and binding. Model callers can use one grant
// or a labelled simulation, never manufacture a live source or set its timestamp.
import {randomUUID} from "node:crypto"
import {z} from "zod"
import {jsonText, withStreamWorker} from "./isolate.js"

const duration = z.number().int().min(100).max(3000)
const common = {durationMs:duration, initial:z.json().optional()}
export const streamSpec = z.union([
  z.strictObject({...common, source:z.string().uuid(), channels:z.array(z.enum(["audio","vision","text","structure"])).min(1).max(4).optional(),limit:z.number().int().min(1).max(96)}),
  z.strictObject({...common, frames:z.array(z.json()).min(1).max(64), periodMs:z.number().int().min(10).max(500)})
])
const descriptor = z.strictObject({
  fusion:z.strictObject({channels:z.array(z.enum(["text","vision","audio"])).min(1).max(3).refine(v=>new Set(v).size===v.length),
    maxReads:z.number().int().min(1).max(5).default(5),representation:z.enum(["preview","features"]) }).optional(),
  label:z.string().min(1).max(100), fields:z.string().min(1).max(400),
  leaseMs:z.number().int().min(100).max(60000), maxAgeMs:z.number().int().min(5).max(500),
  maxGapMs:z.number().int().min(20).max(2000)
})
const update = z.strictObject({status:z.enum(["running","done","pause"]),memory:z.json(),value:z.json()})
export function checkUpdate(value) {
  const result=update.safeParse(value)
  if (!result.success) throw Error("Observation skill must return {status:running|done|pause,memory,value}")
  jsonText(result.data.memory,4096)
  jsonText(result.data.value,4096)
  return result.data
}

function replay(spec) {
  return {
    source:"replay", label:"explicit JSON replay", maxAgeMs:100, maxGapMs:spec.periodMs+200,
    subscribe(send) {
      let i=0
      const tick=()=>send({seq:i+1,at:performance.now(),observation:spec.frames[i++]})
      const timer=setInterval(()=>{
        if (i<spec.frames.length) tick()
        if (i>=spec.frames.length) clearInterval(timer)
      },spec.periodMs)
      tick()
      return ()=>clearInterval(timer)
    }
  }
}

export class Observations {
  #offers = new Map()
  #active = new Map()
  #closed = false

  list(owner,workspace) {
    const entry=this.#offers.get(owner)
    if (!entry || entry.workspace!==workspace || entry.expires<=performance.now()) return []
    const {source,label,fields,maxAgeMs,maxGapMs,expires}=entry
    return [{source,label,fields,...(entry.fusion?{fusion:{...structuredClone(entry.fusion),advisors:structuredClone(entry.advisors)}}:{}),direct:!!entry.collect,reviewMode:entry.readOnce?"pull":"stream",
      ...(entry.readOnce?.scene?{scene:entry.readOnce.scene,practice:!!entry.readOnce.attest}:{}),
      maxAgeMs,maxGapMs,remainingMs:Math.floor(expires-performance.now())}]
  }

  describe(owner){
    const active=this.#active.get(owner),entry=this.#offers.get(owner)
    if(active)return `观察中 · ${active.label}`
    if(!entry||performance.now()>=entry.expires)return ""
    return `待用 · ${entry.label} · 剩余 ${Math.ceil((entry.expires-performance.now())/1000)} 秒`
  }

  grant(owner,workspace,options,subscribe,collect,validate,readOnce,lifetime) {
    if(readOnce!==undefined && typeof readOnce!=="function")throw Error("Invalid review reader")
    const spec=descriptor.parse(options)
    const advisors=collect?.advisors?.map(a=>structuredClone(a.meta))??[]
    if (this.#closed || !owner || !workspace || typeof subscribe!=="function") throw Error("Invalid observation scope")
    this.revoke(owner)
    lifetime?.throwIfAborted()
    const source=randomUUID()
    const revoke=()=>this.revoke(owner,source)
    const timer=setTimeout(revoke,spec.leaseMs)
    timer.unref()
    const cleanup=()=>{clearTimeout(timer);lifetime?.removeEventListener("abort",revoke)}
    lifetime?.addEventListener("abort",revoke,{once:true})
    this.#offers.set(owner,{...spec,advisors,source,workspace,subscribe,collect,validate,readOnce,cleanup,expires:performance.now()+spec.leaseMs})
    return {source,revoke}
  }

  revoke(owner,source) {
    const entry=this.#offers.get(owner)
    const live=this.#active.get(owner)
    if (entry && (!source || source===entry.source)) {
      entry.cleanup()
      this.#offers.delete(owner)
    }
    if (live && (!source || source===live.source)) live.controller.abort()
  }

  close() {
    this.#closed=true
    for (const owner of [...this.#offers.keys(),...this.#active.keys()]) this.revoke(owner)
  }

  async watch(owner,workspace,spec,sources,signal,guard,commit) {
    return this.use(owner,workspace,spec,signal,async(feed,stop)=>{
      const result=await withStreamWorker(sources,stop,(step,abort)=>
        consume(feed,spec,step,abort,guard))
      return commit(() => {
        stop.throwIfAborted()
        guard()
        return result()
      })
    })
  }

  // A direct read and a programmed watch compete for the same single-use grant.
  async use(owner,workspace,spec,signal,read) {
    if (this.#closed || !owner || !workspace) throw Error("Missing observation owner")
    if (this.#active.has(owner)) throw Error("An observation is already active in this session")
    const feed=spec.frames ? replay(spec) : this.#offers.get(owner)
    if (!spec.frames && (!feed || feed.source!==spec.source || feed.workspace!==workspace ||
        feed.expires<=performance.now())) throw Error("Unknown or expired source. Refresh list. For panel metrics renew /pulse observe. For multimodal sources renew /pulse listen.")
    if(!spec.frames){
      if(spec.action==="sample" && !feed.collect)throw Error("This source requires pulse_skill watch or review")
      if(spec.channels&&!feed.validate)throw Error("This source does not support selecting subchannels")
      feed.validate?.(spec)
    }
    if (spec.initial!==undefined) jsonText(spec.initial,4096)
    const controller=new AbortController()
    this.#active.set(owner,{source:feed.source,controller,label:feed.label})
    if (!spec.frames) this.#offers.delete(owner)
    const stop=AbortSignal.any([controller.signal,signal])
    try {
      const result=await read(feed,stop)
      stop.throwIfAborted()
      if(feed.expires!==undefined && performance.now()>=feed.expires)throw Error("Observation expired")
      return result
    } finally {
      this.#active.delete(owner)
      feed.cleanup?.()
    }
  }
}

async function consume(feed,spec,step,signal,guard) {
  const started=performance.now()
  const deadline=Math.min(feed.expires ?? Infinity,started+spec.durationMs)
  const limit=spec.limit ?? spec.frames.length
  const {promise,resolve,reject}=Promise.withResolvers()
  let memory=spec.initial ?? null, last, busy=false, closed=false, seen=0, processed=0
  let gapTimer, disposer
  const abort=()=>{closed=true;reject(Error("Observation cancelled"))}
  function finish(status,reason,frame,value=null) {
    if (closed) return
    closed=true
    const now=performance.now()
    // Return a one-use projection, not a stale snapshot: worker shutdown or a queued
    // revision write can eat the remaining budget before library publication.
    resolve(() => {
      const published=performance.now()
      const age=frame && published-frame.at
      if (status==="done" && (published>=deadline || published>=frame.expiresAt || age>=feed.maxAgeMs)) {
        status="pause"; reason=published>=deadline ? "deadline" : "stale"; value=null
      }
      return {source:feed.source,label:feed.label,status,reason,seen,processed,value,
        elapsedMs:Math.round(now-started),
        ...(frame ? {seq:frame.seq,ageMs:Math.ceil(age),remainingMs:status==="done" ?
          Math.max(0,Math.floor(Math.min(deadline-published,frame.expiresAt-published,feed.maxAgeMs-age))) : 0} : {})}
    })
  }
  function armGap() {
    clearTimeout(gapTimer)
    gapTimer=setTimeout(()=>finish("pause","silence"),feed.maxGapMs)
  }
  function push(event) {
    if (closed) return
    try {
      guard()
      const now=performance.now()
      if (now >= deadline) return finish("pause","deadline")
      if (event?.failure) return finish("pause",String(event.failure).slice(0,180))
      if (!event || !Number.isSafeInteger(event.seq) || event.seq<1 || !Number.isFinite(event.at) ||
          event.at>now || event.at<started || (last && (event.seq!==last.seq+1 || event.at<=last.at))) {
        return finish("pause","order")
      }
      seen++
      const expiresAt=Math.min(event.at+feed.maxAgeMs,event.expiresAt??Infinity)
      if (!Number.isFinite(expiresAt) || now>=expiresAt) return finish("pause","stale",event)
      if (last && event.at-last.at>=feed.maxGapMs) return finish("pause","gap",event)
      // No FIFO: never advance memory through an unobserved frame or a late result.
      if (busy) return finish("pause","superseded",event)
      armGap()
      const frame={seq:event.seq,at:event.at,expiresAt}
      const meta={seq:frame.seq,elapsedMs:Math.round(frame.at-started),
        deltaMs:last ? Math.round(frame.at-last.at) : null}
      last=frame
      busy=true
      step({observation:event.observation,memory,meta}).then(result=>{
        if (closed) return
        signal.throwIfAborted()
        guard()
        if (result.error!==undefined) return finish("pause",`step ${result.step}: ${result.error}`,frame)
        const next=checkUpdate(result.value)
        const at=performance.now()
        if (at>=deadline) return finish("pause","deadline",frame)
        if (at>=frame.expiresAt) return finish("pause","stale",frame)
        processed++
        if (next.status==="pause") return finish("pause","skill",frame)
        if (next.status==="done" || processed===limit) {
          return finish("done",next.status==="done" ? "skill" : "limit",frame,next.value)
        }
        memory=next.memory
        busy=false
      }).catch(error=>{if (!closed) {closed=true;reject(error)}})
    } catch(error) {closed=true;reject(error)}
  }
  const timer=setTimeout(()=>finish("pause","deadline"),Math.max(0,deadline-started))
  signal.addEventListener("abort",abort,{once:true})
  try {
    signal.throwIfAborted()
    guard()
    if (started>=deadline) throw Error("Observation expired during startup")
    armGap()
    disposer=feed.subscribe(push,spec.channels)
    if (typeof disposer!=="function") throw Error("Source did not provide an unsubscribe function")
    return await promise
  } finally {
    closed=true; memory=null
    signal.removeEventListener("abort",abort)
    clearTimeout(timer); clearTimeout(gapTimer)
    if (typeof disposer==="function") disposer()
  }
}
