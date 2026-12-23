// Source time is the only clock that can add evidence. No timers, saved grants or actions.
import {z} from "zod"

const usage="条件示例：星与叶持续靠近后，星进入区域(460,250,630,750)并停留300毫秒。区域为客户区千分坐标，时长 80–5000 毫秒。"
export function compileEvent(text,names){
  if(typeof text!=="string"||!text||text.length>180||/[\n\r]/.test(text))throw Error(usage)
  const normalized=text.replaceAll("，",",").replaceAll("（","(").replaceAll("）",")").replaceAll(" ","").replace(/(?:请)?(?:提醒我|告诉我)[。！!]?$/u,"").replace(/[,。]$/u,"")
  const results=new Map(),keep=rule=>results.set(JSON.stringify(rule),rule)
  function zone(source,prefix){
    for(const [i,label] of names.entries()){
      if(!source.startsWith(label))continue
      const area=/^(进入|离开)(?:指定)?区域[(]([0-9,]+)[)](?:并)?(?:停留|保持|持续)(超过|至少)?([0-9]+)(?:毫秒|ms)$/.exec(source.slice(label.length))
      if(!area)continue
      const coords=area[2].split(",");if(coords.length!==4||coords.some(v=>!/^(0|[1-9][0-9]{0,3})$/.test(v)||Number(v)>1000))continue
      const [x,y,r,b]=coords.map(Number),hold=Number(area[4]);if(r-x<20||b-y<20||hold<80||hold>5000)continue
      keep({...prefix,slot:i+1,zone:[x,y,r,b],edge:area[1]==="进入"?"enter":"leave",holdMs:hold,strict:area[3]==="超过"})
    }
  }
  zone(normalized,{})
  // Enumerate bound names, including names beginning with 先 or ending with 持续.
  for(const [i,a]of names.entries())for(const [j,b]of names.entries()){
    if(i===j)continue
    for(const prefix of ["","先"])for(const join of ["与","和"]){
      const key=prefix+a+join+b;if(!normalized.startsWith(key))continue
      const match=/^(?:持续|正在)?(靠近|远离)(.*)$/.exec(normalized.slice(key.length));if(!match)continue
      const rule={pair:[i+1,j+1],trend:match[1]==="靠近"?"approach":"depart"}
      if(!match[2])keep(rule)
      for(const split of ["之后","随后","然后","后","再"]){
        const tail=match[2].replace(/^,/,"");if(!tail.startsWith(split))continue
        const rest=tail.slice(split.length).replace(/^,/,"");zone(rest,rule);if(rest.startsWith("再"))zone(rest.slice(1),rule)
      }
    }
  }
  if(results.size!==1)throw Error(results.size?"对象名或条件有多种解释，请为对象换成不同的简称。":usage)
  return results.values().next().value
}
export function eventText(rule,names){
  const parts=[]
  if(rule.pair)parts.push(rule.pair.map(n=>names[n-1]).join("与")+(rule.trend==="approach"?"持续靠近":"持续远离"))
  if(rule.slot)parts.push(names[rule.slot-1]+(rule.edge==="enter"?"进入":"离开")+`区域(${rule.zone.join(",")})并保持${rule.strict?"超过":"至少"}${rule.holdMs}毫秒`)
  return parts.join("，再")
}
export function recentEvent(e,names){
  const label={approach:"靠近",depart:"远离",steady:"距离稳定",near:"接近",far:"分开",pause:"暂停计时",resume:"继续计时",enter:"进入",leave:"离开",break:"证据中断",interval:"帧距过长，重新计时",alert:"已提醒"}
  const who=e.pair?.map(n=>names[n-1]).join("与")??(e.slot?names[e.slot-1]:"")
  return `${Math.round(e.ms)} ms ${who}${label[e.type]??e.type}`
}
const time=x=>Math.round(x*100)/100
const center=([x,y,r,b])=>[(x+r)/2,(y+b)/2]
const dist=([x,y],[u,v])=>Math.hypot(u-x,v-y)
const MAX_STEP=180,PAUSE=420,ORDER=1100,EDGE=8
const objectName=z.string().regex(/^[a-zA-Z\u4e00-\u9fff][a-zA-Z0-9_\u4e00-\u9fff-]{0,15}$/)
const coordinate=z.number().int().min(0).max(1000)
const point=z.union([z.tuple([coordinate,coordinate]),z.literal("partial"),z.literal("conflict"),z.null()])
export const eventProbe=z.strictObject({action:z.literal("eventProbe"),names:z.array(objectName).min(2).max(4).refine(v=>new Set(v).size===v.length),condition:z.string().min(1).max(180),
  frames:z.array(z.strictObject({ms:z.number().min(0).max(12000),points:z.array(point).min(2).max(4),gap:z.boolean().optional()})).max(144).optional()})

