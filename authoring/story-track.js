import {spawn} from "node:child_process"
import {fileURLToPath} from "node:url"
import {z} from "zod"
import {historyOf} from "./story-state.js"
import {constrainVisual} from "./motion-journal.js"

const script=fileURLToPath(new URL("../visual/story_track.py",import.meta.url))
const coord=z.number().int().min(0).max(1000)
const box=z.tuple([coord,coord,coord,coord]).refine(([l,t,r,b])=>l<r&&t<b)
const answer=z.strictObject({boxes:z.array(box).max(125),reason:z.enum(["small","flat","order","gap","geometry",
  "end","blank","ambiguous","motion","lost","appearance","invalid","clipped","jump","seed_mismatch","stale"])})
const engineError="轨迹核对不可用，请检查本机 Python、OpenCV 和 NumPy。仍可用 sheet 或 zoom。"

// The only worker inputs are an immutable selection and a bounded, ordered
// sequence of local JPEGs. None of those frames becomes a tool attachment.
export async function traceStory(info,cell,region,batch,signal,motion=false,journal=null){
  signal.throwIfAborted()
  const {width,height,count,cells}=info,start=cells[cell-1].sample
  const worker=spawn("python.exe",["-I","-B","-u",script],{windowsHide:true,timeout:8500})
  const closed=Promise.withResolvers(),failure=new AbortController()
  let stdout=""
  worker.on("error",()=>failure.abort())
  worker.once("close",code=>{if(code!==0)failure.abort();closed.resolve(code)})
  worker.stderr.resume();worker.stdin.on("error",()=>failure.abort())
  worker.stdout.setEncoding("utf8")
  worker.stdout.on("data",s=>{if(stdout.length+s.length>10000)failure.abort();else stdout+=s})
  const stop=AbortSignal.any([signal,failure.signal])
  const kill=()=>{if(worker.exitCode===null)worker.kill()}
  stop.addEventListener("abort",kill,{once:true})
  const send=data=>new Promise((resolve,reject)=>{
    stop.throwIfAborted()
    worker.stdin.write(data+"\n",e=>e?reject(e):resolve())
  })
  const times=[],ready=[];let bytes=0
  try{
    await send(JSON.stringify({width,height,count:count-start+1,region,motion}))
    while(start+times.length<=count){
      stop.throwIfAborted()
      const rows=await batch(start+times.length,stop)
      if(!Array.isArray(rows)||!rows.length||rows.length>12 || start+times.length+rows.length>count+1)throw Error("Invalid history")
      for(const {atMs,readyMs,jpeg} of rows){
        if(!Number.isFinite(atMs)||atMs<0||atMs>2000||atMs<=(times.at(-1)??-1)||
          typeof jpeg!=="string"||jpeg.length>1900000||!jpeg.startsWith("/9j/"))throw Error("Invalid frame")
        bytes+=Buffer.byteLength(jpeg,"base64")
        if(bytes>32*1024*1024)throw Error("Invalid size")
        times.push(atMs);ready.push(readyMs);await send(JSON.stringify({atMs,jpeg}))
      }
    }
    worker.stdin.end()
    if(await closed.promise!==0 || times.at(-1)!==info.lastMs)throw Error("Invalid tail")
    stop.throwIfAborted()
    for(const view of cells.slice(cell-1))if(times[view.sample-start]!==view.atMs)throw Error("History changed")
    const visual=answer.parse(JSON.parse(stdout))
    const paired=journal?constrainVisual(visual,times,ready,journal):visual
    // A capture can straddle the transition. Withhold one boundary frame on
    // visual loss, preserving the actual detection time separately.
    const held=motion&&paired.boxes.length>1&&["ambiguous","lost","appearance"].includes(paired.reason)?1:0
    const result=held?{...paired,boxes:paired.boxes.slice(0,-1)}:paired
    const history=historyOf(info,start,times,ready,result,motion,held)
    if(history)for(const view of cells.slice(cell-1)){
      if(ready[view.sample-start]!==view.readyMs)throw Error("History changed")
    }
    const track=summarize(info,cell,times,result)
    if(motion){
      track.method="motion";track.actionable=false;track.held=held
      track.meaning="Historical candidates only. Motion state holds one sample until the following observation or clip end. Neither identity nor completion is verified."
      if(held)track.detectedAtMs=ready[paired.boxes.length]
      track.application=journal?{compared:true,corroborated:result.boxes.length,
        conflict:["binding","alignment","evidence"].includes(result.reason)||paired!==visual,verified:false}:{compared:false,verified:false}
    }
    if(history){
      track.untilReadyMs=history.rows.at(-1).readyMs
      track.breakReadyMs=history.interruption?.readyMs??null
      for(const point of track.path)point.readyMs=ready[point.sample-start]
    }
    return {track,history}
  }catch{
    signal.throwIfAborted();throw Error(engineError)
  }finally{
    stop.removeEventListener("abort",kill);kill();await closed.promise
  }
}

