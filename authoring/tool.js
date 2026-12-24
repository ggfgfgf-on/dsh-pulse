import { Library, domainSpec } from "./library.js"
import { Observations } from "./streams.js"
import { Senses, senseTool } from "./sense/hub.js"
import { Chains, chainDomain } from "./chains.js"

function chainTool(invoke){
  return {name:"pulse_chain",host:"independent",timeoutMs:7500,
    description:"Compose tested read-only Pulse skills. Start with list. Bound steps require fresh observations and a single grant; no writes.",
    parameters:{type:"object",required:["action"],additionalProperties:false,properties:{
      action:{type:"string",enum:["list","read","practice","dismiss","records","forget","draft","test","activate","review","rollback","disable","remove"]},
      id:{type:"string"},base:{type:"string",description:"new for creation, otherwise current tag"},rev:{type:"integer"},
      description:{type:"string"},scene:{type:"string",description:"Scene fingerprint from a listed structure source"},
      proposal:{type:"string",description:"Eligible practice record from list"},
      record:{type:"string"},offset:{type:"integer"},
      steps:{type:"array",items:{type:"object",required:["id","rev","expect"],additionalProperties:false,properties:{
        id:{type:"string"},rev:{type:"integer"},expect:{type:"string"},afterMs:{type:"integer",enum:[20,50,100]}
      }}},
      stream:{type:"object",description:"initial:{key,instance,role}, limit:2..4, durationMs:100..3000, source or timed replay frames"}
    }},
    output:{schema:{type:"object"},render:(_,value)=>[{type:"text",text:JSON.stringify(value)}]},
    execute:(args,{agent,signal})=>invoke(args,agent,signal,"chain")}
}

function skillTool(invoke) {
  return {
    name: "pulse_skill", host: "independent", timeoutMs: 5000,
    description: "Author read-only skills, watch a grant, or review evidence with bounded rechecks. Start with list. No desktop actions.",
    parameters: {
      type: "object", additionalProperties: false, required: ["action"],
      properties: {
        action: {type:"string",enum:["list","read","probe","draft","test","activate","run","watch","review","rollback","disable","remove"]},
        id: {type:"string"}, base: {type:"string",description:"Current tag, or new for creation"},
        rev: {type:"integer"}, kind: {type:"string",enum:["driver","skill"]}, description: {type:"string"},
        source: {type:"string"}, driver: {type:"object",properties:{id:{type:"string"},rev:{type:"integer"}},
          required:["id","rev"],additionalProperties:false},
        examples: {type:"array",items:{type:"object"}}, checks: {type:"array",items:{type:"object"}},
        input: {}, offset: {type:"integer"},
        stream: {type:"object",description:"Watch or review options. Review: limit 1..4, durationMs 100..3000, source grant or timed JSON frames. See list."}
      }
    },
    output: {schema:{type:"object"},render:(_,value)=>[{type:"text",text:JSON.stringify(value)}]},
    async execute(request, {agent,signal}) {
      if (!agent?.id) throw Error("A live Pulse session is required")
      return invoke(request, agent, signal)
    }
  }
}

