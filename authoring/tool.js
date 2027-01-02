import {spokenProgress} from "./task-assurance.js"
import { Library, domainSpec } from "./library.js"
import { Observations } from "./streams.js"
import { Senses, senseTool } from "./sense/hub.js"
import { Chains, chainDomain } from "./chains.js"
import {Tasks,taskTool} from "./task-board.js"
import {Programs,programTool} from "./program.js"
import {efficiencyText} from "./stage-journal.js"
import {pageSource} from "./browser.js"
import {featureFeed} from "./sense/features.js"
import {bindAdvisors} from "./sense/ensemble.js"

export function chainTool(invoke){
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

export function skillTool(invoke) {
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
export function mountAuthoring(ctx,inbox,panelClock,panelFor=()=>null,requestScreen) {
  let current, grant, command, status, motionReaders, reviewScene
  ctx.inject(["tools", "storageDomain", "workspaceFiles"], scope => {
    const life = new AbortController()
    const feeds = new Observations()
    const tasks=new Tasks()
    const programs=new Programs(scope,tasks,requestScreen)
    const review=(agent,msg)=>{if(msg.kind==="flow-scene-revision")return programs.voice(agent,msg).catch(()=>{});programs.reviewed(agent,msg);tasks.reviewed(agent,msg)}
    reviewScene=review
    const senses = new Senses(feeds,scope,inbox,panelClock)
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
    const scopedOffer=async(agent,signal,bind)=>{
      if(!(signal instanceof AbortSignal)||!agent?.id||scope.get("agents")?.get(agent.id)!==agent)throw Error("Missing owner or lifetime")
      granting.get(agent)?.abort()
      const guard=new AbortController(),live=AbortSignal.any([signal,life.signal,guard.signal])
      granting.set(agent,guard)
      try{
        const address=await scope.workspaceFiles.scopeOf(agent.id,live);live.throwIfAborted()
        if(address?.sessionId!==agent.id||!address.workspaceRoot||scope.get("agents")?.get(agent.id)!==agent)throw Error("Missing workspace")
        return bind(address.workspaceRoot,live)
      }finally{if(granting.get(agent)===guard)granting.delete(agent)}
    }
    // Only trusted host code receives the producer endpoint, never guest JS.
    scope.provide("pulseObservations", {offer,offerPage:(agent,source)=>programs.attach(agent,source),
      offerEnvironment:(agent,registration)=>scopedOffer(agent,registration.signal,(workspace,life)=>
        senses.environments.offer(agent,workspace,registration,life)),
      offerFeatures:(agent,{contract,read,valid,signal,advisors})=>scopedOffer(agent,signal,(workspace,life)=>{
        const feed=featureFeed(contract,read,valid)
        feed.collect.advisors=bindAdvisors(advisors)
        return feeds.grant(agent,workspace,feed.descriptor,feed.subscribe,feed.collect,feed.validate,undefined,life)
      }),
      async offerBrowser(agent,page,options){
        const source=pageSource(page,options)
        try{return await programs.attach(agent,source)}catch(e){source.close();throw e}
      },registerAudio:entry=>senses.routes.register(entry),
      registerReader:adapter=>senses.readers.register(adapter)})
    let opening,chainOpening
    const pending = new Map(),evaluating=new WeakMap()
    const cancel = agent => {
      granting.get(agent)?.abort()
      const running=programs.clear(agent)
      const armed=tasks.clear(agent)||running||!!senses.describe(agent)
      senses.revoke(agent)
      inbox?.stop(agent)
      feeds.revoke(agent)
      const jobs = pending.get(agent)
      if (!jobs) return armed
      for (const c of jobs) c.abort()
      return true
    }
    current = cancel
    scope.effect(() => async () => {
      life.abort()
      tasks.close()
      await programs.close()
      if(reviewScene===review)reviewScene=undefined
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
    scope.on("agent/inbox/inserted",({agent,message})=>{
      if(message?.source?.kind==="user"){programs.interrupt(agent);evaluating.get(agent)?.abort();senses.environments.interrupt(agent)}
    })
    async function invoke(request, agent, signal, kind="skill", session) {
      if (!agent?.id) throw Error("Missing session")
      const controller = new AbortController()
      const stop = AbortSignal.any([controller.signal, life.signal, signal].filter(Boolean))
      const jobs = pending.get(agent) ?? new Set()
      pending.set(agent, jobs)
      jobs.add(controller)
      try {
        const verify=kind==="command"&&(request==="verify"||request.startsWith("verify "))
        if(verify){
          senses.revokeLink(agent);senses.receipts.revoke(agent);senses.webSteps.revoke(agent)
          return await senses.verification.command(request,agent,undefined,stop)
        }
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
        if(kind==="flow-link"&&(request.action==="scene-check"||request.action.startsWith("task-"))){
          const panel=panelFor(agent)
          if(!panel?.scene||panel.roleRoot!==address.workspaceRoot)return {data:{issue:"binding"}}
          return {data:tasks.local(agent,address.workspaceRoot,panel.scene,request)}
        }
        if(kind==="flow-link")return await senses.link(request,agent,address.workspaceRoot,stop)
        if(kind==="follow-templates"||kind==="program"||kind==="task"||kind==="voice-advice"||kind==="continue-review"){
          const verify=async()=>{
            const fresh=await scope.workspaceFiles.scopeOf(agent.id,stop)
            stop.throwIfAborted()
            if(fresh?.sessionId!==agent.id||fresh.workspaceRoot!==address.workspaceRoot){
              programs.clear(agent);tasks.clear(agent);throw Error("任务所属工作区已变化。")
            }
          }
          const panel=panelFor(agent)
          if(panel?.scene?.available&&panel.roleRoot!==address.workspaceRoot){
            tasks.clear(agent);panel.scene.close();throw Error("面板不属于当前工作区，请重新打开并共享。")
          }
          const owned={agent,workspace:address.workspaceRoot,feeds,session:panel,verify,currentPanel:()=>panelFor(agent),
            sample:(spec,signal)=>senses.invoke(spec,agent,address.workspaceRoot,signal),llm:scope.get("llm"),attachments:scope.get("attachments")}
          if(kind==="follow-templates"){
            if(panel?.follow?.current?.root!==address.workspaceRoot||panel.follow.current.done)throw Error("观察已结束。")
            return (await programs.invoke({action:"match",query:request.slice(0,100)},owned,stop)).matches
          }
          if(kind==="program")return await programs.invoke(request,owned,stop)
          if(programs.observing(agent)&&request.action!=="status")throw Error("画面程序已占用当前通道。请先核对运行结果。")
          if(kind==="continue-review"){
            if(!panel?.scene?.advisor?.followThrough||panel.scene.link!==request.lease)return {ignored:true}
            return await tasks.invoke({action:"pursue"},{...owned,resume:request},stop)
          }
          if(kind==="voice-advice"){
            if(panel?.scene?.link!==request.lease||!panel.scene.advisor?.talk)throw Error("问答共享已结束。")
            const state=await tasks.invoke({action:"status"},owned,stop)
            if(request.local==="changes"){
              if(state.editing||state.advisor?.thinking||state.needsReview?.length||state.progress?.canFollow)
                return {local:"请先核对上次操作或当前草稿。",requests:0,dispatched:false}
              const report=await tasks.invoke({action:"survey",...(state.version?{version:state.version}:{})},owned,stop)
              const c=report.changes
              await verify();stop.throwIfAborted()
              if(panel.scene.link!==request.lease||!panel.scene.advisor?.talk)throw Error("原语音共享已结束。")
              const local=report.warning||report.alertCount?"现场有提示或警示，请先检查原窗口。":
                c.baseline?"刚建立当前控件基线，再说问变化可对照下一次读数。":
                !c.added&&!c.removed&&!c.changed&&!c.renumbered?"本次共享控件未发现变化，不能据此判断业务结果。":
                "与上次控件读数相比，新增 "+c.added+" 项，消失 "+c.removed+" 项，状态或描述变化 "+c.changed+" 项，重新编号 "+c.renumbered+" 项。"
              return {local,requests:0,dispatched:false}
            }
            if(["progress","next"].includes(request.local)){
              await verify();stop.throwIfAborted()
              if(panel.scene.link!==request.lease||!panel.scene.advisor?.talk)throw Error("原语音共享已结束。")
              return {local:spokenProgress(state,request.local),requests:0,authorized:false,dispatched:false}
            }
            return await tasks.invoke({action:"reason",intent:request.question,...(state.version?{version:state.version}:{})},{...owned,voice:true,voiceEpisode:request.episode===true,turn:request.turn,followUp:request.followUp??null},stop)
          }
          return await tasks.invoke(request,owned,stop)
        }
        if (kind==="sense") {
          if(request.action==="fuse"||request.action==="simulateStep"||
             typeof request.action==="string"&&request.action.startsWith("environment")&&!["environmentPlan","environmentStatus"].includes(request.action)){
            if(evaluating.has(agent))throw Error("当前观察或仿真仍在处理。")
            evaluating.set(agent,controller)
          }
          try{
            const follow=panelFor(agent)?.follow,observation=follow?.current
            const response=await senses.invoke(request,agent,address.workspaceRoot,stop)
            stop.throwIfAborted()
            if(request.action==="sample"&&request.mode==="window"&&(!request.channels||request.channels.includes("audio"))&&response?.episode)
              follow?.audioSummary?.(response.episode,address.workspaceRoot,observation)
            return response
          }finally{if(evaluating.get(agent)===controller)evaluating.delete(agent)}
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
    status=agent=>programs.observing(agent)?"Pulse · 画面程序运行中或有未决输入。请查 pulse_program status；/pulse stop 仅停发后续动作。":senses.describe(agent)
    command = invoke
    scope.effect(() => scope.tools.register(senseTool(invoke)))
    scope.effect(() => scope.tools.register(taskTool(invoke)))
    scope.effect(() => scope.tools.register(programTool(invoke)))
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
  cancel.reviewScene=(agent,msg)=>reviewScene?.(agent,msg)
  cancel.describe=agent=>status?.(agent)??""
  cancel.efficiency=async(agent,signal)=>{
    if(!command)throw Error("Pulse 未就绪")
    return efficiencyText(await command({action:"efficiency"},agent,signal,"program"))
  }
  cancel.continueReview=(agent,request,signal)=>command?.(request,agent,signal,"continue-review")
  cancel.askScene=(agent,request,signal)=>command?.(request,agent,signal,"voice-advice")
  cancel.followTemplates=(agent,query,signal)=>command?.(query,agent,signal,"follow-templates")
  cancel.flowLink=(agent,request,signal)=>{
    if(!command)throw Error("Pulse observation service is not available")
    return command(request,agent,signal,"flow-link")
  }
  cancel.command = (raw,session,agent,signal) => {
    if (!command) throw Error("Pulse sensing unavailable")
    return command(raw,agent,signal,"command",session)
  }
  return cancel
}