export function summarize(info,cell,times,{boxes,reason}){
  const start=info.cells[cell-1].sample,n=boxes.length
  if((reason==="end"?n!==times.length:n>=times.length) || n>125)throw Error("Invalid track length")
  for(let k=1;k<n;k++)if(times[k]-times[k-1]>90)throw Error("Unobserved gap")
  const path=[]
  for(let j=0;j<Math.min(n,12);j++){
    const k=n<=12?j:Math.round(j*(n-1)/11)
    path.push({sample:start+k,atMs:times[k],region:boxes[k]})
  }
  const state=n===0?"unresolved":reason!=="end"?"interrupted":n<2?"single":
    info.trimmed || info.lastMs<1910?"partial":"consistent"
  const cells=info.cells.map(c=>{
    const k=c.sample-start
    const status=k<0?"before":k>=n?"unconfirmed":k===0?"seed":"candidate"
    return {...c,status,...(k>=0&&k<n?{region:boxes[k]}:{})}
  })
  return {state,reason,fromCell:cell,matched:n,examined:Math.min(times.length,n+1),
    untilMs:n?times[n-1]:null,breakAtMs:times[n]??null,path,cells,identityVerified:false,
    meaning:"Visual continuity of recorded samples only. Do not infer business identity or bridge a break. Re-select for a new query."}
}

export function overlay(track){
  const labels={before:"起点前",unconfirmed:"未确认",seed:"起点",candidate:"外观连续"}
  const causes={binding:"记录实例改变",alignment:"位置与记录不符",evidence:"独立凭据缺失",flat:"选区缺少纹理",small:"选区太小",ambiguous:"出现多个相似物",gap:"采样间隔过大",
    jump:"位置突变",motion:"运动不连续",lost:"外观丢失",appearance:"外观变化",blank:"画面空白",
    clipped:"目标越界",stale:"时间无效",seed_mismatch:"起点不一致",geometry:"画面尺寸变化"}
  const reason=causes[track.reason]??"证据不足"
  const until=`+${Math.round(track.untilMs??0)} ms`
  const summary=track.state==="unresolved"?`起点未确认：${reason}，请重选`:
    track.state==="single"?"仅一帧，无法推断轨迹":
    track.held?`+${Math.round(track.breakReadyMs)} ms 起保留；+${Math.round(track.detectedAtMs)} ms 检出${reason}`:
    track.state==="interrupted"?`连续至 ${until}；+${Math.round(track.breakAtMs)} ms ${reason}，已停止`:
    track.state==="partial"?`仅确认至 ${until}，末尾缺测`:`外观连续至 ${until}`
  return {...(track.method==="motion"?{motion:true,conflict:!!track.application?.conflict}:{}),trace:track.cells.map(c=>c.region??[]),labels:track.cells.map(c=>labels[c.status]),summary}
}
