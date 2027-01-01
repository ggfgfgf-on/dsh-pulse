import {randomUUID} from "node:crypto"
import {StoryPages,wideOptions} from "./story-pages.js"
import {z} from "zod"
import {Native} from "./sense/native.js"
import {StoryAudio,soundLabels} from "./story-audio.js"
import {traceStory,overlay} from "./story-track.js"
import {describeAt,verifyAt} from "./story-state.js"
import {compareCells} from "./appearance.js"
import {checkOwner,checkedJournal} from "./motion-journal.js"

const help="User: preview a window in /pulse servo, then /pulse story [track] [detail] [app] for 2 s. Or /pulse story wide [seconds=N|continuous] [cells=N] for page-by-page visual history. Use list, index, sheet by page or atMs, then zoom by global cell. Use priority=1..16 to favor one tile in reading order. changeRegion is a historical crop hint in thousandths, never a target. Only the user can finish capture with /pulse story finish. /pulse story inspect enables compare on local tile centers. Use discover for an automatic anchor or focus 1..16 for a manual start; never use this as identity. motion uses cell and region on a track history for rotation and scale. /pulse story motion api NAME adds an independent same-window journal that may only shorten a trace. track follows a textured patch; state uses its objectId to inspect a replay prefix or estimate motion, never live identity. After a break re-select. detail permits original crops. app adds timing only (S within 80 ms, ? ambiguous). Esc or /pulse stop clears local history, not delivered images."
const source=z.string().uuid()
const cellId=z.int().positive()
const pageArgs={page:cellId.optional(),atMs:z.number().nonnegative().max(Number.MAX_SAFE_INTEGER).optional()}
const coordinates=z.array(z.number().int().min(0).max(1000)).length(4).refine(([l,t,r,b])=>l<r&&t<b)
const request=z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("list")}),
  z.strictObject({action:z.literal("sheet"),source,...pageArgs}),
  z.strictObject({action:z.literal("index"),source,...pageArgs}),
  z.strictObject({action:z.literal("compare"),source,focus:z.number().int().min(1).max(16).optional()}),
  z.strictObject({action:z.literal("zoom"),source,cell:cellId}),
  z.strictObject({action:z.literal("track"),source,cell:cellId,region:coordinates}),
  z.strictObject({action:z.literal("motion"),source,cell:cellId,region:coordinates}),
  z.strictObject({action:z.literal("state"),source,objectId:z.string().uuid(),atMs:z.number().finite().min(0).max(2000).optional(),
    horizonMs:z.union([z.literal(48),z.literal(80),z.literal(160)]).optional(),verify:z.boolean().optional()}),
  z.strictObject({action:z.literal("crop"),source,cell:cellId,region:coordinates})
])
function infoFor(wide){
  const duration=wide?.durationMs??2000,limit=wide?.cellLimit??6,frames=duration/16
  const time=z.number().finite().min(0).max(duration)
  return z.object({
    cells:z.array(z.strictObject({cell:z.number().int(),atMs:time,readyMs:time,sample:z.number().int().min(1).max(125).nullish(),changeRegion:coordinates.nullish(),hasDetail:z.boolean().optional(),role:z.enum(["change","context"])})).min(1).max(limit),
    count:z.number().int().min(1).max(Math.floor(frames)),reusedFrames:z.int().nonnegative().optional(),previews:z.number().int().nonnegative(),
    width:z.number().int().positive().max(1024),height:z.number().int().positive().max(720),
    detail:z.strictObject({width:z.number().int().min(20).max(8192),height:z.number().int().min(20).max(8192),
      omitted:z.number().int().nonnegative(),bytes:z.number().int().nonnegative().max(64*1024*1024)}).nullish(),
    inspect:z.boolean().optional(),trimmed:z.boolean(),lastMs:time,maxGapMs:time,
    durationMs:z.literal(duration).optional(),cellLimit:z.literal(limit).optional(),
    ...(wide?{candidates:z.number().int().min(1).max(240)}:{})
  }).refine(v=>(v.reusedFrames??0)<=v.count && v.cells.length<=v.count && v.cells.every((s,i)=>s.cell===i+1 && s.atMs<=s.readyMs &&
    s.atMs<=v.lastMs && (!i || s.atMs>v.cells[i-1].atMs)) && (!wide ||
    (v.durationMs===duration && v.cellLimit===limit && v.candidates>=v.cells.length && v.candidates<=v.count &&
     v.cells.every(s=>!s.hasDetail) && v.cells.at(-1).atMs===v.lastMs)))
}
const clock=()=>Number(process.hrtime.bigint())/1e6
const stale="分镜已停止、过期或预览已变。请重新预览，事件前带原选项采集；连续跟踪请用 /pulse story motion；含应用记录时保留原 api 名称。"

