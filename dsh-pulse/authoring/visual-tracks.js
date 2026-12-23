import {z} from "zod"
import {parseFind} from "./find.js"

const unit=z.number().int().min(0).max(1000)
const rectangle=z.tuple([unit,unit,unit,unit]).refine(([l,t,r,b])=>r>l&&b>t)
const stamp=z.number().finite().nonnegative()
export const trackFrame=z.strictObject({kind:z.literal("follow-blobs"),id:z.number().int(),source:z.string().min(1).max(64),
  ordinal:z.number().int().min(1).max(720),acquired:stamp,ready:stamp,sent:stamp,overflow:z.boolean(),
  blobs:z.array(z.strictObject({box:rectangle,shade:z.string().regex(/^[0-9a-f]{64}$/)})).max(6)})
export function parseTracks(raw){
  if(!/^follow tracks(?: |$)/.test(raw))return null
  const usage="用法：/pulse follow tracks 红色方块 count=2 [fps=30] [seconds=4]。同一颜色和形状，2–4 个，30 或 60 档，4–12 秒。"
  const m=/^follow tracks ([红橙黄绿青蓝紫粉]色?(?:方块|正方形|圆形|圆|矩形|长方形|色块)) count=([234])(?: fps=(30|60))?(?: seconds=([4-9]|1[012]))?$/.exec(raw)
  if(!m||raw.length>100||/[\r\n]/.test(raw))throw Error(usage)
  const term=parseFind("follow find "+m[1]).terms[0],count=Number(m[2])
  return {terms:Array.from({length:count},()=>({...term})),count,hz:Number(m[3]??30),seconds:Number(m[4]??4),again:false}
}

const center=b=>[(b[0]+b[2])/2,(b[1]+b[3])/2]
const norm=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const side=b=>Math.min(b[2]-b[0],b[3]-b[1])
function texture(a,b){let sum=0;for(let i=0;i<64;i++)sum+=(parseInt(a[i],16)-parseInt(b[i],16))**2;return Math.sqrt(sum/64)}
function velocity(points){
  const end=points.at(-1),start=points.find(v=>end.ms-v.ms<=150)
  if(!start||end.ms-start.ms<20)return [0,0]
  return end.xy.map((v,i)=>Math.max(-1.1,Math.min(1.1,(v-start.xy[i])/(end.ms-start.ms))))
}
// Enumerate partial one-to-one assignments (at most four slots and six observations).
function assign(costs,margin){
  const alternatives=[],used=new Set(),picks=[]
  function search(i,cost){
    if(i===costs.length){alternatives.push({cost,picks:[...picks]});return}
    picks[i]=-1;search(i+1,cost+1.6)
    for(const [j,v]of costs[i].entries())if(v<1.6&&!used.has(j)){
      picks[i]=j;used.add(j);search(i+1,cost+v);used.delete(j)
    }
  }
  search(0,0);alternatives.sort((a,b)=>a.cost-b.cost);const best=alternatives[0]
  return best.picks.map((j,i)=>alternatives.some(q=>q.cost-best.cost<margin&&q.picks[i]!==j)?-2:j)
}

// Minimise relative distance over the shared unsampled interval, in object widths/heights.
function sweep(a,b,p,q){
  const span=Math.min(p.dt,q.dt)
  const v=[0,1].map(k=>{
    const scale=((a.box[k+2]-a.box[k])+(b.box[k+2]-b.box[k]))/2
    const start=(p.xy[k]-q.xy[k])/scale
    const speed=(p.xy[k]-p.last[k])/(p.dt||1)-(q.xy[k]-q.last[k])/(q.dt||1)
    return [start,speed*span/scale]
  })
  const [[x,dx],[y,dy]]=v
  const t=Math.min(1,Math.max(0,(x*dx+y*dy)/(dx*dx+dy*dy||1)))
  return Math.hypot(x-t*dx,y-t*dy)
}

