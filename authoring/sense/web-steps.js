import {createHash,randomUUID} from "node:crypto"
import {setTimeout as pause} from "node:timers/promises"
import {bounded} from "./structured.js"

// A fixed projection, not a user- or model-supplied script. Navigation is restricted
// to explicit, still-visible same-origin links; the host never stores the URL.
function projectWeb(action,expected,pick){
  if(!document.documentElement||document.visibilityState!=="visible"||document.readyState==="loading"||
     !["https:","http:"].includes(location.protocol))return null
  const here=new URL(location.href)
  if(here.username||here.password||here.href.length>4096)return null
  function tag(t){
    let a=2166136261,b=17
    for(const ch of t){a=Math.imul(a^ch.codePointAt(0),16777619);b=Math.imul(33,b)+ch.codePointAt(0)|0}
    return a+":"+b
  }
  const route=tag(here.href),origin=tag(location.origin),epoch=performance.timeOrigin
  if(action==="arrive"&&(expected.site!==here.host||expected.origin!==origin||expected.destination!==route))return null
  const blocked="[hidden],[aria-hidden=true i],[aria-disabled=true i],[inert],[contenteditable],[data-pulse-private],[aria-haspopup]:not([aria-haspopup=false i]),input,textarea,select"
  const visible=(e,r)=>{
    if(e.closest(blocked)||e.querySelector("input,textarea,select,[contenteditable],[data-pulse-private]")||r.width<4||r.height<4||
       r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)return false
    if(e.checkVisibility&&!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return false
    return [.15,.5,.85].every(x=>[.15,.5,.85].every(y=>e.contains(document.elementFromPoint(r.left+x*r.width,r.top+y*r.height))))
  }
  const clean=x=>String(x||"").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g," ").replace(/\s+/g," ").trim().slice(0,84)
  const rows=[],nodes=[];let clipped=false,visited=0
  function stablePart(el){
    if(!el)return null
    if(el.id&&el.id.length<=180&&document.querySelectorAll("#"+CSS.escape(el.id)).length===1)return ["id",el.id]
    const id=el.dataset.pulseId,instance=el.dataset.pulseInstance
    if(!id||!instance||id.length>160||instance.length>160)return null
    const same=document.querySelectorAll(`[data-pulse-id="${CSS.escape(id)}"][data-pulse-instance="${CSS.escape(instance)}"]`)
    return same.length===1?["instance",id,instance]:null
  }
  function numeric(t){return /^[1-9][0-9]{0,7}$/.test(t||"")?t:""}
  for(const el of document.querySelectorAll("a[href],[role=list],[role=listbox],[role=grid],[role=tree],[role=row],[role=option],[role=listitem],li,td,[role=cell],[role=gridcell]")){
    if(++visited>1800){clipped=true;break}
    const r=el.getBoundingClientRect();if(!visible(el,r))continue
    if(rows.length>=72){clipped=true;break}
    let kind="row",dest=null,url=null
    if(el.matches("a[href]")){
      if(el.hasAttribute("download")||el.hasAttribute("ping")||el.hasAttribute("onclick")||
        (el.target&&el.target!=="_self")||el.closest("[role=button],[role=menuitem]"))continue
      try{url=new URL(el.href)}catch{continue}
      if(url.protocol!==here.protocol||url.origin!==here.origin||url.href===here.href||url.username||url.password||url.href.length>4096||url.search||url.href.includes("?"))continue
      if(el.hasAttribute("popoverTarget")||el.hasAttribute("attributionsrc")||el.closest("form,button")||el.hasAttribute("rel")&&el.relList.contains("external"))continue
      if(/(?:^|[/#._-])(?:delete|remove|logout|signout|submit|confirm|pay|buy|approve|download|export)(?:$|[/#._-])/i.test(url.pathname+url.hash))continue
      if(/^(删除|移除|支付|购买|同意|提交|批准|退出|注销|下载|导出)/.test(clean(el.innerText)))continue
      dest=tag(url.href);kind="link"
    }else if(el.scrollHeight>el.clientHeight+8&&["auto","scroll"].includes(getComputedStyle(el).overflowY))kind="list"
    const cell=el.matches("td,[role=cell],[role=gridcell]"),tr=cell?el.closest("tr,[role=row]"):null
    const pos=numeric(el.getAttribute("aria-rowindex")||el.getAttribute("aria-posinset")||tr?.getAttribute("aria-rowindex")||
      (tr?.rowIndex>=0?String(tr.rowIndex+1):""))
    const column=cell?numeric(el.getAttribute("aria-colindex")||(el.cellIndex>=0?String(el.cellIndex+1):"")):""
    const raw=kind==="list"?(el.getAttribute("aria-label")||"滚动区"):el.innerText
    const name=clean(raw)
    if(!name)continue
    // A label may be truncated for display. Only complete, single-line text can cross into a form.
    const parentId=stablePart(tr),ownId=stablePart(el)
    const idPart=ownId||(cell&&parentId&&column?["cell",parentId,column]:null)
    const identity=idPart&&(!cell||(tr&&column&&Number(el.getAttribute("rowspan")??1)===1&&Number(el.getAttribute("colspan")??1)===1))?idPart:null
    const paint=getComputedStyle(el),range=document.createRange()
    range.selectNodeContents(el)
    const glyphs=Array.from(range.getClientRects())
    const plain=el.childNodes.length===1&&el.firstChild.nodeType===Node.TEXT_NODE&&el.firstChild.data===raw&&
      paint.textOverflow!=="ellipsis"&&paint.clipPath==="none"&&paint.filter==="none"&&paint.visibility==="visible"&&
      !/rgba[(].*, *0[)]/.test(paint.color)&&glyphs.length===1&&glyphs.every(b=>b.width>0&&b.height>0&&
      b.left>=r.left-1&&b.right<=r.right+1&&b.top>=r.top-1&&b.bottom<=r.bottom+1)
    let exposed=plain
    for(let parent=el;exposed&&parent;parent=parent.parentElement){
      const css=getComputedStyle(parent)
      if(Number(css.opacity)!==1||css.clipPath!=="none"||css.filter!=="none"||css.maskImage!=="none")exposed=false
    }
    const transfer=exposed&&kind==="row"&&!!identity&&raw===name&&!/[\u2028\u2029\u200b-\u200f\ufeff]/.test(name)&&el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1&&
      !el.closest("a,button,form,[role=button]")&&!el.querySelector("a,button,[role=button],[aria-hidden=true i],[hidden]")&&
      (!el.id||document.getElementById(el.id)===el)
    const box=[r.left,r.top,r.width,r.height].map(Math.round)
    let field=ownId
    if(transfer&&cell&&!field&&parentId&&el.tagName==="TD"){
      const name=el.getAttribute("headers")?.trim()
      const head=name&&name.length<=180&&!/\s/.test(name)?document.getElementById(name):null
      if(head?.matches('th[scope="col" i]')&&head.colSpan===1&&head.rowSpan===1&&head.closest("table")===el.closest("table")){
        const columnId=stablePart(head)
        if(columnId)field=["header",columnId]
      }
    }
    // Position-based cells may be transferred once, but are not stable across layouts.
    const anchor=kind==="link"?dest:field&&(kind==="list"||transfer)?tag(JSON.stringify([field,cell?parentId:null])):null
    rows.push({anchor,kind,name,transfer,dest,box,position:pos,column,
      top:kind==="list"?Math.round(el.scrollTop):null,
      max:kind==="list"?Math.max(0,el.scrollHeight-el.clientHeight):null,
      unit:kind==="list"?tag([el.tagName,el.id,el.dataset.pulseId,el.dataset.pulseInstance,el.getAttribute("role"),name,...box].join("|")):null,
      key:transfer?tag(JSON.stringify([identity,cell?parentId:null])):tag([kind,dest,name,el.tagName,el.id,el.dataset.pulseId,el.dataset.pulseInstance,el.getAttribute("role"),el.scrollTop,el.scrollHeight].join("|"))})
    nodes.push({el,url})
  }
  const frame={origin,route,epoch,site:here.host.slice(0,255),viewport:[innerWidth,innerHeight],title:tag(document.title),extent:document.scrollingElement?.scrollHeight??0,offset:Math.round(scrollY),max:Math.max(0,(document.scrollingElement?.scrollHeight??0)-(document.scrollingElement?.clientHeight??innerHeight)),clipped,rows}
  if(action==="read"||action==="arrive")return frame
  if(!expected||JSON.stringify(frame)!==JSON.stringify(expected))return null
  const row=rows[pick],node=nodes[pick]
  if(action==="open"&&row?.kind==="link"&&node.url&&node.url.href===node.el.href){
    location.assign(node.url.href);return {issued:true}
  }
  if((action==="next"||action==="prev")&&(pick===-1||row?.kind==="list")){
    const area=pick===-1?document.scrollingElement:node.el
    if(!area)return null
    const before=area.scrollTop,dy=Math.max(1,Math.floor(area.clientHeight*.75))*(action==="next"?1:-1)
    if(action==="prev"?Math.round(before)<=0:Math.round(before)>=area.scrollHeight-area.clientHeight)return {issued:false,boundary:action}
    area.scrollTo({top:before+dy,behavior:"instant"})
    return {issued:true,after:Math.round(area.scrollTop),changed:Math.sign(area.scrollTop-before)===Math.sign(dy)}
  }
  return null
}

const use="/pulse listen web · 先查看同站链接与可见行。open 编号打开链接，next/prev 编号翻动列表，page 表示整页。"
const compact=value=>JSON.stringify(value)
// A session may expose only its program entry. Keep the ordinary tool pipeline,
// the same agent, all nested tool checks and one call per projection. No direct
// registry access, no URL or source from the command, and no retry on denial.
export function webRoute(ctx,agent){
  if(ctx?.tools?.get("browser_evaluate",agent))return "direct"
  const root=ctx?.tools?.get("run_code",agent)
  return root?.parameters?.properties?.code&&root.parameters.properties.description?"program":"unavailable"
}
async function readProjection(ctx,agent,signal,action,expected=null,index=-1){
  if(!["read","arrive","next","prev","open"].includes(action)||!Number.isInteger(index)||index< -1||index>=72)throw Error("参数不符。")
  const route=webRoute(ctx,agent)
  if(route==="unavailable")throw Error("本会话没有受控浏览器入口。")
  const script="("+projectWeb.toString()+")(..."+compact([action,expected,index])+")"
  const native=route==="direct"
  const args=native?{script}:{
    description:action==="open"?"打开经复核的同源可见链接":action==="next"||action==="prev"?"翻动经复核的受控页面列表":"核对受控页面可见行和标记",
    code:"inspect(JSON.stringify(await tools.browser_evaluate("+compact({script})+")))"
  }
  const calls=[{type:"tool-call",id:randomUUID(),name:native?"browser_evaluate":"run_code",arguments:compact(args)}]
  const output=await bounded(signal,()=>ctx.tools.execute({agent,signal,calls}));signal.throwIfAborted()
  const entry=output.results?.[0],value=entry?.result?.value
  if(output.results?.length!==1||!entry?.result||entry.result.isError||!value)throw Error("请在本会话打开受控浏览器并检查工具可用性。")
  let payload=value
  if(!native){
    if(value.outputTruncated||value.sandbox?.denied||!Array.isArray(value.logs)||value.logs.length!==1||typeof value.logs[0]!=="string"||value.logs[0].length>64000)throw Error("受控页面读数不完整。")
    try{payload=JSON.parse(value.logs[0])}catch{throw Error("无法解析受控页面读数。")}
  }
  if(!payload||payload.truncated===true||!Object.hasOwn(payload,"result"))throw Error("受控页面读数不可用。")
  return payload.result
}
const liveFrame=o=>!!o&&typeof o.origin==="string"&&typeof o.route==="string"&&Number.isFinite(o.epoch)&&
  Array.isArray(o.rows)&&o.rows.length<=72&&o.rows.every(r=>["list","row","link"].includes(r.kind)&&typeof r.name==="string"&&
    r.name.length>0&&r.name.length<=84&&typeof r.key==="string"&&typeof r.transfer==="boolean"&&r.key.length<=64&&Array.isArray(r.box)&&r.box.length===4&&r.box.every(Number.isFinite))

const movable=(f,r)=>r?.kind==="row"&&r.transfer===true&&!f.clipped&&f.rows.filter(x=>x.key===r.key).length===1
const digest=data=>createHash("sha256").update(compact(data)).digest("hex")
function pageIdentity(link,agent){
  // Adding optional lesson hints must not invalidate an exact, pre-upgrade recovery pin.
  const frame={...link.frame,rows:link.frame.rows.map(({anchor,...row})=>row)}
  return digest(["pulse/web-page/2",agent.id,link.workspace,frame])
}
// Segment boundaries bind column associations as well as the legacy page fingerprint.
function segmentIdentity(link,page){
  return digest(["pulse/web-segment/1",page,link.frame.rows.map(r=>r.anchor??null)])
}
function webPlace(link,agent,route=link.frame.route){
  const f=link.frame
  return digest(["pulse/link-destination/1",agent.id,link.workspace,f.origin,f.site,route])
}
function webLane(link,agent,unit){
  const f=link.frame
  return digest(["pulse/scroll-area/1",webPlace(link,agent),f.epoch,f.viewport,unit])
}
// Reusable only as a suggestion. Live page, workspace and transfer tickets are checked separately.
function lessonScope(link){
  const f=link.frame
  return digest(["pulse/lesson/1",link.workspace,f.origin,f.site,f.route])
}
function lessonAnchor(link,r){
  if(!r.anchor||link.frame.clipped||link.frame.rows.filter(x=>x.kind===r.kind&&x.anchor===r.anchor).length!==1)return null
  return digest([lessonScope(link),r.kind,r.anchor])
}
function presentedRow(link,agent,index,page){
  const r=link.frame.rows[index],row=link.id+"-"+(index+1)
  const label=(r.position?"行 "+r.position+" · ":"")+(r.column?"列 "+r.column+" · ":"")+"左 "+r.box[0]+" 上 "+r.box[1]
  const unique=link.frame.rows.filter(x=>x.kind===r.kind&&(x.kind==="list"?x.unit===r.unit:x.key===r.key)).length===1
  const canMove=unique&&!link.frame.clipped&&(r.kind==="list"||r.kind==="link")
  const target=r.kind==="link"?webPlace(link,agent,r.dest):r.kind==="list"?webLane(link,agent,r.unit):null
  return {row,lesson:lessonAnchor(link,r),kind:r.kind,canMove,target,top:r.top,max:r.max,label,value:r.name,available:movable(link.frame,r),mark:digest([page,index,r.key])}
}
function panelSnapshot(link,agent){
  if(!link||link.until<=performance.now())return {issue:"expired"}
  const page=pageIdentity(link,agent)
  return {page,segment:segmentIdentity(link,page),navigation:link.navigation??null,site:link.frame.site,group:link.id,remaining:Math.floor(link.until-performance.now()),clipped:!!link.frame.clipped,
    lessonScope:lessonScope(link),lessonPage:digest([lessonScope(link),"page"]),
    place:webPlace(link,agent),lane:webLane(link,agent,"page"),offset:link.frame.offset,max:link.frame.max,
    items:link.frame.rows.map((_,i)=>presentedRow(link,agent,i,page))}
}

export class WebSteps {
  #transfers=new WeakMap();#snapshots=new WeakMap();#busy=new Map()
  #keep(bucket,agent,entry){
    bucket.set(agent,entry)
    const current=new WeakRef(entry)
    const timer=setTimeout(()=>{if(bucket.get(agent)===current.deref())bucket.delete(agent)},Math.max(1,Math.ceil(entry.until-performance.now())))
    timer.unref?.()
  }
  revoke(agent){this.dropTransfer(agent);this.#busy.get(agent)?.abort();this.#busy.delete(agent);this.#snapshots.delete(agent)}
  close(){for(const task of this.#busy.values())task.abort();this.#busy.clear();this.#snapshots=new WeakMap();this.#transfers=new WeakMap()}
  async transfer(ctx,agent,workspace,request,signal){
    const {action}=request
    if(action==="web-list"){
      const known=this.#snapshots.get(agent)
      if(known?.workspace!==workspace)return {issue:"expired"}
      return panelSnapshot(known,agent)
    }
    if(action==="web-read"||action==="web-navigate"){
      const move=action==="web-navigate"
      const raw=move?"listen web "+request.op+" "+request.row:"listen web"
      try{
        const source=this.#snapshots.get(agent)
        if(move&&(!source||source.workspace!==workspace||pageIdentity(source,agent)!==request.page||
          segmentIdentity(source,request.page)!==request.segment))return {issue:"not-sent"}
        const result=await this.command(ctx,agent,workspace,raw,signal,true,move?request.operation:null)
        return move?{...result,operation:request.operation,from:request.page,fromSegment:request.segment}:result
      }catch(e){
        if(signal.aborted)throw e
        if(move&&e.boundary===request.op)return {issue:request.op==="prev"?"top":"bottom"}
        return {issue:move?(e.navigationUnknown?"landing":"not-sent"):"page"}
      }
    }
    const check=action==="web-check"||action==="web-use",group=action==="web-plan"||action==="web-use"
    const link=check?this.#transfers.get(agent):this.#snapshots.get(agent)
    if(!link||link.workspace!==workspace||link.until<=performance.now())throw Error("expired")
    if(check&&(request.ticket!==link.ticket||group!==link.group||group&&request.slot!==link.cursor))throw Error("expired")
    const inputs=check?link.rows:group?request.rows:[request.row]
    if(!Array.isArray(inputs)||!inputs.length||inputs.length>48||new Set(inputs).size!==inputs.length)throw Error("rows")
    const indices=inputs.map(value=>{
      const m=/^([0-9a-f]{8})-([1-9][0-9]?)$/.exec(value)
      const i=m&&m[1]===link.id?Number(m[2])-1:-1
      if(!movable(link.frame,link.frame.rows[i]))throw Error("row")
      return i
    })
    if(check)this.#transfers.delete(agent)
    else{this.#snapshots.delete(agent);this.#transfers.delete(agent)}
    this.#busy.get(agent)?.abort()
    const ctl=new AbortController(),stop=AbortSignal.any([signal,ctl.signal,AbortSignal.timeout(2300)])
    this.#busy.set(agent,ctl)
    const current=async()=>{
      stop.throwIfAborted()
      const scope=await bounded(stop,()=>ctx.workspaceFiles.scopeOf(agent.id,stop))
      if(scope?.sessionId!==agent.id||scope.workspaceRoot!==workspace||this.#busy.get(agent)!==ctl||performance.now()>=link.until)throw Error("scope")
      stop.throwIfAborted()
    }
    try{
      if(webRoute(ctx,agent)==="unavailable")throw Error("scope")
      for(let n=0;n<2;n++){
        if(n)await pause(85,null,{signal:stop})
        await current()
        const frame=await readProjection(ctx,agent,stop,"read")
        await current()
        if(!liveFrame(frame)||compact(frame)!==compact(link.frame))throw Error("changed")
      }
      const remaining=Math.floor(link.until-performance.now())
      if(remaining<=0||stop.aborted||this.#busy.get(agent)!==ctl)throw Error("expired")
      const page=pageIdentity(link,agent),cursor=check?link.cursor+1:0
      // Consume before reading, issue only the immediate successor. A late or
      // failed reply cannot request the same native assignment a second time.
      const token=cursor<indices.length?randomUUID():null
      if(token)this.#keep(this.#transfers,agent,{...link,rows:inputs.slice(),group,cursor,ticket:token})
      if(!group)return {value:link.frame.rows[indices[0]].name,ticket:check?link.ticket:token,remaining}
      if(!check)return {page,segment:segmentIdentity(link,page),lessonScope:lessonScope(link),navigation:link.navigation??null,items:indices.map(i=>presentedRow(link,agent,i,page)),ticket:token,remaining}
      const item=presentedRow(link,agent,indices[link.cursor],page)
      return {page,segment:segmentIdentity(link,page),ticket:link.ticket,next:token,slot:link.cursor,remaining,...item}
    }finally{if(this.#busy.get(agent)===ctl)this.#busy.delete(agent);ctl.abort()}
  }
  dropTransfer(agent){this.#transfers.delete(agent)}
  async command(ctx,agent,workspace,raw,signal,panel=false,navigation=null){
    const previous=this.#snapshots.get(agent);this.revoke(agent)
    const match=/^listen web(?: (open|next|prev) ([0-9a-f]{8})-(page|[1-9]\d?))?$/.exec(raw)
    if(!match)throw Error(use)
    const [,action,key,index]=match,slot=index==="page"?-1:Number(index)-1
    if(action&&(!previous||previous.workspace!==workspace||previous.id!==key||previous.until<=performance.now()))throw Error("页面编号过期或不属于当前工作区。请重新输入 /pulse listen web。")
    const target=previous?.frame.rows[slot]
    if(action&&previous.frame.clipped)throw Error("页面未完整列出，请缩小范围后读取。")
    if(action&&(action==="open"?target?.kind!=="link":slot!==-1&&target?.kind!=="list"))throw Error(use)
    if(action&&slot!==-1&&previous.frame.rows.filter(x=>x.kind===target.kind&&(x.kind==="list"?x.unit===target.unit:x.key===target.key)).length!==1)throw Error("网页目标重名或缺少唯一标识，请重新读取。")
    if(action==="next"||action==="prev"){
      const zone=slot===-1?previous.frame:target,top=slot===-1?zone.offset:zone.top
      if(!Number.isFinite(top)||!Number.isFinite(zone.max))throw Error("滚动信息不足。")
      if(action==="prev"?top<=0:top>=zone.max)throw Object.assign(Error(action==="prev"?"已到顶部，未翻动。":"已到底部，未翻动。"),{boundary:action})
    }
    if(webRoute(ctx,agent)==="unavailable")throw Error("当前会话没有受控浏览器入口。")
    const controller=new AbortController(),stop=AbortSignal.any([signal,controller.signal,AbortSignal.timeout(5700)])
    this.#busy.set(agent,controller);let issued=false
    const scope=async()=>{
      stop.throwIfAborted()
      const address=await bounded(stop,()=>ctx.workspaceFiles.scopeOf(agent.id,stop))
      if(address?.sessionId!==agent.id||address.workspaceRoot!==workspace)throw Error("工作区已更换。")
      stop.throwIfAborted()
    }
    const evaluate=async(what,expected=null,which=-1)=>{
      await scope()
      if(["open","next","prev"].includes(what)&&performance.now()>=previous.until)throw Error("编号已过期，请重新读取。")
      return readProjection(ctx,agent,stop,what,expected,which)
    }
    try{
      let scrollTop,arrive=null,notice=""
      if(action){
        const fresh=await evaluate("read")
        if(!liveFrame(fresh)||compact(previous.frame)!==compact(fresh)||performance.now()>=previous.until)throw Error("页面已变化，未执行。请重新输入 /pulse listen web。")
        issued=true
        if(action==="open")arrive={site:fresh.site,origin:fresh.origin,destination:target.dest}
        let op
        op=await evaluate(action,fresh,slot)
        if(op===null){issued=false;throw Error("原页面不再匹配，未派发。")}
        if(op?.issued===false&&op.boundary===action){
          issued=false;throw Object.assign(Error(action==="prev"?"已到顶部，未翻动。":"已到底部，未翻动。"),{boundary:action})
        }
        if(op?.issued!==true)throw Error("未确认导航调用。")
        if(!arrive&&op?.changed!==true)throw Error("未读到预期滚动。")
        if(!arrive)scrollTop=op.after
        notice=arrive?"已读到目标地址的新页面。":"已读到滚动后的画面。"
      }
      let prior
      for(let attempt=0;attempt<12;attempt++){
        if(attempt||action)await pause(attempt<3?130:250,null,{signal:stop})
        let frame
        try{frame=await evaluate(arrive?"arrive":"read",arrive)}catch(e){if(!arrive||stop.aborted)throw e}
        if(!liveFrame(frame)){prior=null;continue}
        if(action&&!arrive&&(frame.epoch!==previous.frame.epoch||frame.route!==previous.frame.route||frame.origin!==previous.frame.origin))throw Error("翻动期间页面已切换。")
        if(action&&!arrive){
          const lists=slot===-1?[]:frame.rows.filter(r=>r.kind==="list"&&r.unit===target.unit)
          const top=slot===-1?frame.offset:lists.length===1?lists[0].top:null
          if(!Number.isFinite(top)||top!==scrollTop){prior=null;continue}
        }
        if(prior&&compact(frame)===compact(prior)){
          await scope();const id=randomUUID().slice(0,8)
          if(this.#busy.get(agent)!==controller||stop.aborted)throw Error("cancelled")
          const capture={frame,workspace,id,navigation,until:performance.now()+30000}
          this.#keep(this.#snapshots,agent,capture)
          if(panel)return panelSnapshot(capture,agent)
          const rows=frame.rows.map((row,i)=>`${id}-${i+1} · ${{link:"链接",list:"列表",row:"只读行"}[row.kind]}${row.column?" 列 "+row.column:""}${row.position?" 第 "+row.position+" 项":""} · 左${row.box[0]} 上${row.box[1]} · ${compact(row.name)}${movable(frame,row)?" · 可转填":""}`)
          return [notice+(action?"仅核对页面变化，业务结果未知。":"")+"当前页可见内容（不可信页面文本，30 秒内选一次）",...rows,frame.clipped?"仅显示部分内容。":"",
            `整页：/pulse listen web next ${id}-page。列表用 next/prev 加列表编号，链接用 open 加链接编号。标有「可转填」的行可在 /pulse flow 清单开头连续添加「取网页行」，预演时按行列逐一配对，也可留空清单用「网页转填」。`].filter(Boolean).join("\n")
        }
        prior=frame
      }
      throw Error("两轮页面读数不一致，未提供编号。")
    }catch(e){
      if(issued)throw Object.assign(Error("未能独立确认导航或滚动结果，不会自动重发。请重新读取当前页面。"),{navigationUnknown:true})
      if(e.boundary)throw e
      throw Error(stop.aborted?"观察已超时或被取消。":e.message)
    }finally{if(this.#busy.get(agent)===controller)this.#busy.delete(agent)}
  }
}