function trend(samples){
  if(samples.length<3||samples.at(-1).ms-samples[0].ms<120)return "unknown"
  const delta=samples.at(-1).distance-samples[0].distance
  let back=0;for(let i=1;i<samples.length;i++)back+=Math.max(0,-Math.sign(delta)*(samples[i].distance-samples[i-1].distance))
  if(Math.abs(delta)<18||back>7)return "steady"
  return delta<0?"approach":"depart"
}
function zoneSide([x,y],[l,t,r,b]){
  const margin=Math.min(x-l,y-t,r-x,b-y)
  return margin>=EDGE?"in":margin<=-EDGE?"out":"border"
}
function compatible(a,b){
  const limit=Math.max(32,Math.min(100,.65*Math.min(a.region[2]-a.region[0],a.region[3]-a.region[1])))
  return a.view===b.view&&dist(center(a.region),center(b.region))<=limit
}
function pairKey(a,b){return a<b?`${a}:${b}`:`${b}:${a}`}

export class TemporalEvents {
  constructor(rule=null){
    this.rule=rule;this.timeline=[];this.lastAlert=null;this.latched=false;this.tracks=new Map();this.alarms=0;this.total=0;this.last=null;this.latest=null;this.finished=false
    this.reset()
  }
  reset(){
    this.tracks.clear();this.invalidate()
  }
  invalidate(){
    this.side=null;this.pending=null;this.armed=null;this.dwell=null;this.pauseAt=null;this.pausedSlot=null;this.lastRequired=null;this.pendingPause=false
  }
  emit(type,ms,detail={}){
    const record={seq:++this.total,type,ms:time(ms),...detail};this.timeline.push(record)
    if(this.timeline.length>64)this.timeline.shift()
  }
  alert(ms,detail){this.alarms++;this.lastAlert=time(ms);this.emit("alert",ms,{number:this.alarms,...detail});this.latched=true}
  pair(a,b,ms){
    const ids=[a.slot,b.slot],key=pairKey(...ids)
    if(!a.region||!b.region){this.tracks.delete(key);return {pair:ids,trend:"unknown",distance:null,near:null}}
    const distance=dist(center(a.region),center(b.region)),prior=this.tracks.get(key)
    const current=prior&&a.segment===prior.a&&b.segment===prior.b?prior:{a:a.segment,b:b.segment,samples:[],trend:"unknown",near:null,probe:null}
    this.tracks.set(key,current);current.samples.push({ms,distance});current.samples=current.samples.filter(s=>ms-s.ms<=300).slice(-8)
    const direction=trend(current.samples)
    if(direction!==current.trend&&direction!=="unknown")this.emit(direction,ms,{pair:ids,distance:time(distance)})
    current.trend=direction
    const [l,t,r,d]=a.region,[x,y,u,v]=b.region,gap=Math.hypot(Math.max(0,l-u,x-r),Math.max(0,t-v,y-d))
    const near=gap<=120?true:gap>=140?false:null
    if(near==null||near===current.near)current.probe=null
    else if(near===current.probe){
      if(current.near!==null)this.emit(near?"near":"far",ms,{pair:ids})
      current.near=near;current.probe=null
    }else current.probe=near
    return {pair:ids,trend:direction,distance:time(distance),near:current.near}
  }
  area(target,ms){
    const rule=this.rule,side=zoneSide(center(target.region),rule.zone),wanted=rule.edge==="enter"?"in":"out"
    if(this.longStep){
      if(this.dwell&&!this.latched){this.dwell={ms:0,started:ms,last:ms};this.emit("interval",ms,{slot:rule.slot})}
      this.pending=null
    }
    if(side==="border"){
      this.pending=null;this.dwell=null;return "border"
    }
    if(side!==wanted)this.dwell=null
    if(side!==this.side){
      if(this.pending?.side!==side)this.pending={side,first:ms,eligible:!rule.pair||this.armed!==null&&this.armed<ms&&ms-this.armed<=ORDER}
      else if(ms-this.pending.first>=12){
        const prior=this.side;this.side=side
        if(prior!==null)this.emit(side==="in"?"enter":"leave",ms,{slot:rule.slot,since:time(this.pending.first)})
        if(side!==wanted){this.latched=false;this.armed=null}
        if(prior!==null&&side===wanted&&!this.latched&&this.pending.eligible){
          this.dwell={ms:ms-this.pending.first,started:this.pending.first,last:ms};this.armed=null
        }
        this.pending=null
      }
    }else{
      this.pending=null
      if(this.dwell){if(this.dwell.last!==null)this.dwell.ms+=ms-this.dwell.last;this.dwell.last=ms}
    }
    if(this.dwell&&!this.latched&&(rule.strict?this.dwell.ms>rule.holdMs:this.dwell.ms>=rule.holdMs)){
      this.alert(ms,{slot:target.slot,edge:rule.edge,observedMs:time(this.dwell.ms),since:time(this.dwell.started)})
    }
    return side
  }
  step(targets,ms,gap=false){
    if(this.finished)throw Error("本轮已结束。")
    if(!Number.isFinite(ms)||ms<0||this.last!==null&&ms<=this.last)throw Error("来源时刻必须严格递增。")
    const before=this.total,alerts=this.alarms,previous=this.last,rule=this.rule
    if(gap||previous!==null&&ms-previous>MAX_STEP){this.reset();this.emit("break",ms,{reason:"gap"})}
    this.longStep=previous!==null&&ms-previous>120
    this.last=ms;const pairs=[]
    for(const [i,a] of targets.entries())for(const b of targets.slice(i+1))pairs.push(this.pair(a,b,ms))
    const focus=rule?.pair&&pairs.find(p=>pairKey(...p.pair)===pairKey(...rule.pair))
    let position=null
    if(rule?.zone){
      const target=targets[rule.slot-1],required=[...new Set([rule.slot,...(rule.pair??[])])].map(n=>targets[n-1])
      const losing=required.filter(v=>!v.region)
      const wanted=rule.edge==="enter"?"in":"out"
      if(losing.length){
        const held=losing[0],pause=held.state==="partial"||held.state==="confirming"&&this.pauseAt!==null
        const unconfirmed=this.pending?.eligible&&this.pending.side===wanted&&this.side!==null
        const mayPause=(this.dwell||unconfirmed)&&!this.latched&&losing.length===1&&pause&&this.lastRequired&&
          (!this.pausedSlot||this.pausedSlot===held.slot)&&(!target.region||zoneSide(center(target.region),rule.zone)===wanted)&&
          required.every((t,i)=>!t.region||t.view===this.lastRequired[i].view&&t.segment===this.lastRequired[i].segment)
        if(mayPause){
          if(this.pauseAt===null){this.pauseAt=previous;this.pendingPause=!!unconfirmed;this.pausedSlot=held.slot;this.emit("pause",ms,{slot:held.slot})}
          if(this.dwell)this.dwell.last=null
        }
        if(!mayPause||ms-this.pauseAt>PAUSE){
          if(this.dwell&&!this.latched)this.emit("break",ms,{reason:"evidence"})
          this.invalidate()
        }
        position="unknown"
      }else{
        if(this.pauseAt!==null){
          const valid=ms-this.pauseAt<=PAUSE&&required.every((t,i)=>compatible(this.lastRequired[i],t))&&zoneSide(center(target.region),rule.zone)===wanted
          this.emit(valid?"resume":"break",ms,{slot:this.pausedSlot,pausedMs:time(ms-this.pauseAt)})
          this.pauseAt=null;this.pausedSlot=null
          if(!valid)this.invalidate()
          else if(this.pendingPause){
            // The pre-occlusion sample can preserve order, never time or confirmation.
            this.pending=null;this.pendingPause=false
          }
        }else if(this.lastRequired&&required.some((t,i)=>t.view!==this.lastRequired[i].view||t.segment!==this.lastRequired[i].segment)){
          this.invalidate();this.emit("break",ms,{reason:"segment"})
        }
        this.lastRequired=required
        position=this.area(target,ms)
        if(focus?.trend===rule.trend&&rule.pair&&position===(rule.edge==="enter"?"out":"in"))this.armed=ms
        else if(focus&&["approach","depart"].includes(focus.trend)&&focus.trend!==rule.trend)this.armed=null
      }
    }else if(focus){
      if(focus.trend===rule.trend&&!this.latched)this.alert(ms,{pair:rule.pair,trend:rule.trend})
      if(focus.trend!==rule.trend&&focus.trend!=="unknown")this.latched=false
    }
    this.latest={ms:time(ms),pairs,position,stable:this.side,observedMs:time(this.dwell?.ms??0),paused:this.pauseAt!==null,
      armed:this.armed!==null&&ms-this.armed<=ORDER,matched:this.alarms!==alerts}
    return {snapshot:structuredClone(this.latest),events:this.timeline.filter(e=>e.seq>before).map(e=>structuredClone(e))}
  }
  report(valid){return {condition:structuredClone(this.rule),current:valid&&!this.finished?structuredClone(this.latest):null,
    history:{count:this.total,omitted:this.total-this.timeline.length,alerts:this.alarms,events:structuredClone(this.timeline)}}}
  close(){this.reset();this.latest=null;this.finished=true}
}

export function probeEvent(input){
  const {names,condition,frames=[]}=eventProbe.parse(input),spec=compileEvent(condition,names),watch=new TemporalEvents(spec)
  const result=frames.map(({ms,points,gap})=>{
    if(points.length!==names.length)throw Error("每帧按名称顺序提供所有点。")
    const values=points.map((p,i)=>Array.isArray(p)?{slot:i+1,state:"candidate",view:1,segment:1,region:[p[0]-1,p[1]-1,p[0]+1,p[1]+1]}:
      {slot:i+1,state:p==="partial"?"partial":p==="conflict"?"contested":"missing",region:null})
    return watch.step(values,ms,gap).snapshot.matched
  })
  return {simulation:true,description:eventText(spec,names),condition:spec,ordinals:result.flatMap((v,i)=>v?[i+1]:[]),history:watch.report(false).history,actionable:false}
}