export class VisualTracks {
  constructor(count,policy="guarded"){
    if(!Number.isInteger(count)||count<2||count>4||!["nearest","predict","guarded"].includes(policy))throw Error("轨迹参数不符合约定。")
    this.count=count;this.policy=policy;this.slots=[];this.last=null;this.stats={resolved:0,unknown:0,recovered:0,ambiguous:0,expired:0,overflows:0}
  }
  reset(){this.slots=[];this.last=null}
  step(ms,blobs,overflow=false){
    if(!Number.isFinite(ms)||ms<0||this.last!==null&&(ms<=this.last||ms-this.last>240))return {status:"stopped",reason:"gap",targets:[]}
    this.last=ms;const careful=this.policy==="guarded"
    const observations=blobs.map(b=>({...b,xy:center(b.box)})).sort((a,b)=>a.xy[0]-b.xy[0]||a.xy[1]-b.xy[1])
    if(!this.slots.length){
      if(overflow||observations.length!==this.count)return {status:"stopped",reason:observations.length<this.count&&!overflow?"missing":"ambiguous",targets:[]}
      this.slots=observations.map(({box,shade,xy})=>({box,shade,points:[{ms,xy}],seen:ms,segment:1,uncertain:false,pending:null,blocked:false}))
    }
    if(overflow)this.stats.overflows++
    const forecast=this.slots.map(t=>{
      const dt=ms-t.seen,last=t.points.at(-1).xy,v=this.policy==="nearest"?[0,0]:velocity(t.points)
      const xy=last.map((x,i)=>x+Math.max(-175,Math.min(175,v[i]*dt)))
      const range=Math.min(220,Math.max(30,.55*side(t.box))+dt*.37+Math.hypot(...v)*dt*.22)
      return {dt,xy,range,last}
    })
    const scores=this.slots.map((t,i)=>observations.map(o=>{
      const b=o.box,a=t.box,p=forecast[i],distance=norm(p.xy,o.xy)
      if(overflow||t.blocked||p.dt>460||distance>p.range||norm(p.last,o.xy)>35+1.25*p.dt)return Infinity
      for(const k of [0,1]){const ratio=(b[k+2]-b[k])/(a[k+2]-a[k]);if(ratio<.78||ratio>1.24)return Infinity}
      const mismatch=careful?texture(t.shade,o.shade):0
      return mismatch>2.1?Infinity:distance/p.range+mismatch*.24
    }))
    const chosen=assign(scores,careful ? .24 : 0)
    if(careful){
      // Do not use one merged region as evidence for either participant.
      const veto=new Set()
      for(let i=0;i<this.count;i++)for(let j=i+1;j<this.count;j++){
        const a=this.slots[i],b=this.slots[j],p=forecast[i],q=forecast[j]
        if(p.dt>460||q.dt>460||a.blocked||b.blocked)continue
        const separation=sweep(a,b,p,q)
        const incomplete=chosen[i]<0||chosen[j]<0
        if(incomplete&&separation<1.45){veto.add(i);veto.add(j)}
        // With the same texture both a bounce and a crossing can explain a blind interval.
        if(texture(a.shade,b.shade)<=1.3&&
           (separation<1.95&&(incomplete||a.uncertain||b.uncertain)||separation<.75)){
          a.blocked=b.blocked=true;veto.add(i);veto.add(j)
        }
      }
      for(const i of veto)chosen[i]=-2
    }
    const targets=this.slots.map((t,i)=>{
      const j=chosen[i],p=forecast[i],o=observations[j]
      const hidden=state=>{
        t.uncertain=true;this.stats.unknown++;if(state!=="confirming")t.pending=null
        if(state==="ambiguous")this.stats.ambiguous++;if(state==="expired")this.stats.expired++
        return {slot:i+1,state,segment:t.segment,region:null}
      }
      if(p.dt>460)return hidden("expired")
      if(t.blocked||j===-2||overflow)return hidden("ambiguous")
      if(!o)return hidden(observations.length>=this.count?"different":"missing")
      if(t.uncertain){
        if(!t.pending||ms-t.pending.ms>120||norm(o.xy,t.pending.xy)>24+1.25*(ms-t.pending.ms)){t.pending={ms,xy:o.xy};return hidden("confirming")}
        if(ms-t.pending.ms<12)return hidden("confirming")
        t.segment++;this.stats.recovered++;t.points=[t.pending];t.pending=null;t.uncertain=false
      }
      if(t.seen!==ms)t.points.push({ms,xy:o.xy});t.points=t.points.filter(v=>ms-v.ms<=150).slice(-12);t.seen=ms;this.stats.resolved++
      return {slot:i+1,state:t.segment===1?"following":"candidate",segment:t.segment,region:o.box.slice()}
    })
    const visible=targets.some(v=>v.region)
    return {status:visible?"following":"searching",reason:visible?"match":"uncertain",targets}
  }
}
