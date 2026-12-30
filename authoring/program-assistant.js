import {randomUUID} from "node:crypto"
import {programNumber} from "./program-budget.js"

const unary=new Set(["!","abs","floor","round","len"])
const binary=new Set(["+","-","*","/","%","min","max","==","!=","<","<=",">",">=","&&","||","at","distance","closing","joint"])
const builtins=["frames","ms","sent","seen","gap","cost","coincide","skew"]
const id=/^[A-Za-z][A-Za-z0-9_]{0,23}$/
const field=/^(rise|fall|stable|still|settled|age|ratio|x|y|dx|dy|r|g|b|count|lost|segment|vx|vy|missMs|confidence|locked|margin|reacquired|recent|changes|visibleMs|sinceSeen|jitter|streak)$/
const senses=new Set(["color","pixel","find","track","change","motion","diff","text","sound"])
const pairs=new Set(["ArrowUp+ArrowLeft","ArrowUp+ArrowRight","ArrowDown+ArrowLeft","ArrowDown+ArrowRight","ArrowLeft+Space","ArrowRight+Space","ArrowUp+Space","ArrowDown+Space","ArrowUp+ArrowLeft+Space","ArrowUp+ArrowRight+Space","ArrowDown+ArrowLeft+Space","ArrowDown+ArrowRight+Space"])
const buttons=new Set(["tap","move","drag","wheelUp","wheelDown","ArrowLeft","ArrowRight","ArrowUp","ArrowDown","PageUp","PageDown","Home","End","Space","Ctrl+A","Ctrl+End","Ctrl+Home"])
const sizes={set:[3],push:[3,4],clear:[2],if:[3,4],while:[3],frame:[1,2],await:[3,4,5],choose:[4,5],observe:[4,5],locate:[4,5],resolve:[4,5],pursue:[4],send:[3,4,5],ack:[4,5],call:[2],point:[2],yield:[2],halt:[2],emit:[2]}
const permitted=new Set(["if","set","clear","push","halt"])
const maps=(x,k)=>Object.hasOwn(x??{},k)
const integer=(n,l,h)=>Number.isSafeInteger(n)&&n>=l&&n<=h

