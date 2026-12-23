import { createHash, randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { z } from "zod"
import { isolate, jsonText } from "./isolate.js"
import { streamSpec, checkUpdate } from "./streams.js"
import {reviewSpec,reviewReplay,review,checkDecision} from "./review.js"

const ABI = "pulse-json/1"
const id = z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
const rev = z.number().int().positive()
const tag = z.string().uuid()
const kind = z.enum(["skill", "driver"])
const description = z.string().trim().min(1).max(300)
const source = z.string().trim().min(1).max(8192)
const testCase = z.strictObject({name:z.string().trim().min(1).max(80), input:z.json(), expected:z.json()})
const cases = z.array(testCase).min(1).max(8)
const pin = z.strictObject({id, rev})
const version = z.strictObject({
  rev, description, source, driver: pin.extend({uid:tag}).nullable(), uid:tag,
  examples:cases, used:z.boolean(),
  check:z.strictObject({passed:z.number().int().nonnegative(), total:rev, abi:z.string(), failed:z.string().nullable()}).nullable()
})
const record = z.strictObject({id, kind, tag, active:rev.nullable(), versions:z.array(version).min(1).max(64)})
export const domainSpec = {name:"pulse_readonly_skills", version:1, layout:"per-record",
  tables:{library:{valueSchema:record}}}

const change = {id, base:tag}
const args = z.union([z.discriminatedUnion("action", [
  z.strictObject({action:z.literal("list"), offset:z.number().int().nonnegative().optional()}),
  z.strictObject({action:z.literal("probe"), source, input:z.json()}),
  z.strictObject({action:z.literal("read"), id, rev:rev.optional()}),
  z.strictObject({action:z.literal("draft"), id, base:z.union([tag,z.literal("new")]), kind, description,
    source, examples:cases, driver:pin.optional()}),
  z.strictObject({action:z.literal("test"), ...change, rev, checks:cases.optional()}),
  z.strictObject({action:z.literal("run"), ...change, rev, input:z.json()}),
  z.strictObject({action:z.literal("watch"), ...change, rev, stream:streamSpec}),
  z.strictObject({action:z.literal("review"), ...change, rev, stream:reviewSpec}),
  z.strictObject({action:z.literal("activate"), ...change, rev}),
  z.strictObject({action:z.literal("rollback"), ...change, rev}),
  z.strictObject({action:z.literal("disable"), ...change}),
  z.strictObject({action:z.literal("remove"), ...change})
]),z.strictObject({action:z.literal("review"),source,stream:reviewReplay})])

const guide = [
  "Read-only JSON transforms. driver normalizes an observation; skill may pin one active driver.",
  "probe: source and input for one isolated, unsaved run. Example: x => x.length. JSON only; 64 KiB in, 16 KiB out.",
  "draft: id (lowercase, digits, _ or -, starts with a letter), base=new or current tag, kind, description, source (sync JS function expression, <=8192 chars), examples [{name,input,expected}] (1-8, 8 KiB total).",
  "No host APIs or imports. Use synthetic examples only; source and examples persist. Pass optional driver:{id,rev} explicitly on every draft.",
  "test: id, base, rev, optional transient checks in the examples format. Updates tag. Exact JSON comparison; reruns prior adopted examples. Fix failures in a new draft.",
  "activate tested head, run active revision with input, or rollback to previously active rev. Pass id, current base tag and rev.",
  "read id [rev] returns code, examples and history. runnable checks the active driver. Rebind via draft, test, activate.",
  "watch: active skill id, base, rev, stream:{source,limit:1..96,durationMs:100..3000,initial?,channels?}. Only listed single-use sources. Multimodal watch streams features; pulse_sense sample can separately request labels. For labelled replay replace source and limit with frames:[1..64 JSON values],periodMs:10..500.",
  "review: ask when to look again. Use active skill id/base/rev + stream:{source,limit:1..4,durationMs:100..3000,initial?,channels?}. For replay replace stream.source with frames:[{atMs,readyMs?,observation}] and omit channels; replay also accepts top-level source JS instead of a saved skill. Limit includes the first check. Wait starts at the last ready time.",
  "Review step: ({observation,memory,meta:{seq,elapsedMs,deltaMs,remainingMs,checksLeft}}) => {status:'again',afterMs:20|50|100,memory} or {status:'done',value} or {status:'handoff',reason:'unknown'|'conflict'|'identity'|'unavailable'|'stale'}. Test review skills against these outputs.",
  "Review returns {status:'handoff',reason,value:null,verified:false} on uncertainty or insufficient budget. No automatic resume. Done ends review, not the task. Built-in streams skip early samples; only pull sources read on demand.",
  "Replay example: {action:'review',source:'({observation:x})=>x?{status:\"done\",value:x}:{status:\"again\",afterMs:20,memory:null}',stream:{limit:2,durationMs:150,frames:[{atMs:0,observation:null},{atMs:20,observation:1}]}}",
  "Panel source: the user opens /pulse servo (first /pulse close if switching modes), previews a window and issues /pulse observe. Then list sources. Use watch or review. The grant is single-use for 60 s, delta and workMs only. Without a source use labelled replay.",
  "Watch only: draft/test with examples input:{observation,memory,meta:{seq,elapsedMs,deltaMs}}, expected:{status:running|done|pause,memory,value}. Driver sees the same envelope. Memory starts at initial or null and lasts one call.",
  "Watch results: done/skill means the skill ended; done/limit is just the last sample at the frame limit, not task success. pause discards the value and does not resume. No action authority.",
  "To compose 2–4 active review skills on one structure source, see pulse_chain list. A chain is not an execution permission.",
  "disable then remove: id and current base. pulse_control stop cancels outstanding calls. Outputs are data only."
].join("\n")

function pick(row, number) {
  const v = row?.versions[number - 1]
  if (!v || v.rev !== number) throw Error("Unknown revision")
  return v
}

function pinDriver(library, prefix, spec) {
  const driver = library.get(prefix + spec.id)
  if (!driver || driver.kind !== "driver" || driver.active !== spec.rev) {
    throw Error(`Driver is inactive or changed: ${spec.id} pinned ${spec.rev}, active ${driver?.active ?? "none"}. Read it, then draft, test and activate a new binding.`)
  }
  const v = pick(driver, spec.rev)
  if ((spec.uid && v.uid !== spec.uid) || !v.used || v.check?.abi !== ABI) {
    throw Error(`Driver needs revalidation: ${spec.id} revision ${spec.rev}. Rebind in a new draft and retest.`)
  }
  return {tag:driver.tag, uid:v.uid, source:v.source}
}

function comparison(rows, expected) {
  for (const [i, test] of expected.entries()) {
    const result = rows[i]
    if (result?.error !== undefined || !result || !isDeepStrictEqual(result.value, test.expected)) {
      return {passed:i, total:expected.length, abi:ABI, failed:test.name,
        feedback:{index:i, name:test.name, expected:test.expected,
          ...(result?.error !== undefined ? result : {actual:result?.value ?? null})}}
    }
  }
  return {passed:expected.length, total:expected.length, abi:ABI, failed:null}
}

export class Library {
  #tail = Promise.resolve()
  #life = new AbortController()
  #running = new Set()
  #watching = new Set()

  #invalidate(key) {
    for (const job of this.#watching) {
      if (job.key===key || job.driverKey===key || job.keys?.has(key)) job.stop.abort()
    }
  }

  constructor(table) { this.table = table }

  async close() {
    this.#life.abort()
    await Promise.allSettled(this.#running)
    await this.#tail
  }

  // Chains retain immutable child identities, never their source or grants.
  pinReviews(workspace,steps){
    const prefix=createHash("sha256").update(workspace).digest("hex")+"_"
    const tags=new Map(),sources=[],pins=[]
    for(const step of steps){
      const key=prefix+step.id,row=this.table.get(key)
      if(row?.kind!=="skill"||row.active!==step.rev)throw Error(`子技能 ${step.id} 已停用或换版，请重新绑定并测试。`)
      const v=pick(row,step.rev)
      if(!v.used||v.check?.abi!==ABI||v.check.failed!==null||(step.uid&&step.uid!==v.uid))throw Error(`子技能 ${step.id} 已重建或需要重新验证。`)
      for(const sample of v.examples){
        if(!sample.input?.meta||!Object.hasOwn(sample.input,"observation")||!Object.hasOwn(sample.input,"memory"))throw Error("只能组合已测试的复查技能。")
        checkDecision(sample.expected)
      }
      const driver=v.driver&&pinDriver(this.table,prefix,v.driver)
      tags.set(key,row.tag)
      if(driver)tags.set(prefix+v.driver.id,driver.tag)
      pins.push({...step,uid:v.uid});sources.push(driver?[driver.source,v.source]:[v.source])
    }
    const check=()=>{
      for(const [key,tag] of tags)if(this.table.get(key)?.tag!==tag)throw Error("子技能或驱动已切换，请重新读取组合。")
    }
    return {pins,sources,check,keys:new Set(tags.keys())}
  }

  async withPins(bundle,signal,work){
    if(this.#running.size>=8)throw Error("Busy. Retry when another call finishes.")
    const job={keys:bundle.keys,stop:new AbortController()}
    const stop=AbortSignal.any([signal,this.#life.signal,job.stop.signal])
    const guard=()=>{stop.throwIfAborted();bundle.check()}
    const publish=fn=>this.#serialize(()=>{guard();return fn()})
    guard();this.#watching.add(job)
    const task=Promise.resolve().then(()=>work(stop,guard,publish))
    this.#running.add(task)
    try{return await task}finally{this.#running.delete(task);this.#watching.delete(job)}
  }

  async call(workspace, request, signal, session) {
    if (!workspace) throw Error("No live workspace")
    if (this.#running.size >= 8) throw Error("Busy. Retry when another call finishes.")
    const stop = signal ? AbortSignal.any([signal, this.#life.signal]) : this.#life.signal
    stop.throwIfAborted()
    jsonText(request, 98304)
    const parsed = args.safeParse(request)
    if (!parsed.success) throw Error(`Invalid ${parsed.error.issues[0].path.join(".") || "arguments"}. Use list for the contract.`)
    const prefix = createHash("sha256").update(workspace).digest("hex") + "_"
    const job = this.#execute(prefix,parsed.data,stop,session)
    this.#running.add(job)
    try {
      const result = await job
      stop.throwIfAborted()
      return result
    } finally {
      this.#running.delete(job)
    }
  }

  // The worker runs outside the write queue. Recheck both bindings in the queue,
  // after any concurrent publication has become durable and before returning a result.
  #serialize(task) {
    const job = this.#tail.then(task)
    this.#tail = job.catch(() => {})
    return job
  }

  async #execute(prefix, req, signal, session) {
    const table = this.table
    if (req.action === "probe") return (await isolate([req.source],[req.input],signal))[0]
    if(req.action==="review" && req.source){
      if(!session)throw Error("Missing host observation session")
      return review(session,req.stream,[req.source],signal,()=>signal.throwIfAborted(),project=>project())
    }
    const key = prefix + req.id
    const entries = () => Array.from(table.entries()).filter(([name]) => name.startsWith(prefix)).map(([,v]) => v)
    const info = row => {
      const head = row.versions.at(-1)
      const active = row.active ? pick(row,row.active) : null
      const dependency = active?.driver
      let blocked = null
      if (dependency) {
        try { pinDriver(table,prefix,dependency) } catch (error) { blocked = error.message }
      }
      return {id:row.id, kind:row.kind, tag:row.tag, head:head.rev, active:row.active,
        description:head.description, activeDescription:active?.description ?? null, lastCheck:head.check,
        runnable:Boolean(active?.used && active.check?.abi === ABI && !blocked),
        ...(dependency ? {dependency:{id:dependency.id, pinned:dependency.rev,
          current:table.get(prefix+dependency.id)?.active ?? null}, blocked} : {})}
    }
    if (req.action === "list") {
      const offset = req.offset ?? 0
      const all = entries().sort((a,b) => a.id.localeCompare(b.id))
      return {abi:ABI, guide, total:all.length, items:all.slice(offset,offset+16).map(info),
        sources:session?.feeds.list(session.owner,session.workspace) ?? []}
    }
    const row = table.get(key)
    if (req.action === "read") {
      if (!row) throw Error("Unknown capability")
      const v = pick(row, req.rev ?? row.versions.length)
      return {...info(row), version:v, history:row.versions.map(({rev,used,check}) => ({rev,used,check}))}
    }
    const current = () => {
      signal.throwIfAborted()
      if ((table.get(key)?.tag ?? "new") !== req.base) throw Error("Revision conflict. Read current tag before retrying.")
    }
    current()
    const save = async data => {
      const updated = record.parse({...data, tag:randomUUID()})
      await table.put(key,updated)
      this.#invalidate(key)
      return info(updated)
    }
    if (req.action === "draft") {
      jsonText(req.examples,8192)
      return this.#serialize(() => {
        current()
        if (row && row.kind !== req.kind) throw Error("Cannot change capability kind")
        if (!row && entries().length >= 64) throw Error("Workspace capability limit reached")
        if (row?.versions.length >= 64) throw Error("Version limit reached")
        if (req.driver && (req.kind !== "skill" || req.driver.id === req.id)) throw Error("Only a skill may pin a driver")
        const driver = req.driver ? {...req.driver, uid:pinDriver(table,prefix,req.driver).uid} : null
        const versions = row?.versions ?? []
        const v = {rev:versions.length+1, uid:randomUUID(), description:req.description, source:req.source,
          driver, examples:req.examples, check:null, used:false}
        return save({id:req.id,kind:req.kind,versions:[...versions,v],active:row?.active ?? null})
      })
    }
    if (!row) throw Error("Unknown capability")
    if (req.action === "disable" || req.action === "remove") {
      return this.#serialize(async () => {
        current()
        if (req.action === "disable") return save({...row,active:null})
        if (row.active !== null) throw Error("Disable before removal")
        await table.delete(key)
        this.#invalidate(key)
        return {removed:req.id}
      })
    }
    const v = pick(row,req.rev)
    const driver = v.driver && pinDriver(table,prefix,v.driver)
    const recheck = () => {
      current()
      if (driver && table.get(prefix+v.driver.id)?.tag !== driver.tag) throw Error("Driver changed during evaluation")
    }
    const sources = driver ? [driver.source,v.source] : [v.source]
    if (req.action === "watch" || req.action === "review") {
      if (row.kind !== "skill" || row.active !== v.rev || !v.used || v.check?.abi !== ABI) {
        throw Error(req.action==="review"?"Review requires an active tested skill":"Watch requires an active tested skill")
      }
      if (!session) throw Error("Missing host observation session")
      for (const test of v.examples) {
        const input = test.input
        if (!input || !Object.hasOwn(input,"observation") || !Object.hasOwn(input,"memory") || !input.meta) {
          throw Error("Draft and test an observation skill with observation, memory and meta")
        }
        if(req.action==="review")checkDecision(test.expected)
        else checkUpdate(test.expected)
      }
      const job = {key, driverKey:v.driver && prefix+v.driver.id, stop:new AbortController()}
      this.#watching.add(job)
      try {
        const abort = AbortSignal.any([signal, job.stop.signal])
        const commit=project=>this.#serialize(()=>({id:row.id,rev:v.rev,...project()}))
        if(req.action==="review")return await review(session,req.stream,sources,abort,recheck,commit)
        return await session.feeds.watch(session.owner,session.workspace,req.stream,sources,abort,recheck,commit)
      } finally {
        this.#watching.delete(job)
      }
    }
    if (req.action === "run") {
      if (row.active !== v.rev || !v.used || v.check?.abi !== ABI) throw Error("Revision is not active")
      const [result] = await isolate(sources,[req.input],signal)
      return this.#serialize(() => {
        recheck()
        return {id:row.id,rev:v.rev,...result}
      })
    }
    if (req.action === "test") {
      if (v.rev !== row.versions.length || v.used || v.check?.failed) throw Error("Submit a new draft before testing again")
      // An update cannot drop examples from older adopted revisions. Never send
      // case labels or the expected outputs into the execution worker.
      const retained = new Map()
      for (const version of row.versions.filter(x => x.used || x === v)) {
        for (const e of version.examples) retained.set(JSON.stringify([e.input,e.expected]),e)
      }
      if (retained.size > 32) throw Error("Over 32 regression examples; use a separate capability")
      const examples = [...retained.values(), ...(req.checks ?? [])]
      const outputs = await isolate(sources,examples.map(e => e.input),signal)
      const {feedback,...check} = comparison(outputs,examples)
      if (feedback && feedback.index >= retained.size) check.failed = "transient-check"
      return this.#serialize(async () => {
        recheck()
        const state = await save({...row,versions:row.versions.map(x => x === v ? {...x,check} : x)})
        return {...state, ...(feedback ? {feedback} : {})}
      })
    }
    return this.#serialize(() => {
      recheck()
      if (req.action === "activate" && (v.rev !== row.versions.length || v.used)) throw Error("Activate only a new head draft")
      if (req.action === "rollback" && !v.used) throw Error("Only an adopted revision can be restored")
      if (!v.check || v.check.failed !== null || v.check.abi !== ABI) throw Error("Pass the example checks first")
      return save({...row,active:v.rev,versions:row.versions.map(x => x === v ? {...x,used:true} : x)})
    })
  }
}
