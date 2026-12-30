// Shared by the live registrations and the offline, declaration-only audit.
export function controlTool(control){
  return {
    name:"pulse_control",description:"查看或关闭本会话 Pulse 面板或交接窗口；stop/close 也会取消本会话的技能试跑。不能授权或提交桌面操作。",
    parameters:{type:"object",additionalProperties:false,properties:{action:{type:"string",enum:["status","stats","stop","close"]}},required:["action"]},
    output:{schema:{type:"string"},render:(_,text)=>[{type:"text",text}]},
    async execute({action},{agent}) {
      if (!agent || !["status","stats","stop","close"].includes(action)) throw Error("需要当前会话和有效动作")
      return control(agent,action)
    }
  }
}

export function ruleTool(invoke){
  return {name:"pulse_rule",host:"independent",timeoutMs:5000,
    description:"Read-only historical advice: recommend with profile speed, balanced or quiet. For workspace rules start with list; Synthetic diagnostics: receiptProbe, takeoverProbe, networkProbe (reconnect), outcomeProbe (no receipt); eventProbe tests timed Chinese conditions, optionally stress:dropOne. No capture or actions; user starts after preview.",
    parameters:{type:"object",required:["action"],additionalProperties:false,properties:{
      action:{type:"string",enum:["list","recommend","read","eventProbe","receiptProbe","takeoverProbe","networkProbe","outcomeProbe","probe","draft","test","activate","rollback","disable","remove"]},
      sample:{type:"object"},names:{type:"array",items:{type:"string"}},condition:{type:"string"},stress:{type:"string",enum:["dropOne"]},context:{type:"boolean",description:"For recommend only: include the guarded timing policy."},profile:{type:"string",enum:["speed","balanced","quiet"]},id:{type:"string"},base:{type:"string"},rev:{type:"integer"},rule:{type:"object"},frames:{type:"array",items:{type:"object"}},tests:{type:"array",items:{type:"object"}}}},
    output:{schema:{type:"object"},render:(_,v)=>[{type:"text",text:JSON.stringify(v)}]},
    execute:(args,{agent,signal})=>invoke(args,agent,signal)
  }
}
