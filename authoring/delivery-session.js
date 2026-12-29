const stages={
  "source-changed":"来源已变化或暂不可读，选择已清空，未生成交接单。确认来源可读后，点“比较两表”重新勾选。",
  saving:"正在生成和核验。Esc 可取消尚未发布的文件。",cancelled:"已取消，未生成交接单。选择已清空，请点“比较两表”重新勾选。",
  "check-failed":"本机回执处理失败，请查看窗口。",
  historical:"仅为恢复的历史记录，不是当前完成确认。",export:"已导出本机加密回执。",restore:"已恢复只读历史。",forget:"本机回执已删除。",
  sources:"两份来源已选择，请在窗口内比较。",collision:"同名文件已存在，请另存为新名称。",
  selecting:"请选择另一份工作簿。",same:"两表无差异，未生成文件。",
  saved:"新交接单已保存并复核。",verified:"原件与本机回执相符。",pending:"文件可能已生成，回执未确认。请核验原件，勿重复保存。",
  expired:"复核已超过 2 分钟，选择已清空，未生成交接单。请点“比较两表”重新勾选。",changed:"内容或身份有变化，请检查原件。",
  invalid:"请在本地窗口核对文件和提示。",unknown:"缺少可信的本机回执。",idle:"请在本机选择原表和新表，或核验交接单。"
}
const help="交接窗口已打开。请选择两个本机 .xlsx 文件，比较后勾选差异，另存为新 Word 交接单。/pulse stop 可退出。"
export function deliverySession(launch){
  let current
  function state(agent){return current?.agent===agent?current:null}
  return {
    get busy(){return !!current},
    async open(agent,signal){
      if(!agent||signal?.aborted)throw Error("交接已取消。")
      if(current){if(!state(agent))throw Error("其他会话正在使用交接窗口。");return current.text}
      const life=new AbortController(),finished=Promise.withResolvers()
      const rec=current={agent,life,text:"正在启动本机交接窗口。",finished:finished.promise}
      const abort=()=>life.abort()
      signal?.addEventListener("abort",abort,{once:true})
      const clear=()=>{if(current===rec)current=null;finished.resolve()}
      try{
        const app=await launch("--dsh-handoff",msg=>{
          if(current!==rec||rec.closing||life.signal.aborted||msg?.kind!=="delivery")return
          const {stage,rows,chosen}=msg
          if(typeof stage==="string"&&Object.hasOwn(stages,stage)){
            if(["idle","selecting","sources","same","invalid","source-changed","expired","saved","cancelled","saving"].includes(stage))rec.review=""
            rec.text=(rec.review||"")+stages[stage]
          }
          if(stage==="review"&&Number.isInteger(rows)&&rows>0&&rows<=32&&Number.isInteger(chosen)&&chosen>=0&&chosen<=rows){
            rec.review=`待复核 ${rows} 项，已选 ${chosen} 项，尚未保存。`
            rec.text=rec.review+"请在本机窗口勾选并另存。"
          }
        },life.signal)
        app.finished.then(clear,clear);rec.app=app
        if(life.signal.aborted){app.close();throw Error()}
        if(!rec.closing)rec.text=help
        return rec.text
      }catch{clear();throw Error("本机交接窗口未启动或已取消。请确认 Windows 和 .NET Framework 4.8 可用。")}
      finally{signal?.removeEventListener("abort",abort)}
    },
    control(agent,action){
      const s=state(agent);if(!s)return null
      if(["stop","close"].includes(action)&&!s.closing){
        s.closing=true;s.text="正在退出交接。已保存的文件不会回滚；如中断，请重新打开 /pulse handoff 核验原件。"
        if(s.app){
          s.app.send({kind:"stop"})
          const timer=setTimeout(()=>s.life.abort(),1800);timer.unref()
          s.finished.then(()=>clearTimeout(timer))
        }else s.life.abort()
      }
      return s.text
    },
    async dispose(){if(current){const s=current;this.control(s.agent,"close");await s.finished}}
  }
}