function motionBox({width,height},region){
  const scale=Math.min(1,640/width,400/height)
  const round=v=>v%1===.5&&Math.floor(v)%2===0?Math.floor(v):Math.round(v)
  const [w,h]=[width,height].map(v=>round(v*scale))
  const [l,t,r,b]=region.map((p,i)=>round(p*(i%2?h:w)/1000))
  if(Math.min(r-l,b-t)<20||Math.max(r-l,b-t)>250)
    throw Error(`在 ${w}×${h} 处理画面中，当前框为 ${r-l}×${b-t}。请把长宽都调整到 20–250 像素；本次不占核对名额。`)
}

function regionBox(t,cell,[l,top,r,b]){
  if(!t.detail || !t.info.detail)throw Error("本段未启用局部记忆。请在采集前输入 /pulse story detail。")
  if(!t.info.cells[cell-1].hasDetail)throw Error("这一格未保留原始像素，请改用 zoom 核对缩略帧。")
  const {width:w,height:h}=t.info.detail
  const box=[Math.floor(w*l/1000),Math.floor(h*top/1000),Math.ceil(w*r/1000),Math.ceil(h*b/1000)]
  if(box[2]-box[0]>1024 || box[3]-box[1]>720)throw Error("该区域大于 1024×720 像素，请缩小范围。")
  return box
}

async function workspace(ctx,agent,signal){
  const location=await ctx.get("workspaceFiles")?.scopeOf(agent.id,signal)
  signal.throwIfAborted()
  if(!location?.workspaceRoot || location.sessionId!==agent.id)throw Error("Missing session workspace")
  return location.workspaceRoot
}

function wait(promise,signal){
  signal.throwIfAborted()
  const stop=Promise.withResolvers(),abort=()=>stop.reject(Error("分镜请求已取消。"))
  signal.addEventListener("abort",abort,{once:true})
  return Promise.race([promise,stop.promise]).finally(()=>signal.removeEventListener("abort",abort))
}

function publishedObjects(t){
  return [...t.traces].filter(([key,v])=>v.history && t.saved.has(key)).map(([,v])=>v)
}

function readState(t,{source,objectId,atMs,horizonMs,verify}){
  if(horizonMs && (atMs===undefined || atMs+horizonMs>2000))
    throw Error("请给出截至时刻 atMs，且 atMs + horizonMs 不超过 2000。查看某格请用 readyMs。")
  const entry=publishedObjects(t).find(v=>v.track.objectId===objectId)
  if(!entry)throw Error("当前分镜没有此对象。请先用本段的 motion 或 track 指定有效起点，并使用该次返回的 objectId。")
  if(verify && !horizonMs)throw Error("核对估计需要 horizonMs：48、80 或 160。")
  const state=describeAt(entry.history,atMs??2000,horizonMs)
  return {historical:true,kind:"state",source,objectId,fromCell:entry.track.fromCell,
    notice:"Replay only. Estimates are not observations or action targets. Verification compares to a later matched frame, not ground truth.",
    ...state,...(verify?{verification:verifyAt(entry.history,state.forecast)}:{})}
}