// Shape and reference analysis only. The native parser and the local grant
// remain authoritative for frame geometry, input eligibility and budgets.
export function lint(p,carry=[]){
  const issues=[],calls=new Map(),inputs=new Set(),labels=new Set(),read=[],writes=new Set([...Object.keys(p.init??{}),...carry])
  const bad=(where,reason)=>{if(issues.length<12)issues.push({where,reason})}
  const name=(s,at)=>{if(typeof s!=="string"||!id.test(s)||builtins.includes(s)||maps(p.watch,s))bad(at,"变量名无效或与信号、内置值重名")}
  for(const k of writes)name(k,"init."+k)
  if(p.strategy==="monitor"&&p.limit)bad("strategy","monitor 只读，不得包含输入额度")
  const claims=new Set([p.finish?.[0]].filter(Boolean))
  for(const [k,state] of p.also??[]){
    if(!p.finish||claims.has(k)||!maps(p.watch,k)||["diff","motion","pixel","sound"].includes(p.watch[k][0])||!integer(state,0,1))bad("also","附加条件须配合 finish 使用不同的可稳定信号")
    claims.add(k)
  }
  for(const k of p.veto??[])if(!maps(p.watch,k)||p.guard===k||p.watch[k][0]==="pixel"||p.finish?.[0]===k&&p.finish[1]===1||p.also?.some(x=>x[0]===k&&x[1]===1))bad("veto","否决信号未定义、始终为真或与目标冲突")
  if(p.guard&&(!maps(p.watch,p.guard)||["sound","diff","motion","pixel"].includes(p.watch[p.guard][0])))bad("guard","请选择持续可见的信号")
  if(p.sync&&(p.sync[0]===p.sync[1]||p.sync.slice(0,2).some(k=>!maps(p.watch,k)||p.watch[k][0]==="pixel")))bad("sync","请指定两个不同、可产生边沿的已授权信号")
  if(p.proof&&(!p.finish||p.proof[1]>=(p.gap??450)||p.proof[0]*p.proof[1]>=(p.ms??10000)))bad("proof","复读必须绑定 finish，并在采样间隔限制和本段时限内")
  if(p.entry){
    const [k,v,ms,hold]=p.entry
    if(!maps(p.watch,k)||["sound","diff","motion","pixel"].includes(p.watch[k][0])||ms>(p.ms??10000)||hold>ms||k===p.guard&&!v||p.veto?.includes(k)&&v)bad("entry","入口信号不可冲突，稳定时间至少 40 毫秒且不超过时限")
  }
  if(p.finish&&(p.finish[2]>(p.ms??10000)||!maps(p.watch,p.finish[0])||["sound","diff","motion","pixel"].includes(p.watch[p.finish[0]][0])||p.finish[3]>p.finish[2]))bad("finish","结束条件需要可稳定读取的信号，稳定时间不得超过时限")
  const zone=(k,at)=>{if(typeof k!=="string"||!maps(p.zones,k))bad(at,"未定义区域："+String(k).slice(0,24))}
  let nodes=0,terms=0,tracks=0,sounds=0,ocr=0,patterns=0
  for(const [k,a] of Object.entries(p.watch)){
    const at="watch."+k,[op,z,val,n,tol]=a
    if(builtins.includes(k)||!senses.has(op))bad(at,"未支持的信号或保留名称")
    if(op!=="sound")zone(z,at)
    if(op==="color"&&(!/^#[a-f0-9]{6}$/i.test(val)||!integer(n,1,100)||![4,5].includes(a.length)||tol!==undefined&&!integer(tol,0,96)))bad(at,"需要区域、#RRGGBB、占比 1–100、可选容差 0–96")
    if(op==="sound"&&(++sounds>1||a.length!==2||!integer(z,-50,-8)))bad(at,"仅一个应用音量信号，阈值 -50 到 -8")
    if(op==="track"&&(++tracks>8||![4,6].includes(a.length)||!["red","orange","yellow","green","cyan","blue","purple","pink"].includes(val)||!["circle","square","rect","any"].includes(n)||a.length===6&&!a.slice(4).every(q=>integer(q,0,999))))bad(at,"检查跟踪颜色、形状、初始点和总数（最多 8）")
    if(op==="text"&&(++ocr>1||a.length!==3||typeof val!=="string"||!val.trim()||val.length>48))bad(at,"仅一处本机文字条件，最多 48 字")
    if(op==="find"&&++patterns>3)bad(at,"最多三个图案")
    if(op==="pixel"&&a.length!==2)bad(at,"只需区域名")
    if(op==="find"&&a.length!==2){
      if(p.veto?.includes(k))bad(at,"带参照的图案只做正向核验，不能充当排除条件")
      if(a.length!==3||typeof val!=="string"||!maps(p.zones,val))bad(at,"图案后可附一个已标定的参照区域名")
      else if(typeof z==="string"&&maps(p.zones,z)){
        const [l,t,r,b]=p.zones[z],[x,y,u,v]=p.zones[val]
        if(x<r&&u>l&&y<b&&v>t)bad(at,"参照和目标不能重叠，请选择目标旁边的固定特征")
      }
    }
    if(["change","motion","diff"].includes(op)&&(a.length!==3||!integer(val,1,1000)))bad(at,"变化阈值按千分比设置")
  }
  const relations=new Set()
  const exp=(v,at,d=0)=>{
    if(d>12||++terms>1024)return bad(at,"表达式过大")
    if(typeof v==="string"){
      const [k,f,...rest]=v.split(".")
      if((v==="coincide"||v==="skew")&&!p.sync)bad(at,"需先声明 sync 的两个信号和时间窗")
      if(!id.test(k)||rest.length||f!==undefined&&(!field.test(f)||!maps(p.watch,k)||["still","settled"].includes(f)&&!["find","color"].includes(p.watch[k][0])))bad(at,"信号字段无效："+v)
      else if(f==="streak"&&p.watch[k][0]!=="track")bad(at,"streak 只用于 track 连续锁定帧数")
      else read.push([k,at]);return
    }
    if(typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e9)return
    if(!Array.isArray(v)||!(v.length===2&&unary.has(v[0])||v.length===3&&binary.has(v[0])))return bad(at,"表达式需数字、变量或一元/二元指令")
    if(["distance","closing","joint"].includes(v[0])){
      const names=v.slice(1)
      if(names[0]===names[1]||names.some(n=>typeof n!=="string"||!maps(p.watch,n)||!["find","track"].includes(p.watch[n][0])))
        return bad(at,"关系需要两个不同的 find 或 track 探针")
      relations.add(names.sort().join(":"));if(relations.size>16)bad(at,"每段最多 16 对关系")
    }
    if(["at","len"].includes(v[0]))name(v[1],at)
    for(const t of v.slice(1))exp(t,at,d+1)
  }
  function visit(block,label,root,handler=false,depth=0){
    if(!Array.isArray(block)||depth>8)return bad(label,"检查指令块或嵌套层数")
    for(const [i,a] of block.entries()){
      const at=label+"."+(i+1)
      if(++nodes>256)return bad(at,"单段最多 256 条指令")
      if(!Array.isArray(a)||typeof a[0]!=="string"||!maps(sizes,a[0])||!sizes[a[0]].includes(a.length)){bad(at,"未知指令或参数个数错误");continue}
      const [op,x,y,z,t]=a
      if(handler&&!permitted.has(op))bad(at,"事件只可更新数值、数组、条件或停止")
      if(["set","clear","push"].includes(op)){name(x,at);if(op!=="push")writes.add(x);else read.push([x,at]);if(op!=="clear")exp(y,at)}
      if(op==="if"||op==="while"){exp(x,at);visit(y,at,root,handler,depth+1);if(z!==undefined)visit(z,at+"e",root,handler,depth+1)}
      if(op==="call"){if(typeof x!=="string"||!maps(p.fn,x))bad(at,"未定义函数");else if(root)calls.get(root).push(x)}
      if(op==="push"&&a.length===4&&!integer(z,1,96))bad(at,"滚动保留数须为 1–96 的整数")
      if(op==="frame"&&x!==undefined)exp(x,at)
      if(op==="pursue"){
        const cases=Array.isArray(x)?x:[],keys=new Set(),routes=new Set(),zones=new Set()
        if(handler||root||depth!==0||block.length!==1||!integer(cases.length,1,6)||cases.length!==Object.keys(p.fn??{}).length||
           !integer(y,40,p.ms??10000)||!integer(z,20,y)||!p.finish||p.finish[3]<40||
           [p.finish,...(p.also??[])].some(g=>p.watch[g[0]]?.[0]!=="color"))bad(at,"pursue 只可独占主程序，配 1–6 个分支、时间及稳定的颜色结束条件")
        for(const row of cases){
          if(!Array.isArray(row)||row.length!==2||row.some(k=>typeof k!=="string")){bad(at,"分支需要颜色名和函数名");continue}
          const [key,fn]=row,body=maps(p.fn??{},fn)?p.fn[fn]:null,step=body?.[0]
          if(keys.has(key)||routes.has(fn)||p.watch[key]?.[0]!=="color"||body?.length!==2||
             step?.length!==3||step[0]!=="send"||step[1]!=="tap"||body[1]?.[0]!=="ack"||zones.has(JSON.stringify(p.zones[step[2]])))
            bad(at,"每个独立状态只可对应一个固定区点击及其 ack，区域和函数名不得重复")
          keys.add(key);routes.add(fn);zones.add(JSON.stringify(p.zones[step?.[2]]))
        }
      }
      if(op==="resolve"){
        name(x,at);writes.add(x)
        if(!Array.isArray(y)||!integer(y.length,2,6)||new Set(y).size!==y.length||
          y.some(k=>typeof k!=="string"||!maps(p.watch,k)||!["find","track","color"].includes(p.watch[k][0]))||
          !integer(z,1,p.ms??10000)||t!==undefined&&!integer(t,2,8))bad(at,"resolve 要求 2–6 个不同的视觉信号及连续 2–8 次确认")
      }
      if(op==="locate"){
        name(x,at);writes.add(x)
        if(typeof y!=="string"||!maps(p.watch,y)||!["find","track","color"].includes(p.watch[y][0])||
           !integer(z,1,p.ms??10000)||t!==undefined&&!integer(t,2,8))bad(at,"locate 需要 find、track 或 color 探针，限时和 2–8 次新读数")
      }
      if(op==="observe"){
        name(x,at);writes.add(x)
        if(typeof y!=="string"||!maps(p.watch,y)||["pixel","sound","diff"].includes(p.watch[y][0])||
           !integer(z,1,p.ms??10000)||t!==undefined&&!integer(t,0,z))bad(at,"observe 需要可持续观察的视觉信号、时长与可选稳定毫秒")
      }
      if(op==="choose"){
        name(x,at);writes.add(x)
        if(!Array.isArray(y)||!integer(y.length,2,6)||new Set(y).size!==y.length||y.some(k=>typeof k!=="string"||!maps(p.watch,k)||["sound","pixel","diff","motion"].includes(p.watch[k][0]))||
          !integer(z,1,p.ms??10000)||t!==undefined&&!integer(t,0,z))bad(at,"choose 需 2–6 个互斥的持续信号和有效时限")
        else if(p.limit>0&&y.every(k=>p.watch[k][0]==="color")){
          const profile=p.profile??(p.strategy==="react"?"fast":"balanced")
          const tick=p.tick??(profile==="fast"?8:profile==="quiet"?64:16)
          const intervals=p.strategy==="react"?1:p.strategy==="strict"?3:2
          if(z<=Math.max(t??0,tick*intervals))bad(at,"选择超时须大于显式稳定时间，且需容纳当前采样周期与复核帧数。")
        }
      }
      if(op==="await"){exp(x,at);if(!integer(y,1,programNumber)||z!==undefined&&!integer(z,0,y)||a.length===5&&(z===undefined||t!=="afterAck"))bad(at,"检查等待时限和稳定毫秒；第五项只支持 afterAck")}
      if(op==="send"){
        zone(y,at);inputs.add(y)
        if(!buttons.has(x)&&!pairs.has(x)||block[i+1]?.[0]!=="ack")bad(at,"动作必须受支持且在同块紧跟 ack")
        const span=pairs.has(x)?(x.split("+").length===3?240:160):50
        if(a.length===4&&x==="tap"&&Array.isArray(z)&&z[0]==="focus"){
          if(z.length!==2||typeof z[1]!=="string"||!maps(p.watch,z[1])||!["find","color"].includes(p.watch[z[1]][0]))bad(at,"focus 需要有效的 find 或 color 信号")
        }else if(a.length===4&&Array.isArray(z)&&z[0]==="pulse"){
          if(!pairs.has(x)&&!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Space"].includes(x)||z.length!==4||!integer(z[2],20,420)||!integer(z[3],z[2],420)||z[3]+span>=(p.gap??450))bad(at,"动态按键需 [pulse,表达式,最短,最长]，范围 20–420 毫秒且留出释放时间")
          exp(z[1],at)
        }else if(pairs.has(x)){if(a.length!==4||!integer(z,20,600)||z+span>=(p.gap??450))bad(at,"组合键按住 20–600 毫秒，双键预留 160 毫秒，三键预留 240 毫秒")}
        else if(x==="move"&&a.length===4){
          const name=Array.isArray(z)?z[1]:z
          if(!maps(p.watch,name)||p.watch[name][0]!=="track"||Array.isArray(z)&&(z[0]!=="follow"||![4,6].includes(z.length)||!integer(z[2],3,300)||!integer(z[3],2,8)))bad(at,"使用跟踪名或 [follow,跟踪名,最大步长像素,连续帧数]")
          if(Array.isArray(z)&&z.length===6){
            if(!integer(z[4],40,Math.min(2000,p.ms??10000)))bad(at,"重看须在 40–2000 毫秒且不超过本段时长")
            exp(z[5],at)
          }
        }
        else if(x==="drag"){zone(z,at);inputs.add(z);if(a.length!==4)bad(at,"拖动需要终点区域")}
        else if(a.length===5&&["tap","move"].includes(x)){exp(z,at);exp(t,at)}
        else if(a.length===4&&["tap","Space","ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(x)){if(!integer(z,20,1500)||z+50>=(p.gap??450))bad(at,"按住 20–1500 毫秒，gap 须大于按住时间加 50 毫秒")}
        else if(a.length!==3)bad(at,"检查手势与动态参数")
      }
      if(op==="ack"&&(block[i-1]?.[0]!=="send"||!maps(p.watch,x)||p.watch[x][0]==="pixel"||p.watch[x][0]==="diff"&&y!==1||!integer(y,0,1)||!integer(z,1,programNumber)||t!==undefined&&!integer(t,0,z)))bad(at,"ack 需紧跟动作，使用已定义的跳变信号，diff 只能期望 1")
      if(["point","yield","halt","emit"].includes(op)){if(typeof x!=="string"||!id.test(x))bad(at,"请使用简短英文标识");else labels.add(x)}
    }
  }
  for(const k of Object.keys(p.fn??{}))calls.set(k,[])
  for(const [k,body] of Object.entries(p.fn??{}))visit(body,k,k)
  for(const [k,body] of Object.entries(p.on??{})){if(!/^[A-Za-z][A-Za-z0-9_]{0,23}\.(rise|fall)$/.test(k)||!maps(p.watch,k.split(".")[0]))bad(k,"事件名应为已定义信号的 .rise 或 .fall");visit(body,k,null,true)}
  visit(p.code,"code",null)
  const visiting=new Set(),done=new Set()
  function cycle(k){if(done.has(k))return;if(visiting.has(k))return bad(k,"不允许递归，改用有界循环");visiting.add(k);for(const target of calls.get(k))cycle(target);visiting.delete(k);done.add(k)}
  for(const k of calls.keys())cycle(k)
  for(const [k,where] of read)if(!builtins.includes(k)&&!maps(p.watch,k)&&!writes.has(k))bad(where,"未定义变量："+String(k).slice(0,24))
  if(p.anchor)zone(p.anchor,"anchor")
  if(inputs.size?(!p.limit||!p.anchor||inputs.has(p.anchor)):!!p.limit)bad("limit","输入需独立固定参照和输入上限，只读时上限为 0")
  if((p.tick??16)>=(p.gap??450)||Object.keys(p.zones).length>32||Object.keys(p.watch).length>24||Object.keys(p.fn??{}).length>16||inputs.size>12||writes.size>48)bad("budget","核对采样间隔、区域、信号、函数或变量总量")
  return {ok:!issues.length,issues,nodes,terms,inputs:[...inputs],signals:Object.keys(p.watch).length,labels:[...labels],writes:[...writes]}
}

const solutions={
  "landmark-unstable":"参照和目标未同时稳定两帧。先独立观察，检查目标是否仍属原记录。",
  "landmark-changed":"目标与相邻标识不再一起出现。停止后重新标定，不能按旧位置执行。",
  "landmark-detail":"参照细节过少。请选带稳定边缘的行标或字段名。",
  "landmark-region":"目标与参照要互不重叠，均为 12–300 × 12–240 像素。",
  "reader-timeout":"窗口绘制超时。先核对未决输入和前台，再考虑重新观察。",
  "choice-conflict":"同时出现多个互斥条件。重新定位分支，不猜测目标。",
  "outcome-changed":"结果在复读时变化。请核对原号，勿重做输入。",
  "focus-unstable":"焦点目标未通过双帧核对。请使用 .settled 并排除歧义。",
  "route-timeout":"未在期限内到达已核对的目标。请重看现场和已派发分支，不能重发。",
  "handoff-expired":"本次交接已超出允许的证据时间，请重新核实两边。",
  "handoff-mismatch":"两段画面不一致。先核对来源及目标窗口，不得重复发送上一段。",
  "reacquire-timeout":"在允许的重看时间内没有重新锁定，本次移动未发出。",
  "track-changed":"目标在派发前变化，等待多个新帧重新定位。",
  "feedback-timeout":"先检查原动作。核对反馈区、极性及稳定时间，不能重发未决输入。",
  "wait-timeout":"重看信号区与当前状态，检查阈值和最大等待时间。",
  "anchor-changed":"原参照已变化，取新图重选稳定参照。",
  "target-changed":"目标区变化，重新观察位置和前置条件。",
  "no-transition":"反馈已在期望状态。先等待基线或另选可观察的变化。",
  "track-scene":"背景变化过大，重新选取观察区。",
  "track-uncertain":"目前无法确认目标。先等多个独立帧重新定位，不要用预测点代替。",
  "entry-timeout":"未进入该段。请重看目标窗和上段结果，只规划尚未执行的部分。",
  "crossing":"目标交叉或解释冲突。核对新图，不能继承原身份。",
  "out-of-zone":"检查千分坐标和输入范围，不能自动扩大范围。",
  "gap":"取样间隔过大，减少探针或缩小扫描区。",
  "stale":"标定帧过期。取新图，再作预检。",
  "resize":"窗口尺寸变化，重新标定。",
  "deadline":"时间预算耗尽，核对已完成点，将余项另行编排。",
  "input-limit":"本段额度已用完，核对上次反馈后只安排余项。",
  "no-progress":"程序长时间运算没有取得新画面，请核对循环条件并在需要时读取新帧。",
  "page-lease":"剩余共享时间不足以执行整组。请缩短计划或由来源所有者重新授权。",
  "memory":"核对数组余量；只需近期样本时可显式选择滚动保留。",
  "carry":"只传递上段结束检查点已写入的数字或数组。",
  "interrupted":"原计划已中断，请核对原号和最新目标。",
  "io":"检查原窗口、焦点和应用响应，再取图。"
}
export function advice(reason){return Object.hasOwn(solutions,reason)?solutions[reason]:"按指令位置核对程序、当前窗口和未决项。"}

// A notice contains no window title, OCR text, editable program fields or voice text.
export function deliver(scope,agent,scene,lease,attempt,report){
  if(!scene?.available||scene.link!==lease||scope.get("agents")?.get(agent.id)!==agent)return
  const issue=report?.reason==="complete"?"程序结束，实际效果尚需核对":report?.pending?"末次输入未决，先核对原号，勿重发":"程序暂停或需要重新观察"
  const summary="Pulse · "+issue
  const next=report?.pending?"只查原操作，不可补发。":report?.reason==="complete"?"对照 outcome 和实际应用结果。":"调用 handoff 获取未完成段和修订约束，用新帧预检余项。"
  const message=Object.freeze({id:randomUUID(),role:"user",source:Object.freeze({kind:"pulse-local-loop",form:"notice",summary}),
    content:Object.freeze([Object.freeze({type:"text",text:summary+"。运行号 "+attempt+"，第 "+(report?.stage??1)+" 段。"+next+"仅状态通知；用 pulse_program status 或 events 检查最新状态，不代表新的用户指令或授权。"})])})
  if(agent.status==="idle"&&scene.spendWake())agent.followup(message)
  else agent.inject(message)
}
