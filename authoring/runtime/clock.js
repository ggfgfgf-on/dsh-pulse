import {now} from "../sense/native.js"
import {catalog,inspectPack} from "./pack.mjs"
import {policies,isAuto,basisLabels,validDecision} from "./modes.js"
import {launchInference} from "./process.js"

const messages={idle:"等待选窗预览",off:"已卸载，按固定间隔预览",loading:"正在加载，暂用固定间隔",
  ready:"已就绪，等待画面",ok:"模型调度中",weak:"线索不足，按固定间隔预览",busy:"上一帧尚未返回",
  timing:"帧已过期或中断",invalid:"帧数据不完整",late:"推理超时，已回退",startup:"加载超时",
  missing:"未安装配套模型包",dependencies:"找不到 Python、PyTorch 或 NumPy",
  integrity:"模型包校验不通过",unreadable:"无法读取模型包",resources:"资源用量超过限制",
  engine:"推理进程不可用",protocol:"模型响应不符合约定",numeric:"模型未给出有效预测",
  "gpu-unavailable":"CUDA 不可用",paused:"采样已暂停",inactive:"空闲已卸载"}
const known=reason=>Object.hasOwn(messages,reason)?reason:"engine"
const fixed=work=>Math.max(80,Math.min(160,Math.ceil(2*(Number.isFinite(work)?work:0))))
export const routes=Object.keys(catalog.routes)
export const supportsMode=mode=>Object.hasOwn(policies,mode)
export async function modelGuide(pack){
  const state=await inspectPack(pack)
  return [`本地实时采样 · ${catalog.version} · ${state==="ready"?"模型包校验通过（运行环境在首次预览时检查）":messages[state]}`,
    "首次试用：/pulse model auto（仅亮度格）。允许本机缩略图时可选 /pulse model auto-rgb。",
    "已有非模型面板时请先 /pulse close。选窗并点「仅预览所选窗口」；/pulse stats 查看当前策略与原因。",
    "双路核对：/pulse model pair（仅 CPU，亮度格；Sync 与 GRU 分歧时采用固定间隔）。",
    "手选示例：/pulse model gru。末尾加 cuda 选显卡；加 adaptive 允许负载高时试用 CUDA，若无收益回退 CPU。pair 限 CPU。",
    "亮度格：ltc、cfc、gdn、gru、lstm、transformer、sync、gate、value。",
    "48×32 彩色缩略图：vision、world、filter、hybrid。只在本机处理，不读麦克风和文本。",
    "默认 CPU。/pulse model off 卸载并保留固定预览；/pulse close 关闭面板。",
    ...(state==="ready"?[]:["请使用带模型包的候选，或按 MODELS.zh.md 安装。也可直接运行 /pulse uniform precise。"])].join("\n")
}