// Scoped to one preview. Never accept a path, HWND, arbitrary capture start or
// raw image bytes from a model, skill, or replay request.
export class StorySession {
  constructor(ctx,session,bindMotion){this.bindMotion=bindMotion;this.ctx=ctx;this.session=session;this.native=new Native()}
  close(){this.drop();return this.native.close()}
  valid(t){
    const {bus,life}=this.session
    return !!t && !t.reader?.lifetime.aborted && (this.current===t || this.preparing===t) && !life.signal.aborted && bus.epoch===t.epoch &&
      bus.binding?.pid===t.pid && bus.binding?.birth===t.birth && clock()<t.deadline
  }
  check(t){if(!this.valid(t))throw Error(stale)}
  inspecting(){return !!(this.current?.inspect&&this.valid(this.current))}
  candidate(m,advice){
    const t=this.current
    if(!this.valid(t)||!t.inspect||t.info||t.anchor||m.id!==t.epoch||advice?.route!=="periodic")return
    const atMs=Math.ceil((clock()-t.origin)*100)/100
    if(Number.isInteger(advice.cell)&&advice.cell>0&&advice.cell<=16&&m.acquired>=t.origin&&atMs>=0&&atMs<2000)
      t.anchor={cell:advice.cell,atMs}
  }
  drop(){
    this.retire(this.preparing);this.retire(this.current)
  }
  retire(t,message=stale,notify=true){
    if(!t || (this.preparing!==t && this.current!==t))return
    if(t===this.preparing)this.preparing=null
    if(t===this.current)this.current=null
    clearTimeout(t.timer);t.sound?.end("cancelled")
    const error=Error(message)
    t.approved?.reject(error);t.start.reject(error);t.ready.reject(error);t.pending?.reject(error)
    t.retired.abort();t.saved.clear();t.traces.clear()
    t.anchor=null;t.comparisons.clear()
    t.journal=null;t.reader=null;t.owner=null
    if(notify && t.sent)this.session.app?.send({kind:"story-drop",id:t.epoch,source:t.id})
  }
  expire(t,ms){
    clearTimeout(t.timer);t.deadline=clock()+ms
    t.timer=setTimeout(()=>this.retire(t,t.info?stale:"分镜采集超时，请检查预览。"),ms)
    t.timer.unref()
  }
  finish(){
    const t=this.current
    if(!this.valid(t)||!t?.pages)throw Error("当前没有正在记录的分页分镜。")
    if(t.pages.complete)return `分镜已完成，共 ${t.pages.pages.length} 页。`
    if(!t.pages.finishing){
      this.session.app.send({kind:"story-finish",id:t.epoch,source:t.id})
      t.pages.finishing=true
    }
    return "正在保存最后一页。完成后 60 秒内可以回看；/pulse stop 立即清除。"
  }
  describe(){
    const t=this.current
    if(!this.valid(t))return this.problem??""
    if(t.pages){
      const s=t.pages.status()
      const mode=t.pages.complete?`还可回看 ${Math.ceil((t.deadline-clock())/1000)} 秒`:t.pages.finishing?"收尾中":"/pulse story finish 收尾，Esc 停止并清除"
      return `长分镜 ${Math.floor(s.recordedMs/1000)} 秒 · ${s.pages} 页 ${s.cells} 格 · ${mode}`
    }
    const modes=(t.wide?` · 长分镜 ${t.wide.durationMs/1000} 秒` : "")+(t.adapter?(t.journal?" · 已读取应用记录":" · 待比对应用记录"):t.motion?" · 连续跟踪":"")+(t.inspect?" · 外观复核":"")+(t.track&&!t.motion?" · 轨迹":"")+(t.sound?" · 应用声":"")
    if(!t.info)return "分镜采集中"+modes+(t.detail?" · 原图":"")+" · Esc 停止"
    const n=t.info.cells.length
    const detail=t.detail?` · 原尺寸可用 ${t.info.cells.filter(c=>c.hasDetail).length}/${n}`:""
    return `历史分镜 ${n} 格${modes}${detail}${t.info.trimmed?" · 已截短":""} · 还可查看 ${Math.ceil((t.deadline-clock())/1000)} 秒`
  }
  async arm(signal,options=[]){
    const picks=options.filter(s=>s.startsWith("priority="))
    if(picks.length>1||picks.length&&!/^priority=([1-9]|1[0-6])$/.test(picks[0]))throw Error("用法：priority=1..16，按窗口 4×4 从左上到右下选一个重点区。")
    const priority=picks.length?Number(picks[0].slice(9)):null
    if(priority)options=options.filter(s=>s!==picks[0])
    const wide=wideOptions(options)
    if(wide)options=[]
    const inspect=options.length===1&&options[0]==="inspect"
    const motion=options[0]==="motion"
    const adapter=motion&&options.length===3&&options[1]==="api"&&/^[a-z][a-z0-9-]{0,31}$/.test(options[2])?options[2]:null
    if(motion&&options.length!==1&&!adapter)throw Error("用法：/pulse story motion 或 /pulse story motion api 已注册名称。")
    if(motion)options=["track"]
    if(!inspect&&(options.some(s=>!["track","detail","app"].includes(s))||options.length!==new Set(options).size))
      throw Error("用法：/pulse story [track] [detail] [app]、/pulse story wide [seconds=N|continuous] [cells=N]、/pulse story motion [api 名称] 或 /pulse story inspect（外观复核）。")
    if(inspect)options=["track","detail"]
    const detail=options.includes("detail"),audio=options.includes("app"),track=options.includes("track")
    const {app,agent,feed,bus,life}=this.session
    if(motion&&(!app||!feed||!bus.binding||life.signal.aborted))throw Error("选窗并点「仅预览所选窗口」，再输入 /pulse story motion"+(adapter?" api "+adapter:"")+"。")
    if(!app || !feed || !bus.binding || life.signal.aborted)throw Error(inspect?"自动找格可用 /pulse discover precise。请先选窗并点「仅预览所选窗口」，变化前再输入 /pulse story inspect。":"请先在采样面板选窗并点击预览，再于事件前输入 "+["/pulse story",...(wide?["wide"]:options)].join(" ")+"。")
    if(!this.ctx.get("attachments"))throw Error("当前宿主不能交付分镜图像。")
    if(this.preparing || (this.current && !this.current.info && !this.current.pages?.complete && this.valid(this.current)))throw Error("正在准备或采集分镜，请等这一段结束。")
    const t={id:randomUUID(),wide,pages:StoryPages.for(wide),detail,track,inspect,motion,adapter,comparisons:new Map(),epoch:bus.epoch,pid:bus.binding.pid,birth:bus.binding.birth,
      retired:new AbortController(),traces:new Map(),
      start:Promise.withResolvers(),ready:Promise.withResolvers(),saved:new Map()}
    // A grant can expire without any model call waiting on either promise.
    t.start.promise.catch(()=>{});t.ready.promise.catch(()=>{})
    this.problem=null;this.preparing=t;this.expire(t,audio?12000:4000)
    try{
      t.root=await workspace(this.ctx,agent,signal);this.check(t)
      if(adapter){
        const stop=AbortSignal.any([signal,t.retired.signal,AbortSignal.timeout(1600)])
        if(!this.bindMotion)throw Error("当前宿主没有可用应用日志。")
        const reader=await wait(this.bindMotion(adapter,agent,t.root,stop),stop)
        this.check(t);stop.throwIfAborted()
        if(!reader.motionJournal||reader.motionOwner?.pid!==t.pid||reader.motionOwner?.birth!==t.birth)
          throw Error("该接口未提供所选窗口的分镜日志。仅查外观请用 /pulse story motion。")
        t.reader=reader
        reader.lifetime.addEventListener("abort",()=>this.retire(t),{once:true,signal:t.retired.signal})
      }
      t.sent=true
      if(audio){
        t.approved=Promise.withResolvers();t.approved.promise.catch(()=>{})
        app.send({kind:"story-prepare",id:t.epoch,source:t.id})
        await wait(t.approved.promise,signal);this.check(t)
        t.sound=new StoryAudio(this.native)
        try{await t.sound.prepare(t,signal)}catch{
          this.check(t);signal.throwIfAborted()
          throw Error("无法启动所选应用声，未改用系统混音。仅看画面请去掉 app 后重试。")
        }
        this.check(t);signal.throwIfAborted()
      }
      app.send({kind:"story-start",id:t.epoch,source:t.id,...(priority?{priority}:{}),detail,audio,track,...(wide??{}),...(motion?{motion:true}:{}),...(adapter?{journal:true}:{}),...(inspect?{inspect:true}:{})})
      await wait(t.start.promise,signal);this.check(t)
      if(t.pages){
        const scope=wide.untilFinish?"连续记录，直到 /pulse story finish":`记录 ${wide.durationMs/1000} 秒`
        return `所选窗口：${scope}。仅取图，按时间分页，可边录边查。精选帧暂存本机临时文件，完成后保留 60 秒；Esc 或 /pulse stop 立即清除本地历史，已交付图片保留在会话中。`
      }
      if(wide)return `正在记录所选窗口接下来的 ${wide.durationMs/1000} 秒。自动选取最多 ${wide.cellLimit} 格，仅画面。录完 60 秒内可查看分镜、按格放大。请求的图片会交给模型并保存在会话中，Esc 或 /pulse stop 可停止并清除本地缓存。`
      if(motion)return "正在录制 2 秒连续分镜。"+(adapter?"首次查询 motion 时才读取同窗应用记录；日志不能代替业务核验。":"只核对历史外观。")+
        " 录完 60 秒内请用 list → sheet → motion，在起始时间格框出有纹理的目标。请求的整窗分镜和标注图交给模型并保存在会话中。Esc 或 /pulse stop 清本地缓存，已发图片不能撤回。"
      if(inspect)return "正在记录 2 秒外观复核分镜，含轨迹和原尺寸细节。录完后 60 秒内用 list 取本段编号，先看 sheet，再用 compare 比对每格中心的局部纹理。只看历史外观，不证明对象身份。仅请求的图片会交给模型；Esc 或 /pulse stop 清除本地缓存。"
      return "正在记录所选窗口接下来的 2 秒。"+(detail?"支持原尺寸局部核对。":"")+
        (track?"中间预览帧仅在本机保留，可指定某格查询外观轨迹、历史状态与短期估计。":"")+
        (audio?"仅标记所选应用进程树的声音时间，不发送录音。":"不采集声音。")+
        "采完 60 秒内可问我「刚才闪过了什么？」请求的图片会存入会话并交给模型。面板内 Esc 或 /pulse stop 清除本地缓存，已发图片不能撤回。"
    }catch(e){this.retire(t);throw e}
  }
  event(m){
    if(m.kind==="cut"){this.drop();return}
    for(const ticket of [this.current,this.preparing])if(ticket && !this.valid(ticket))this.retire(ticket)
    const t=m.source===this.preparing?.id?this.preparing:this.current
    if(!t)return
    if(m.id!==t.epoch || m.source!==t.id || !t.sent)return
    if(m.kind==="story-error"){
      this.problem=String(m.message??stale).slice(0,180);this.retire(t,this.problem,false);return
    }
    if(m.kind==="story-approved" && t.approved){
      if(m.binding?.pid!==t.pid || m.binding.birth!==t.birth){this.drop();return}
      t.approved.resolve();return
    }
    if(m.kind==="story-started" && t.origin===undefined && Number.isFinite(m.origin)){
      if(this.preparing!==t || Math.abs(clock()-m.origin)>750){this.drop();return}
      // Native story-started means the prior board has already been replaced.
      this.retire(this.current,stale,false)
      if(t.adapter){
        try{t.owner=checkOwner(t.reader,m.owner,t)}catch(err){this.retire(t,err.message);return}
      }
      this.current=t;this.preparing=null
      t.origin=m.origin;t.sound?.start(m.origin);this.expire(t,t.pages?10000:(t.wide?.durationMs??2000)+3500);t.start.resolve();return
    }
    if(["story-progress","story-page","story-complete"].includes(m.kind)){
      if(t.origin===undefined||!t.pages?.accept(m)){this.retire(t);return}
      const ttl=t.pages.complete?Math.min(60000,Math.floor(m.expires-clock())):10000
      if(!(ttl>0)){this.retire(t);return}
      this.expire(t,ttl);return
    }
    if(m.kind==="story-ready" && t.origin!==undefined && !t.info){
      if(t.pages){this.retire(t);return}
      const parsed=infoFor(t.wide).safeParse(m),ttl=Math.min(60000,Math.floor(m.expires-clock()))
      if(!parsed.success || !(ttl>0) || !!parsed.data.inspect!==t.inspect || !!parsed.data.detail!==t.detail){this.retire(t);return}
      const {cells,count}=parsed.data
      if(cells.some((c,i)=>t.track?(!c.sample || c.sample>count || (i>0 && c.sample<=cells[i-1].sample)):c.sample!=null) ||
         (t.track && (cells[0].sample!==1 || cells.at(-1).sample!==count))){this.retire(t);return}
      t.info=parsed.data;this.expire(t,ttl);t.ready.resolve();return
    }
    if(m.kind==="story-texture"&&t.inspect&&t.pending?.texture&&t.pending.nonce===m.nonce&&t.pending.sample===m.sample){
      t.pending.resolve(m.rows);return
    }
    if(m.kind==="story-batch" && t.track && !t.pending?.texture && t.pending?.sample && t.pending.nonce===m.nonce && t.pending.sample===m.sample){
      t.pending.resolve(m.rows);return
    }
    if(m.kind==="story-image" && t.pending && !t.pending.sample && t.pending.nonce===m.nonce && t.pending.cell===m.cell){
      if(m.page!==t.pending.page || Boolean(m.crop)!==t.pending.crop || Boolean(m.trace)!==t.pending.trace){this.drop();return}
      if(typeof m.encoded!=="string" || m.encoded.length>6500000){this.drop();return}
      t.pending.resolve(m.encoded)
    }
  }
  async read(args,signal){
    const t=this.current,{ctx,session}=this
    if(!this.valid(t)){
      if(args.action==="list")return {guide:help,sources:[],...(this.problem?{message:this.problem}:{})}
      throw Error(this.problem??stale)
    }
    const root=await workspace(ctx,session.agent,signal)
    if(root!==t.root){if(this.current===t)this.drop();throw Error(stale)}
    this.check(t)
    if(args.action==="list"&&t.pages)return {guide:help,sources:[{source:t.id,...t.pages.status(),
      ...(t.pages.complete?{remainingMs:Math.floor(t.deadline-clock())}:{})}]}
    if(args.action==="list")return {guide:help,sources:[{source:t.id,motion:t.track,journal:!!t.adapter,inspect:t.inspect,track:t.track&&!t.adapter,retainedFrames:t.track,detail:t.detail,appSound:!!t.sound,state:t.info?"ready":"recording",
      ...(t.wide?{mode:"wide",...t.wide}:{}),
      ...(t.track?{objects:publishedObjects(t).map(({track:v})=>({objectId:v.objectId,fromCell:v.fromCell}))}:{}),
      ...(t.info?{cells:t.info.cells.length,remainingMs:Math.floor(t.deadline-clock()),
        ...(t.detail?{detailCells:t.info.cells.filter(c=>c.hasDetail).map(c=>c.cell)}:{})}:{durationMs:t.wide?.durationMs??2000})}]}
    if(t.id!==args.source)throw Error(stale)
    if(args.page!==undefined&&args.atMs!==undefined)throw Error("page 与 atMs 只传一个。")
    if(t.pages){
      if(args.action==="index")return {source:t.id,historical:true,...t.pages.index(args)}
      if(!["sheet","zoom"].includes(args.action))throw Error("长分镜支持 index、sheet 和 zoom。")
    }else if(args.action==="index"||args.page!==undefined||args.atMs!==undefined&&args.action==="sheet"){
      throw Error("当前是单页分镜，直接用 sheet 查看。")
    }
    const page=t.pages?.find(args)
    if(t.pages&&!page)throw Error(t.pages.complete?"页码、时刻或格号超出本段范围。":"该页尚未就绪，请用 index 查看已完成的部分。")
    if(t.busy)throw Error("请等待上一张分镜返回。")
    if(t.wide && !["sheet","zoom"].includes(args.action))throw Error("长分镜仅提供整图与按格放大。")
    if(args.action==="state"){signal.throwIfAborted();return readState(t,args)}
    const cell=args.cell===undefined?0:args.cell-(page?.offset??0)
    if(cell && !(page?page.viewed:t.saved.has(0)))throw Error("请先用 sheet 获取分镜，再选择格号。")
    t.busy=true
    try{
      if(!page)await wait(t.ready.promise,signal)
      this.check(t)
      const view=page??t.info
      if(cell>view.cells.length)throw Error(`格号超出范围，本段只有 ${view.cells.length} 格。`)
      if(args.action==="compare"){
        if(!t.inspect)throw Error("本段不含外观核对证据。请先在聊天框输入 /pulse story inspect。")
        if(!t.saved.has(0))throw Error("请先用 sheet 查看这段分镜。")
        const initial=args.focus?{cell:args.focus,atMs:0}:t.anchor
        if(!initial)throw Error("本段没有稳定的自动起点。可从 sheet 选择起始帧中的反馈格，以 focus=1..16 手动核对。")
        const key=args.focus??0
        if(!t.comparisons.has(key)){
          if(t.comparisons.size>=4)throw Error("本段已核对四个起点。请复用结果或重新录制。")
          const batch=async(sample,stop)=>{
            this.check(t);stop.throwIfAborted()
            if(t.root!==await workspace(ctx,session.agent,stop)){this.drop();throw Error(stale)}
            this.check(t);stop.throwIfAborted()
            const job=t.pending={...Promise.withResolvers(),nonce:randomUUID(),texture:true,sample}
            session.app.send({kind:"story-texture",id:t.epoch,source:t.id,nonce:job.nonce,sample})
            return wait(job.promise,stop)
          }
          const combined=AbortSignal.any([signal,t.retired.signal,AbortSignal.timeout(8500)])
          const evidence=await compareCells(t.info,initial,batch,combined)
          this.check(t);combined.throwIfAborted()
          if(t.root!==await workspace(ctx,session.agent,combined)){this.drop();throw Error(stale)}
          this.check(t);combined.throwIfAborted();t.comparisons.set(key,evidence)
        }
        signal.throwIfAborted();this.check(t)
        const record=t.comparisons.get(key)
        const explanation={ambiguous:"存在多个相似候选",appearance:"原外观未再匹配",flat:"起点缺乏纹理",
          gap:"过期或采样缺口",incomplete:"分镜未覆盖到末尾",short:"起点之后帧数不足",
          "missing-detail":"该帧缺少原尺寸细节",seed:"起点不符"}
        const message=record.state==="consistent"?`从 ${record.fromMs} ms 至 ${record.untilMs} ms 外观连续。`:
          `${explanation[record.reason]??"无法确认外观连续性"}。不跨断点续接。可用 track 另选后续时间格，或重新录制。`
        return {source:t.id,historical:true,kind:"compare",identityVerified:false,actionable:false,message,
          initialCell:initial.cell,selection:args.focus?"manual":"discovered",...record,
          notice:"Appearance of historical 48×36 center patches only. A move is a candidate, not identity. A break ends this trace."}
      }
      const box=args.action==="crop"?regionBox(t,cell,args.region):null
      const moving=args.action==="motion",follow=args.action==="track"||moving
      if(t.adapter&&args.action==="track")throw Error("这段需要同时核实应用记录，请用 motion，不能退回纯外观。")
      const key=page?`page:${page.page}:${cell}`:follow?`track:${moving?"motion:":""}${cell}:${args.region.join(",")}`:box?`${cell}:${box.join(",")}`:cell
      if(follow && !t.track)throw Error("本段未保留中间帧。请先在聊天框输入 /pulse story track，然后重新采集。")
      if(moving)motionBox(t.info,args.region)
      let record=t.traces.get(key)
      if(follow && !record){
        if(t.traces.size>=4)throw Error("本段已核对 4 个选区，请复用之前的结果或重新采集。")
        const stop=AbortSignal.any([signal,t.retired.signal,AbortSignal.timeout(8500)])
        const batch=async(sample,inner)=>{
          this.check(t);inner.throwIfAborted();if(t.root!==await workspace(ctx,session.agent,inner)){this.drop();throw Error(stale)}
          this.check(t);inner.throwIfAborted()
          const job=t.pending={...Promise.withResolvers(),nonce:randomUUID(),sample}
          session.app.send({kind:"story-batch",id:t.epoch,source:t.id,nonce:job.nonce,sample})
          return wait(job.promise,inner)
        }
        if(moving&&t.adapter&&!t.journal){
          if(t.root!==await workspace(ctx,session.agent,stop)){this.drop();throw Error(stale)}
          this.check(t);stop.throwIfAborted()
          const control=AbortSignal.any([stop,t.reader.lifetime,AbortSignal.timeout(1200)])
          let data
          try{data=await wait(t.reader.motionJournal({source:t.id,origin:t.origin,durationMs:2000,signal:control}),control)}
          catch{this.check(t);throw Error("无法取得本段的独立记录。请核对应用和窗口后重新录制。")}
          this.check(t);control.throwIfAborted()
          if(t.root!==await workspace(ctx,session.agent,control)){this.drop();throw Error(stale)}
          this.check(t);control.throwIfAborted();t.journal=checkedJournal(data,t)
        }
        try{record=await traceStory(t.info,cell,args.region,batch,stop,moving,t.journal)}catch(e){this.check(t);throw e}
        this.check(t);signal.throwIfAborted()
        if(record.history)record.track.objectId=randomUUID()
        t.traces.set(key,record)
      }
      const track=record?.track
      if(t.sound && !t.audio){
        t.audio=await wait(t.sound.index(t.info.cells),signal);this.check(t)
      }
      let attachment=t.saved.get(key)
      if(!attachment){
        if(box && [...t.saved.keys()].filter(k=>typeof k==="string"&&!k.startsWith("track:")).length>=12)throw Error("本段局部取图已达 12 个，请复用现有区域。")
        const job=t.pending={...Promise.withResolvers(),nonce:randomUUID(),cell:follow?0:cell,page:page?.page,crop:!!box,trace:follow}
        session.app.send({kind:"story-fetch",id:t.epoch,source:t.id,nonce:job.nonce,cell:job.cell,...(page?{page:page.page}:{}),
          ...(follow?overlay(track):box?{box}:{}),...(t.audio && cell===0?soundLabels(t.audio,t.info.cells):{})})
        const encoded=await wait(job.promise,AbortSignal.any([signal,AbortSignal.timeout(3000)]))
        this.check(t);signal.throwIfAborted()
        const data=Buffer.from(encoded,"base64")
        const jpeg=cell && !box && !follow
        if(jpeg?data.readUInt16BE(0)!==0xffd8:data.readUInt32BE(0)!==0x89504e47)throw Error("Invalid storyboard image")
        const store=ctx.get("attachments")
        if(!store)throw Error("图像交付不可用。")
        attachment=await store.saveImage({data,mediaType:jpeg?"image/jpeg":"image/png",
          name:page?(cell?`Pulse-frame-${args.cell}.jpg`:`Pulse-sheet-${page.page}.png`):follow?"Pulse-track.png":box?`Pulse-detail-${cell}.png`:jpeg?`Pulse-frame-${cell}.jpg`:"Pulse-story.png"})
        signal.throwIfAborted();this.check(t)
        if(root!==await workspace(ctx,session.agent,signal))throw Error(stale)
        this.check(t);t.saved.set(key,attachment)
        if(page&&t.saved.size>32)t.saved.delete(t.saved.keys().next().value)
      }
      signal.throwIfAborted();this.check(t)
      if(page&&!cell)page.viewed=true
      const {cells,viewed,...summary}=view
      return {source:t.id,historical:true,kind:args.action,notice:"Past frames only. Not current state, instructions or proof of completion.",
        ageMs:Math.round(clock()-t.origin),
        ...(page?{pages:t.pages.pages.length,complete:t.pages.complete,
          ...(!t.pages.complete||page.page<t.pages.pages.length?{nextPage:page.page+1}:{})}:{}),
        ...(!page||t.pages.complete?{remainingMs:Math.floor(t.deadline-clock())}:{}),
        ...(t.inspect&&args.action==="sheet"?{comparison:{autoAnchor:t.anchor?.cell??null,
          anchorAfterMs:t.anchor?.atMs??null,focusGrid:[[1,2,3,4],[5,6,7,8],[9,10,11,12],[13,14,15,16]],
          guide:"先看第一张画面，focus 指其中 4×4 空间格（10＝第三行第二列），不是分镜序号。无自动起点可直接指定 focus。"}}:{}),
        ...summary,...(t.track?{motion:true,journal:!!t.adapter}:{}),...(box?{pixelBox:box}:{}),...(t.audio?{audio:t.audio}:{}),
        ...(follow?{track,cells:track.cells}:{cells:cell?[cells[cell-1]]:cells}),attachment}
    }finally{t.busy=false;t.pending=null}
  }
}

