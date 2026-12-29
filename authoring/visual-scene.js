import {z} from "zod"
import {compileEvent,TemporalEvents} from "./time-events.js"

export const maxSceneSeconds=300,sceneFps=12,maxSceneFrames=maxSceneSeconds*sceneFps
const usage="用法：/pulse follow scene 对象甲=完整视图编号,备选编号 对象乙=完整视图编号 [records=来源名] [pace=even] [seconds=4–300] [when=条件]。用 /pulse patterns 查编号。"
export function sceneRequest(raw){
  if(!/^follow scene(?: |$)/.test(raw))return null
  if(raw.length>1200||/[\n\r]/.test(raw))throw Error(usage)
  const input=raw.split(" when=")
  if(input.length>2||input.length===2&&!input[1])throw Error(usage)
  const parts=input[0].split(/ +/).slice(2),timing=/^seconds=([4-9]|[1-9][0-9]{1,2})$/.exec(parts.at(-1))
  if(timing)parts.pop()
  const even=parts.at(-1)==="pace=even";if(even)parts.pop()
  const recordOption=/^records=([a-z][a-z0-9-]{0,31})$/.exec(parts.at(-1))
  if(recordOption)parts.pop()
  if(parts.length<2||parts.length>8)throw Error(usage)
  if(parts.some(part=>part.startsWith("records=")))throw Error(usage)
  const groups=parts.map(part=>{
    const match=/^([a-zA-Z\u4e00-\u9fff][a-zA-Z0-9_\u4e00-\u9fff-]{0,15})=([a-z0-9_@,-]+)$/.exec(part)
    if(!match||match[1]==="seconds")throw Error(usage)
    const keys=match[2].split(",")
    if(keys.length>3||keys.some(k=>!/^[a-z][a-z0-9_-]{0,23}@[a-f0-9]{16}$/.test(k)))throw Error(usage)
    return {name:match[1],keys}
  })
  const keys=groups.flatMap(g=>g.keys)
  if(new Set(keys).size!==keys.length||new Set(groups.map(g=>g.name)).size!==groups.length||keys.length>12)
    throw Error("请为每个对象指定不同的名称与视图编号。每组 1–3 张，共不超过 12 张。")
  const objects=groups.map(g=>({name:g.name,views:g.keys.map(k=>k.split("@")[0])}))
  const condition=input[1]?compileEvent(input[1],objects.map(o=>o.name)):null
  const seconds=timing?Number(timing[1]):6
  if(seconds>maxSceneSeconds)throw Error(usage)
  if(condition?.holdMs>=seconds*1000)throw Error("停留时间必须短于本轮观察。")
  return {keys,objects,seconds,condition,...(recordOption?{readerName:recordOption[1]}:{}),...(even?{even:true}:{})}
}

const unit=z.number().int().min(0).max(1000)
const region=z.tuple([unit,unit,unit,unit]).refine(([x,y,r,b])=>r>x&&b>y)
const slot=z.strictObject({slot:z.number().int().min(1).max(8),segment:z.number().int().min(0).max(maxSceneFrames),
  state:z.enum(["candidate","partial","crowded","unresolved","ambiguous","contested","missing","expired","confirming"]),
  region:region.nullable(),switchFrom:z.number().int().min(1).max(3).optional(),view:z.number().int().min(1).max(3).nullable()})
  .refine(t=>t.state==="candidate"?!!t.region&&t.view!==null&&t.segment>0:!t.region&&t.view===null)
const packet=z.strictObject({status:z.enum(["following","searching","stopped"]),
  reason:z.enum(["match","uncertain","scene","gap","geometry","invalid","size","protocol","timeout"]),targets:z.array(slot).max(8)})
function collision(a,b){
  const area=([x,y,r,s])=>(r-x)*(s-y)
  const overlap=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]))
  return overlap>=.45*(area(a)+area(b)-overlap)
}
export function sceneRelations(targets){
  const result=[]
  for(const [i,a] of targets.entries())for(const b of targets.slice(i+1)){
    if(!a.region||!b.region)continue
    const [x,y,r,s]=a.region,[l,t,u,v]=b.region,dx=(l+u-r-x)/2,dy=(t+v-s-y)/2
    const gap=Math.hypot(Math.max(0,l-r,x-u),Math.max(0,t-s,y-v))
    result.push({a:a.slot,b:b.slot,horizontal:dx>35?"left":dx< -35?"right":"aligned",
      vertical:dy>35?"above":dy< -35?"below":"aligned",near:gap<=130,
      containment:x<=l&&y<=t&&r>=u&&s>=v?"contains":l<=x&&t<=y&&u>=r&&v>=s?"inside":"none"})
  }
  return result
}