export class ModelClock {
  #send;#now;#start;#pack;#worker;#life;#idle;#idleMs;#budgetMs;#opening=Promise.resolve()
  #epoch=-1;#bound=false;#seq=0;#at=null;#job;#version=0;#route;#device;#using;#state="idle"
  #degraded="";#notified="";#stats;#strikes=0;#cold=0;#times=[]
  #choice="fixed";#basis="";#counts
  #preferred="cpu";#probe=[];#switches=0;#cpuBase=0;#windows=[];#pressure=0;#switchReason="";#rss=[];#slowGpu=0;#stableWindows=0
  constructor(send,{start=launchInference,clock=now,pack,idleMs=60000,budgetMs=40}={}){
    this.#send=send;this.#now=clock;this.#start=start;this.#pack=pack;this.#idleMs=idleMs;this.#budgetMs=budgetMs
    this.#clearStats()
  }
  #clearStats(){
    this.#preferred="cpu";this.#probe=[];this.#switches=0;this.#cpuBase=0;this.#windows=[];this.#pressure=0;this.#switchReason="";this.#rss=[];this.#slowGpu=0;this.#stableWindows=0
    this.#stats={frames:0,used:0,fixed:0,timeouts:0,stale:0,busy:0,errors:0,peakRss:0,peakGpu:0}
    this.#degraded="";this.#times=[];this.#cold=0;this.#strikes=0;this.#notified=""
    this.#choice="fixed";this.#basis="";this.#counts={sync:0,value:0,filter:0,pair:0,diverged:0}
  }
  #note(state){
    this.#state=known(state)
    if(!this.#bound&&state!=="off")return
    const selected=this.#route?policies[this.#route]:null
    const rgb=!!this.#worker&&selected?.input==="rgb"
    const detail=isAuto(this.#route)&&this.#basis&&["ok","weak"].includes(state)
      ?(this.#choice==="fixed"?"固定":this.#choice)+" · "+basisLabels[this.#basis]+(state==="weak"&&this.#choice!=="fixed"?" · 回退":"")
      :messages[this.#state]
    const text=(selected?selected.title+" · "+(this.#using??this.#device).toUpperCase()+" · ":"")+detail+(this.#degraded&&this.#using==="cpu"?"（已回退 CPU）":"")
    const key=String(rgb)+text
    if(key===this.#notified)return
    this.#notified=key;this.#send({kind:"model-pacing",id:this.#epoch,rgb,text,off:!this.#route})
  }
  #expire(){
    clearTimeout(this.#idle)
    this.#idle=setTimeout(()=>{this.#release();this.#note("inactive")},this.#idleMs)
    this.#idle.unref?.()
  }
  #release(){
    ++this.#version;clearTimeout(this.#idle);this.#life?.abort();this.#life=null
    const previous=this.#worker;this.#worker=null;this.#using=null
    const job=this.#job;this.#job=null;job?.cancel()
    this.#opening=Promise.allSettled([this.#opening,previous?.close()]).then(()=>{})
    this.#probe=[];this.#at=null;this.#notified=""
    this.#pressure=this.#slowGpu=this.#stableWindows=0
    this.#choice="fixed";this.#basis=""
    return this.#opening
  }
  #measure({rss,gpu}){
    if(Number.isFinite(rss)){
      this.#stats.peakRss=Math.max(this.#stats.peakRss,rss)
      if(this.#rss.length===24)this.#rss.shift()
      this.#rss.push(rss)
    }
    if(Number.isFinite(gpu))this.#stats.peakGpu=Math.max(this.#stats.peakGpu,gpu)
  }
  // Fail over once for this binding. A later idle reload must not reopen
  // the same failed device or carry timing samples across the switch.
  #retire(reason){
    const cpu=this.#bound&&this.#using==="cuda"&&["gpu-unavailable","resources","engine","numeric","late"].includes(reason)
    this.#release();this.#note(reason)
    if(!cpu)return
    this.#preferred="cpu";this.#switches=2;this.#switchReason=reason
    this.#strikes=0;this.#degraded=reason;this.#load()
  }
  #load(){
    if(!this.#route||!this.#bound||this.#life)return
    const generation=this.#version,route=this.#route,wanted=this.#degraded?"cpu":this.#device==="adaptive"?this.#preferred:this.#device
    const life=this.#life=new AbortController()
    this.#note("loading");this.#expire()
    this.#opening=this.#opening.then(async()=>{
      for(const device of wanted==="cuda"?["cuda","cpu"]:["cpu"]){
        if(life.signal.aborted)return
        try{
          const worker=await this.#start(route,{pack:this.#pack,signal:life.signal,device})
          if(generation!==this.#version){await worker.close();return}
          this.#worker=worker;this.#using=device;this.#cold=worker.startupMs;this.#measure(worker.usage)
          this.#note("ready")
          worker.finished.then(()=>{
            if(generation!==this.#version||this.#worker!==worker)return
            if(this.#job){this.#job.exited();return}
            this.#stats.errors++;this.#retire("engine")
          })
          return
        }catch(e){
          if(life.signal.aborted)return
          const code=known(e.code)
          if(device==="cuda"&&["gpu-unavailable","resources","engine","startup","numeric"].includes(code)){
            this.#degraded=code;if(this.#device==="adaptive"){this.#preferred="cpu";this.#switches=2}continue
          }
          this.#stats.errors++;this.#note(code);return
        }
      }
    })
  }
  // Opt-in only. Compare steady-state samples for one binding, never run
  // two workers at once, and never oscillate between devices on a slow host.
  #adapt(duration,usage,usable){
    if(this.#using==="cuda"&&this.#switches<2){
      this.#pressure=usage.gpu>=224||usage.rss>=1350?this.#pressure+1:0
      if(this.#pressure>=3){
        this.#retire("resources");this.#switchReason="memory-headroom";return
      }
    }
    if(!usable||this.#device!=="adaptive"||!this.#bound||!this.#worker)return
    this.#probe.push(duration)
    if(this.#probe.length<20)return
    const window=this.#probe.slice(4).sort((a,b)=>a-b),p90=window[14]
    this.#probe=[]
    this.#windows.push({device:this.#using,p50:Math.round(window[7]*100)/100,p90:Math.round(p90*100)/100,samples:window.length})
    if(this.#windows.length>4)this.#windows.shift()
    if(this.#using==="cpu"){
      if(p90<this.#budgetMs*.60||this.#switches||this.#windows.length<2)return
      const previous=this.#windows.at(-2);if(previous.device!=="cpu"||previous.p90<this.#budgetMs*.60)return
      if(!this.#rss.length||Math.max(...this.#rss)>=1350){this.#switchReason="memory-headroom";return}
      // Prefer CPU for unstable one-off spikes; require slow medians as well.
      if(Math.min(window[7],previous.p50)<this.#budgetMs*.3){this.#switchReason="cpu-spikes";return}
      this.#cpuBase=Math.min(previous.p90,p90);this.#preferred="cuda";this.#switchReason="cpu-latency"
    }else{
      if(this.#switches>=2)return
      // A single slow display refresh is not a persistent GPU regression.
      const goal=Math.min(this.#cpuBase*.9,this.#budgetMs*.75)
      if(p90<goal){this.#slowGpu=0;this.#stableWindows++;return}
      this.#stableWindows=0
      if(++this.#slowGpu<2)return
      this.#preferred="cpu";this.#switchReason="no-gain"
    }
    this.#switches++;this.#release();this.#strikes=0;this.#load()
  }
  select(route,device="cpu"){
    if(route==="pair"&&device!=="cpu")throw Error("双路采样仅支持 CPU。请用 /pulse model pair。")
    if(!supportsMode(route)||!["cpu","cuda","adaptive"].includes(device))throw Error("未知采样模型。输入 /pulse models 查看列表。")
    this.#release();this.#clearStats();this.#route=route;this.#device=device;this.#state="idle";this.#load()
    const input=policies[route].input==="rgb"?"48×32 彩色缩略图":"4×4 亮度格"
    return `已选择 ${policies[route].title}（${device.toUpperCase()}，${input}）。${this.#bound?"加载期间使用固定间隔。":"请点「列出窗口」，选窗并点「仅预览所选窗口」。"}仅本机处理，不用开麦、附图或勾选会话模型规划。/pulse stats 查看生效状态；/pulse model off 卸载。`
  }
  bind(id){
    if(!Number.isSafeInteger(id)||id<0||id<this.#epoch)return
    if(id!==this.#epoch)this.cut(id)
    this.#bound=true
    if(this.#route)this.#load();else this.#note("off")
  }
  cut(id){
    if(!Number.isSafeInteger(id)||id<0||id<this.#epoch)return
    this.#bound=false;this.#release();this.#clearStats();this.#epoch=id;this.#seq=0;this.#state=this.#route?"idle":"off"
  }
  reset(){this.#bound=false;this.#clearStats();this.#state=this.#route?"paused":"off";return this.#release()}
  off(){
    this.#route=null;this.#clearStats();const closing=this.#release();this.#note("off");return closing
  }
  close(){this.#bound=false;this.#route=null;this.#clearStats();this.#state="off";return this.#release()}
  settled(){return this.#opening}
  snapshot(){
    const times=this.#times.slice().sort((a,b)=>a-b),q=p=>times.length?Math.round(times[Math.ceil(p*times.length)-1]*100)/100:null
    return {...this.#stats,choice:this.#choice,basis:this.#basis,counts:{...this.#counts},route:this.#route??null,device:this.#using??null,requested:this.#device??null,
      slowGpuWindows:this.#slowGpu,stableGpuWindows:this.#stableWindows,recentPeakRss:this.#rss.length?Math.max(...this.#rss):null,state:this.#state,adaptiveSwitches:this.#switches,switchReason:this.#switchReason,deviceWindows:this.#windows.map(w=>({...w})),degraded:this.#degraded,loaded:!!this.#worker,startupMs:this.#cold,p50:q(.5),p95:q(.95),p99:q(.99)}
  }
  describe(){
    const x=this.snapshot(),desc=x.route?policies[x.route].title:"固定预览"
    const fallback=x.degraded?` · ${messages[x.degraded]}，已尝试 CPU`:""
    const retry=!x.loaded&&x.route&&!["idle","loading","paused","inactive"].includes(x.state)?` · 请检查模型包与环境，输入 /pulse model ${x.route} 重试`:""
    const basis=isAuto(x.route)&&x.basis&&["ok","weak"].includes(x.state)?basisLabels[x.basis]:null
    const status=basis&&x.choice==="fixed"?basis:messages[x.state]
    const auto=x.route==="pair"?` · 双路采用 ${x.counts.pair} / 分歧 ${x.counts.diverged}${basis?" · "+basis:""}`:isAuto(x.route)?` · 当前 ${x.state==="ok"?x.choice:"固定"}${basis&&x.choice!=="fixed"?" · "+basis:""} · Sync ${x.counts.sync} / Value ${x.counts.value}`+(x.route==="auto-rgb"?` / Filter ${x.counts.filter}`:""):""
    return `${desc} · ${x.device?.toUpperCase()??"固定"}${x.requested==="adaptive"?" · 自动切换 "+x.adaptiveSwitches+" 次":""} · ${status}${fallback}${retry}${auto} · 本窗口模型建议 ${x.used} / 固定 ${x.fixed} / 超时 ${x.timeouts} / 失效 ${x.stale} · 加载 ${x.startupMs} ms · 往返 P50/P95 ${x.p50??"—"}/${x.p95??"—"} ms · 工作集峰值 ${x.peakRss} MiB · CUDA 缓存峰值 ${x.peakGpu} MiB`
  }
  receive(m,rgb){
    if(m.kind==="cut"){this.cut(m.id);return}
    if(!this.#bound||m.kind!=="observe"||m.id!==this.#epoch||!Number.isSafeInteger(m.seq)||m.seq<=this.#seq)return
    const {seq,id,acquired:at,sent,workMs:work,grid}=m,now=this.#now(),age=now-at
    const gap=this.#seq>0&&seq!==this.#seq+1;this.#seq=seq;this.#stats.frames++
    const generation=this.#version
    const answer=(interval,reason,chosen=false,notify=true)=>{
      if(seq!==this.#seq||generation!==this.#version||!this.#bound){this.#stats.stale++;return}
      if(!["ok","weak"].includes(reason)){this.#basis="";this.#choice="fixed"}
      if(chosen)this.#stats.used++;else this.#stats.fixed++
      const route=chosen?(isAuto(this.#route)?this.#choice:this.#route):"fixed"
      if(chosen&&isAuto(this.#route))this.#counts[route]++
      // Status text can be coalesced. Count deadlines on the bound stream instead.
      this.#send({kind:"period",id,seq,interval,model:chosen,route,timeouts:this.#stats.timeouts})
      if(notify&&generation===this.#version)this.#note(reason)
      return {interval,reason,chosen,route}
    }
    const fallback=(reason,unload=false)=>{
      const result=answer(fixed(work),reason,false,!unload)
      // Notify once, with the final pixel-request state, even after a stuck RGB inference.
      if(unload&&generation===this.#version)this.#retire(reason)
      return result
    }
    if(!this.#route)return fallback("off")
    if(this.#state==="inactive")this.#load()
    if(this.#life)this.#expire()
    const worker=this.#worker
    if(!worker)return fallback(this.#state)
    if(this.#job){this.#stats.busy++;this.#at=null;this.#basis="";worker.reset();return fallback("busy")}
    if(gap||![at,work,sent,now].every(Number.isFinite)||work<0||work>40||age<0||age>80||sent<at||sent>now+2||
         this.#at!==null&&(at<=this.#at||at-this.#at>320)){
      this.#at=null;worker.reset();return fallback("timing")
    }
    if(policies[this.#route].input==="rgb"?typeof rgb!=="string"||rgb.length!==6144:
       !Array.isArray(grid)||grid.length!==16||!grid.every(n=>Number.isFinite(n)&&n>=0&&n<=1)){
      worker.reset();return fallback("invalid")
    }
    this.#at=at
    return new Promise(resolve=>{
      const start=performance.now(),ms=Math.max(1,Math.min(this.#budgetMs,80-age))
      const job=this.#job={cancel:()=>{clearTimeout(timer);resolve()},exited:()=>finish(null,"engine")}
      const timer=setTimeout(()=>finish(null,"late"),ms)
      const finish=(v,why)=>{
        if(this.#job!==job||generation!==this.#version)return
        this.#job=null;clearTimeout(timer)
        const duration=performance.now()-start,ageNow=this.#now()-at
        if(duration>ms||ageNow>80||ageNow<0)why="late"
        if(v){this.#measure(v);this.#times.push(duration);if(this.#times.length>128)this.#times.shift()}
        if(why==="late"){
          this.#stats.timeouts++;this.#strikes++;worker.reset()
          // Kill an unresponsive worker; no more frames enter its input queue.
          resolve(fallback("late",!v||this.#strikes>=3))
        }else if(!v){
          this.#stats.errors++;resolve(fallback(known(why),true))
        }else{
          this.#strikes=0
          if(isAuto(this.#route)){
            if(!validDecision(this.#route,v)){worker.reset();this.#stats.errors++;resolve(fallback("protocol"));return}
            this.#choice=v.choice;this.#basis=v.basis
            if(this.#route==="pair"&&v.basis==="diverged")this.#counts.diverged++
          }
          if(v.reason!=="ok")resolve(fallback("weak"))
          else{
            // Auto proposals may move a sample earlier, not postpone it past
            // one regular tick. The measured work and age still set a floor.
            const interval=isAuto(this.#route)?Math.min(v.interval,80):v.interval
            resolve(answer(Math.min(160,Math.max(interval,Math.ceil(work*2),Math.ceil(ageNow+1))),"ok",true))
          }
          if(generation===this.#version)this.#adapt(duration,v,v.reason==="ok")
        }
      }
      worker.infer(policies[this.#route].input==="rgb"?{at,work,rgb}:{at,work,grid}).then(v=>finish(v,v.ms>this.#budgetMs?"late":v.reason),e=>finish(null,e.code))
    })
  }
}