// The panel still works in hosts that lack workspace-scoped storage.
export function mountAuthoring(ctx) {
  let current, grant, command, status, motionReaders
  ctx.inject(["tools", "storageDomain", "workspaceFiles"], scope => {
    const life = new AbortController()
    const feeds = new Observations()
    const senses = new Senses(feeds,scope)
    motionReaders=senses.readers
    const granting = new Map()
    const offer = async (agent,description,subscribe,readOnce) => {
      if (!agent?.id) throw Error("A live session is required")
      granting.get(agent)?.abort()
      const controller = new AbortController()
      granting.set(agent,controller)
      const signal=AbortSignal.any([controller.signal,life.signal])
      try {
        const address = await scope.workspaceFiles.scopeOf(agent.id,signal)
        signal.throwIfAborted()
        if (address?.sessionId !== agent.id || !address.workspaceRoot) throw Error("Missing observation workspace")
        return feeds.grant(agent,address.workspaceRoot,description,subscribe,undefined,undefined,readOnce)
      } finally {
        if (granting.get(agent) === controller) granting.delete(agent)
      }
    }
    grant = offer
    // Only trusted host code receives the producer endpoint, never guest JS.
    scope.provide("pulseObservations", {offer,registerAudio:entry=>senses.routes.register(entry),
      registerReader:adapter=>senses.readers.register(adapter)})
    let opening,chainOpening
    const pending = new Map()
    const cancel = agent => {
      granting.get(agent)?.abort()
      const armed=!!senses.describe(agent)
      senses.revoke(agent)
      feeds.revoke(agent)
      const jobs = pending.get(agent)
      if (!jobs) return armed
      for (const c of jobs) c.abort()
      return true
    }
    current = cancel
    scope.effect(() => async () => {
      life.abort()
      feeds.close()
      if (command === invoke) {command = undefined;status = undefined}
      if(motionReaders===senses.readers)motionReaders=undefined
      await senses.close()
      if (grant === offer) grant = undefined
      if (current === cancel) current = undefined
      if(chainOpening){
        const {domain,chains}=await chainOpening
        await chains.close();await domain.close()
      }
      if (opening) {
        const {domain,library} = await opening
        await library.close()
        await domain.close()
      }
    })
    scope.on("agent/disposed", ({agent}) => cancel(agent))
    async function invoke(request, agent, signal, kind="skill", session) {
      if (!agent?.id) throw Error("Missing session")
      const controller = new AbortController()
      const stop = AbortSignal.any([controller.signal, life.signal, signal].filter(Boolean))
      const jobs = pending.get(agent) ?? new Set()
      pending.set(agent, jobs)
      jobs.add(controller)
      try {
        const verify=kind==="command"&&(request==="verify"||request.startsWith("verify "))
        if(verify)return await senses.verification.command(request,agent,undefined,stop)
        if(kind==="sense"&&request?.action==="list"){
          const deadline=AbortSignal.timeout(2500)
          const root=await senses.verification.preflight(agent,stop,deadline)
          const result=await senses.invoke(request,agent,root,stop)
          if(stop.aborted)throw Error("本次查询已取消。")
          return result
        }
        stop.throwIfAborted()
        const address = await scope.workspaceFiles.scopeOf(agent.id, stop)
        if (address?.sessionId !== agent.id || !address.workspaceRoot) throw Error("No session workspace")
        stop.throwIfAborted()
        if (kind==="command") return await senses.command(request,session,agent,address.workspaceRoot,stop)
        if (kind==="sense") {
          const response=await senses.invoke(request,agent,address.workspaceRoot,stop)
          stop.throwIfAborted()
          return response
        }
        // Register synchronously; one lazy open serves all callers in this plugin lifetime.
        opening ??= scope.storageDomain.open(domainSpec).then(domain => ({
          domain, library:new Library(domain.table("library"))
        })).catch(err => { opening = undefined; throw err })
        const {library} = await opening
        const checkScope=async signal=>{
          const location=await scope.workspaceFiles.scopeOf(agent.id,signal)
          signal.throwIfAborted()
          if(location?.sessionId!==agent.id || location.workspaceRoot!==address.workspaceRoot)throw Error("Observation workspace changed")
        }
        const context={feeds,owner:agent,workspace:address.workspaceRoot,checkScope}
        if(kind==="chain"){
          stop.throwIfAborted()
          chainOpening??=scope.storageDomain.open(chainDomain).then(domain=>({domain,chains:new Chains(library,domain)}))
            .catch(e=>{chainOpening=undefined;throw e})
          const {chains}=await chainOpening
          await checkScope(stop)
          return await chains.call(address.workspaceRoot,request,stop,context)
        }
        return await library.call(address.workspaceRoot,request,stop,context)
      } finally {
        jobs.delete(controller)
        if (!jobs.size) pending.delete(agent)
      }
    }
    status=agent=>senses.describe(agent)
    command = invoke
    scope.effect(() => scope.tools.register(senseTool(invoke)))
    scope.effect(() => scope.tools.register(chainTool(invoke)))
    scope.effect(() => scope.tools.register(skillTool(invoke)))
  })
  const cancel = agent => current?.(agent) ?? false
  cancel.offer = (agent,description,subscribe) => {
    if (!grant) throw Error("Pulse observation service is not available")
    return grant(agent,description,subscribe)
  }
  cancel.motionReader=(name,agent,workspace,signal,observation,aliases)=>{
    if(!motionReaders)throw Error("只读应用接口不可用。")
    return motionReaders.bind(name,agent,workspace,signal,observation,false,aliases)
  }
  cancel.describe=agent=>status?.(agent)??""
  cancel.command = (raw,session,agent,signal) => {
    if (!command) throw Error("Pulse sensing unavailable")
    return command(raw,agent,signal,"command",session)
  }
  return cancel
}