export class SceneMemory {
  constructor(objects,condition=null,seconds=6){
    this.windows=seconds>60?[]:null
    this.time=new TemporalEvents(condition)
    this.objects=objects;this.stats=objects.map(({name},i)=>({slot:i+1,name,changes:0,partial:0,crowded:0,conflicts:0,missing:0,newSegments:0,afterLongLoss:0}))
    this.history=[];this.pairs=0;this.lastSeen=[];this.lastSegment=[]
  }
  parse(line){
    const result=packet.parse(JSON.parse(line)),{targets,status,reason}=result
    if(status==="stopped"){if(targets.length||["match","uncertain"].includes(reason))throw Error("protocol");return result}
    if(targets.length!==this.objects.length||targets.some((v,i)=>v.slot!==i+1||v.view>this.objects[i].views.length||v.switchFrom!==undefined&&(!v.view||v.switchFrom===v.view||v.switchFrom>this.objects[i].views.length)))throw Error("protocol")
    const visible=targets.filter(t=>t.region)
    if((visible.length>0)!==(status==="following")||reason!==(visible.length?"match":"uncertain")||
      visible.some((a,i)=>visible.slice(i+1).some(b=>collision(a.region,b.region))))throw Error("protocol")
    return result
  }
  observe(targets,gap,ms,appearance=targets){
    const changes=[]
    for(const [i,t]of targets.entries()){
      // A record veto hides geometry, but does not mean the visual sample was missing.
      const state=appearance[i].state,q=this.stats[i],prev=gap?null:this.history[i],def=this.objects[i]
      if(t.region){
        if(this.lastSegment[i]!==undefined&&this.lastSegment[i]!==t.segment){
          q.newSegments++
          if(ms!==undefined&&this.lastSeen[i]!==undefined&&ms-this.lastSeen[i]>2500)q.afterLongLoss++
        }
        this.lastSegment[i]=t.segment;this.lastSeen[i]=ms
      }
      if(state==="partial")q.partial++
      if(state==="crowded")q.crowded++
      if(state==="missing")q.missing++
      if(state==="ambiguous"||state==="contested")q.conflicts++
      if(t.view&&prev?.pending&&t.switchFrom===prev.view&&prev.view!==t.view){
        q.changes++;changes.push({slot:t.slot,from:def.views[prev.view-1],to:def.views[t.view-1]})
      }
      this.history[i]=t.view?{view:t.view}:t.state==="confirming"&&prev?.view&&!prev.pending?{view:prev.view,pending:true}:null
    }
    const relations=sceneRelations(targets);this.pairs+=relations.length
    // At most ten historical buckets. Count only published observations, after any record veto.
    if(this.windows&&Number.isFinite(ms)&&ms>=0&&ms<maxSceneSeconds*1000){
      const fromMs=Math.floor(ms/30000)*30000
      let w=this.windows.at(-1)
      if(!w||w.fromMs!==fromMs){
        w={fromMs,lastMs:Math.floor(ms),frames:0,complete:0,mixed:0,withheld:0,breaks:0};this.windows.push(w)
      }
      const count=targets.filter(t=>t.region).length
      w.lastMs=Math.floor(ms);w.frames++;w.breaks+=Number(!!gap)
      if(count===targets.length)w.complete++;else if(count)w.mixed++;else w.withheld++
    }
    const temporal=ms===undefined?null:this.time.step(targets,ms,gap)
    return {relations,changes,...(temporal?{temporal}:{})}
  }
  describe(data){
    const advice=[]
    for(const q of this.stats){
      if(q.crowded>=2)advice.push(`${q.name}：候选过多，请缩小观察范围或换用更有区分度的视图。`)
      else if(q.conflicts>=3)advice.push(`${q.name}：请先分开相似图案，或补一张有区分细节的视图。`)
      else if(q.partial>=3)advice.push(`${q.name}：多次仅见局部，请在无遮挡时重新核对。`)
      else if(q.missing>=5)advice.push(`${q.name}：多帧未匹配；若画面中仍可见，可补充该外观。`)
    }
    return {time:this.time.report(!!data),
      ...(this.windows?{windows:this.windows.map(w=>({...w}))}:{}),
      relations:data?.relations?.map(t=>({...t}))??[],changes:data?.changes?.map(t=>({...t}))??[],
      history:this.stats.map(v=>({...v})),pairFrames:this.pairs,advice}
  }
  annotate(targets){return targets.map((t,i)=>({...t,name:this.objects[i].name,appearance:t.view?this.objects[i].views[t.view-1]:null,region:t.region?.slice()??null}))}
  clear(){this.history=[];this.lastSeen=[];this.lastSegment=[];this.time.close()}
}