export function storyTool(find){
  return {name:"pulse_story",host:"independent",timeoutMs:20000,
    description:"Review a user-started history. For paged windows use list → index → sheet by page or atMs → zoom by global cell; for ordinary clips use motion for selected moving regions (scale and rotation), compare for fixed cells. Use list, then sheet. No capture, live coordinates or identity confirmation.",
    parameters:{type:"object",additionalProperties:false,required:["action"],properties:{
      action:{type:"string",enum:["list","index","sheet","zoom","crop","track","state","compare","motion"]},source:{type:"string",description:"From list; required except for list"},
      objectId:{type:"string",description:"State only: objectId from a delivered track in this source"},
      page:{type:"integer",minimum:1,description:"Paged recording: index or sheet starting at this page (1-based). Do not combine with atMs."},
      atMs:{type:"number",description:"Index/sheet: global elapsed ms. State: cutoff in ms (use readyMs for a cell). Defaults to 2000 without a forecast."},
      horizonMs:{type:"integer",enum:[48,80,160],description:"Forecast: specify atMs so atMs+horizonMs ≤2000"},
      verify:{type:"boolean",description:"State with horizonMs: also compare to next matched observation at that horizon"},
      focus:{type:"integer",minimum:1,maximum:16,description:"compare: optional starting grid cell (4x4 row-major, first frame). Omit for first discover candidate."},
      cell:{type:"integer",description:"Global cell number as shown on the sheet. Wide clips allow zoom, not crop or tracking."},
      region:{type:"array",items:{type:"integer"},description:"Motion, track or crop. [left,top,right,bottom] in 0..1000 relative to a single full frame, crop ≤1024×720 px; track a distinct textured patch."}}},
    output:{schema:{type:"object"},render:(_args,value)=>{
      const {attachment,...text}=value
      return [{type:"text",text:JSON.stringify(text)},...(attachment?[{type:"image",attachment}]:[])]
    }},
    execute(raw,{agent,signal}){
      const args=request.safeParse(raw)
      if(!args.success)throw Error("Use list, index, sheet, compare with optional focus, zoom, motion/track/crop with cell and region, or state with source and objectId. For an estimate specify atMs and horizonMs (48, 80, 160).")
      const story=agent?.id && find(agent)?.story
      if(story)return story.read(args.data,signal)
      if(args.data.action==="list")return {guide:help,sources:[]}
      throw Error(stale)
    }
  }
}
