// Canonical comparison is deliberately stricter than comparing JSON field order.
export function stableProgram(value){
  return JSON.stringify(value,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
}

export function explainEffects(program,detail=false){
  const rows=[]
  function walk(block){
    for(const [index,cmd] of block.entries()){
      const [op,gesture,zone,arg]=cmd
      if(op==="send")rows.push({gesture,zone,hold:cmd.length===4&&Array.isArray(arg)&&arg[0]==="pulse"?arg[3]:cmd.length===4&&Number.isInteger(arg)?arg:0,
        ...(cmd.length===4&&Array.isArray(arg)?{control:arg}:{}),
        ...(detail?{
          ...(gesture==="move"&&cmd.length===4&&typeof arg==="string"?{track:arg}:{}),
          ...(cmd.length===5?{coordinates:cmd.slice(3)}:{}),
          receipt:[...block[index+1].slice(1,3),block[index+1][4]??0]
        }:{}),
        destination:gesture==="drag"?arg:null,dynamic:cmd.length===5||gesture==="move"&&cmd.length===4||gesture==="tap"&&Array.isArray(arg)&&arg[0]==="focus"})
      if(op==="if"||op==="while"){walk(cmd[2]);if(cmd[3])walk(cmd[3])}
    }
  }
  walk(program.code);for(const body of Object.values(program.fn??{}))walk(body)
  return rows
}

export function planRepair(run,program){
  const f=run.report,stage=f?.stage??1,current=run.parts?.[stage-1]
  if(!current||!f||f.pending||f.sent!==f.seen||run.discard||run.phase!=="finished"||f.reason==="complete")throw Error("没有可修订的已核对余项。")
  if(current.program.code?.[0]?.[0]==="pursue"||program.code?.[0]?.[0]==="pursue")throw Error("请按原号核对各分支的已发记录，另提仅含余项的新计划。")
  if(current.program.compare||program.compare)throw Error("含跨段对照时，需以新画面重新建立交接证据；不能从中间重放。")
  const prior=current.program,history=f.history??[],used=f.sent-history.reduce((n,h)=>n+h.sent,0)
  if(used<0||history.length!==stage-1||history.some((h,i)=>h.stage!==i+1||h.reason!=="complete"||h.sent!==h.seen))throw Error("段间历史不完整，请核对原号。")
  const capacity=(prior.limit??0)-used
  if((program.limit??0)>capacity||(program.ms??10000)>(prior.ms??10000))throw Error("修订超出本段剩余输入额度或原时限，请缩小范围。")
  if(used&&stableProgram(prior.code)===stableProgram(program.code))throw Error("本段已经执行过输入。请只写剩余指令。")
  if(used&&!f.point)throw Error("已执行的段缺少可用检查点。")
  const before=explainEffects(prior,true).map(stableProgram),after=explainEffects(program,true)
  if(after.some(e=>!before.includes(stableProgram(e))))throw Error("修订不能新增动作、输入区名称、按住时间或动态目标。")
  const sameGoal=(a,b)=>!a||b&&a[0]===b[0]&&a[1]===b[1]&&b[3]>=a[3]
  if(after.length&&(prior.strategy??"auto")!==(program.strategy??"auto"))throw Error("修订不能切换执行策略。")
  if(after.length&&stableProgram(prior.sync)!==stableProgram(program.sync))throw Error("修订不能改变原时序信号组合。")
  if(after.length&&(prior.capture!==program.capture||!prior.capture&&["fast","auto"].includes(prior.profile)!==["fast","auto"].includes(program.profile)))throw Error("修订须保留采集方式。")
  if(after.length){
    const same=(a,b)=>stableProgram(a)===stableProgram(b)
    if(prior.anchor!==program.anchor||!same(prior.zones[prior.anchor],program.zones[program.anchor]))
      throw Error("修订须保留原参照和标定位置。")
    const keys=new Set([prior.guard,prior.entry?.[0],prior.finish?.[0],...(prior.also??[]).map(x=>x[0]),...(prior.veto??[]),...(prior.sync?.slice(0,2)??[])])
    for(const {control,track,receipt} of after){
      keys.add(receipt?.[0]);keys.add(track)
      if(["focus","follow"].includes(control?.[0]))keys.add(control[1])
    }
    for(const k of keys){
      if(!k)continue
      const spec=prior.watch[k],zone=spec?.[1]
      if(!spec||!same(spec,program.watch[k])||spec[0]!=="sound"&&!same(prior.zones[zone],program.zones[zone]))
        throw Error("修订不可改变守卫、目标、时序与回执信号的判定或取景范围。请重新发起并核对。")
    }
    for(const effect of after)for(const k of [effect.zone,effect.destination].filter(Boolean)){
      const previous=prior.zones[k],box=program.zones[k]
      if(!previous||!box||box[0]<previous[0]||box[1]<previous[1]||box[2]>previous[2]||box[3]>previous[3])throw Error("修订不可扩大已核对的输入范围。")
    }
  }
  if(after.length&&prior.proof&&(!program.proof||program.proof[0]<prior.proof[0]||program.proof[1]<prior.proof[1]))throw Error("修订不可减少结果复读次数或间隔。")
  if(after.length&&((prior.veto??[]).some(k=>!program.veto?.includes(k))||prior.guard&&program.guard!==prior.guard||
    !sameGoal(prior.entry,program.entry)||!sameGoal(prior.finish,program.finish)||
    (prior.also??[]).some(([k,v])=>!program.also?.some(([name,state])=>name===k&&state===v))))throw Error("修订须保留原守卫、否决和交接条件。")
  const fields=["zones","watch","init","code","fn","on","tick","gap","profile","strategy","capture","proof","sync","guard","veto","entry","finish","also","anchor","limit","ms"]
  return {stage,used,remainingLimit:capacity,changed:fields.filter(k=>stableProgram(prior[k])!==stableProgram(program[k])),
    laterStages:run.parts.slice(stage).map((s,i)=>({stage:stage+i+1,view:s.view,requiresNewFrame:true})),
    effects:after,authorized:false,dispatched:false}
}
