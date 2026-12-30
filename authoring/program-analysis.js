import {recoveryState} from "./program-recovery.js"

// No image access, evaluation or writes. Keep the analysis bounded even when
// many call sites expand the same function. Unknown carries are runtime-typed.
export function reviewCode(p,carry=[],carryTypes={}){
  const issues=[],notes=[],warnings=new Set(),fixed=new Set(),refs=new Set(),effects=new Set()
  let work=0
  function report(where,reason,warning=false){
    const target=warning?notes:issues,key=where+":"+reason
    if(target.length>=10||warnings.has(key))return
    warnings.add(key);target.push({where,reason})
  }
  const built=new Set(["ms","frames","sent","seen","gap","cost","coincide","skew"])
  for(const [k,v] of Object.entries(p.init??{}))if(Array.isArray(v))fixed.add(k)
  const start={types:new Map(Object.keys(p.init??{}).map(k=>[k,fixed.has(k)?"array":"number"])),sample:false,saved:null}
  for(const k of carry){
    const type=Object.hasOwn(carryTypes,k)?carryTypes[k]:"carry"
    if(type!=="carry"&&start.types.has(k)&&start.types.get(k)!==type)
      report("init."+k,"检查点和初始值类型不同："+k+" 是"+(type==="array"?"数组":"数值"))
    start.types.set(k,type)
  }
  const clone=s=>({...s,types:new Map(s.types)})
  const read=(x,s,at,type="number")=>{
    if(typeof x==="string"){
      const name=x.split(".")[0]
      if(Object.hasOwn(p.watch,name)){refs.add(name);if(!s.sample)report(at,"读取信号 "+name+" 前先用 frame 或 await 取图");return}
      if(built.has(name))return
      const got=s.types.get(name)
      if(!got)report(at,"变量 "+name+" 在此路径尚未初始化；请在 init 里明确初值")
      else if(got!==type&&got!=="carry")report(at,"变量 "+name+" 需要"+(type==="array"?"数组":"数值"))
      return
    }
    if(!Array.isArray(x))return
    if(["/","%"].includes(x[0])&&x[2]===0)report(at,"除数不能是零")
    read(x[1],s,at,["at","len"].includes(x[0])?"array":"number");if(x.length===3)read(x[2],s,at)
  }
  const handlerNames=new Set(Object.keys(p.on??{}).map(x=>x.split(".")[0]))
  function visit(body,s,path,depth=0){
    if(depth>20){report(path,"函数调用层数超过上限");return}
    for(const [i,[op,x,y,z,t]] of body.entries()){
      const at=path+"."+(i+1)
      if(++work>4096){report(at,"展开后路径过多，请拆成多个段");return}
      if(op==="set"||op==="clear"){
        if(op==="set")read(y,s,at)
        const type=op==="set"?"number":"array",old=s.types.get(x)
        if(old&&old!==type&&old!=="carry")report(at,"变量 "+x+" 在同一段内改变类型")
        s.types.set(x,type)
      }else if(op==="push"){read(x,s,at,"array");read(y,s,at)}
      else if(op==="if"||op==="while"){
        read(x,s,at);const yes=clone(s),no=clone(s);visit(y,yes,at,depth+1)
        if(op==="if"&&z)visit(z,no,at+"e",depth+1)
        if(op==="while"&&!y.length)report(at,"循环体为空，无法推进")
        if(op==="if"){
          for(const [key,val] of yes.types)if(no.types.get(key)===val)s.types.set(key,val)
          s.sample=yes.sample&&no.sample
        }
        // A loop may execute zero times. Only a checkpoint available on
        // both paths can supply a value to the next stage.
        s.saved=yes.saved&&no.saved?new Map([...yes.saved].filter(([k,type])=>no.saved.get(k)===type)):null
      }else if(op==="frame"){
        if(x!==undefined)read(x,s,at)
        if(typeof x==="number"&&(!Number.isInteger(x)||x<0||x>2000))report(at,"frame 延迟应为 0–2000 的整数")
        if(typeof x==="number"&&x>=(p.gap??450)&&s.sample)report(at,"延迟已超出允许帧间隔")
        s.sample=true
      }else if(op==="pursue"){
        for(const [key,fn] of x){
          refs.add(key);const branch=clone(s);branch.sample=true;visit(p.fn[fn],branch,fn,depth+1)
        }
        s.saved=null;s.sample=false
      }else if(op==="locate"){
        if(s.types.get(x)==="array")report(at,"定位结果必须是数值变量")
        s.types.set(x,"number");refs.add(y);s.sample=true
      }else if(op==="observe"){
        if(s.types.get(x)==="array")report(at,"次数需要数值变量")
        s.types.set(x,"number");refs.add(y);s.sample=false
      }else if(op==="choose"||op==="resolve"){
        if(s.types.get(x)==="array")report(at,"分支编号需要数值变量")
        s.types.set(x,"number");s.sample=true;for(const k of y)refs.add(k)
      }else if(op==="await"){s.sample=true;read(x,s,at)}
      else if(op==="call")visit(p.fn[x],s,x,depth+1)
      else if(op==="send"){
        effects.add(x+"@"+y);if(!s.sample)report(at,"发送前必须取得同窗新帧")
        if(t!==undefined){read(z,s,at);read(t,s,at);for(const v of [z,t])if(typeof v==="number"&&(v<0||v>=1000))report(at,"动态坐标越出画面")}
        if(x==="move"&&z!==undefined&&t===undefined)refs.add(Array.isArray(z)?z[1]:z)
        if(x==="move"&&Array.isArray(z)&&z[0]==="follow"&&z.length===6)read(z[5],s,at)
        if(t===undefined&&Array.isArray(z)&&z[0]==="focus")refs.add(z[1])
        if(t===undefined&&Array.isArray(z)&&z[0]==="pulse")read(z[1],s,at)
        if(x==="drag"&&y===z)report(at,"拖动起点和终点不能相同")
        s.saved=null;s.sample=false
      }else if(op==="ack"){
        s.sample=true;refs.add(x)
        if(["diff","change","motion"].includes(p.watch[x][0]))report(at,"只看到变化，不能确认业务成功。建议增加独立 finish 条件。",true)
      }else if(op==="point")s.saved=new Map(s.types)
      else if(op==="yield"||op==="halt")s.saved=null
    }
  }
  const exit=clone(start);visit(p.code,exit,"code")
  for(const [event,body] of Object.entries(p.on??{})){
    const s=clone(start);s.sample=true;visit(body,s,event)
  }
  if(p.compare)for(const [,here] of p.compare.pairs??[p.compare])refs.add(here)
  for(const k of [p.sync?.[0],p.sync?.[1],p.guard,p.entry?.[0],p.finish?.[0],...(p.veto??[]),...(p.also??[]).map(x=>x[0])])if(k)refs.add(k)
  for(const k of Object.keys(p.watch))if(!refs.has(k)&&!handlerNames.has(k))report("watch."+k,"当前未引用，可减少采样开销",true)
  if((p.limit??0)>0&&!p.finish)report("finish","未设置末段目标条件，请核对实际结果",true)
  return {issues,notes,effects:[...effects],expanded:work,checkpointKeys:[...(exit.saved?.keys()??[])],checkpointTypes:Object.fromEntries(exit.saved??[])}
}

export function explainRun(r){
  const f=r.report??{},{ledger,blocked,pending:uncertain,canRevise}=recoveryState(r),cursor=ledger?.stage??1
  const completed=ledger?f.history.map(s=>s.stage):[]
  if(ledger&&!uncertain&&r.phase==="finished"&&f.reason==="complete")completed.push(cursor)
  const linked=!!r.parts?.[cursor-1]?.program?.compare
  const guidance=linked&&f.reason!=="complete"?"重新读取来源和目标画面，重建交接证据，不能重放已完成步骤。":f.reason==="veto"?"检测到否决条件，请核对报错或取消。":f.reason==="guard"?"持续条件中断，检查目标窗口与参照。":
    f.reason==="handoff-changed"?"切换前的来源条件已失效，请重新观察两个窗口。":f.reason==="finish-timeout"?"结束条件未共同稳定，请核对结果和否决信号。":null
  const stoppedAt=f.failure??null
  return {completed,current:cursor,unattempted:Math.max(0,(f.stages??1)-cursor),uncertain,stoppedAt,guidance,
    missing:Object.entries(f.signals??{}).filter(([,v])=>v.issue).map(([key,v])=>({key,issue:v.issue})).slice(0,8),
    blocked,canReplan:canRevise}
}
