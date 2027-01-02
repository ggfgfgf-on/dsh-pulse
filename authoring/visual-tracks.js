import {z} from "zod"
import {parseFind} from "./find.js"
import {RelativeMotion,center,norm,side,texture,appearance,project,grade,motionStats,observeMotion,learnModel,motionSummary,separated,sizeOK,successor} from "./track-motion.js"

export const maximumTrackSeconds=1800
const unit=z.number().int().min(0).max(1000)
const rectangle=z.tuple([unit,unit,unit,unit]).refine(([l,t,r,b])=>r>l&&b>t)
const stamp=z.number().finite().nonnegative()
export const trackFrame=z.strictObject({kind:z.literal("follow-blobs"),id:z.number().int(),source:z.string().min(1).max(64),
  ordinal:z.number().int().min(1).max(maximumTrackSeconds*60),acquired:stamp,ready:stamp,sent:stamp,overflow:z.boolean(),
  clipped:z.boolean().optional(),
  anchors:z.array(z.number().int().min(0).max(48)).max(10).optional(),
  blobs:z.array(z.strictObject({box:rectangle,shade:z.string().regex(/^[0-9a-f]{64}$/),detail:z.string().regex(/^[0-9a-f]{48}$/).nullish()})).max(10)})
export function parseTracks(raw){
  if(!/^follow tracks(?: |$)/.test(raw))return null
  const usage="用法：/pulse follow tracks 红色方块 count=2..8 [recover [uia|auto]] [fps=30|60] [seconds=N]。普通 4–12 秒，recover 4–1800 秒。auto 在分离后另编新代次；uia 需窗口提供原生记录标记。"
  const m=/^follow tracks ([红橙黄绿青蓝紫粉]色?(?:方块|正方形|圆形|圆|矩形|长方形|色块)) count=([2-8])(?: (recover)( uia| auto)?)?(?: fps=(30|60))?(?: seconds=([1-9][0-9]{0,3}))?$/.exec(raw)
  if(!m||raw.length>100||/[\r\n]/.test(raw))throw Error(usage)
  const term=parseFind("follow find "+m[1]).terms[0],count=Number(m[2])
  const extended=!!m[3],seconds=Number(m[6]??(extended?12:4))
  if(seconds<4||seconds>(extended?maximumTrackSeconds:12))throw Error(usage)
  return {terms:Array.from({length:count},()=>({...term})),count,hz:Number(m[5]??30),seconds,...(extended?{extended:true}:{}),...(m[4]===" uia"?{marked:true}:m[4]===" auto"?{auto:true}:{}),again:false}
}

function velocity(points){
  const end=points.at(-1),start=points.find(v=>end.ms-v.ms<=150)
  if(!start||end.ms-start.ms<20)return [0,0]
  return end.xy.map((v,i)=>Math.max(-1.1,Math.min(1.1,(v-start.xy[i])/(end.ms-start.ms))))
}
// For each target, compare the best full assignment with the best full assignment
// that changes that target. A mask represents occupied detections; misses do not
// consume a detection. Keep one prefix/suffix cost per mask, not all permutations.
function assign(costs,margin){
  const n=costs.length,m=costs[0]?.length??0,miss=1.6
  if(m>10)return Array(n).fill(-2)
  const width=1<<m,tail=Array.from({length:n+1},()=>new Float64Array(width))
  const edges=costs.map(row=>row.flatMap((cost,j)=>cost<miss?[[1<<j,cost,j]]:[]))
  for(let i=n-1;i>=0;i--){
    const next=tail[i+1]
    for(let mask=0;mask<width;mask++){
      let best=miss+next[mask]
      for(const [bit,cost] of edges[i])if(!(mask&bit))best=Math.min(best,cost+next[mask|bit])
      tail[i][mask]=best
    }
  }
  const result=[],optimum=tail[0][0]
  let prefix=new Float64Array(width).fill(Infinity),path=0
  prefix[0]=0
  for(let i=0;i<n;i++){
    const next=tail[i+1],forward=new Float64Array(width).fill(Infinity)
    let choice=-1,best=miss+next[path],ambiguous=false
    for(const [bit,cost,j] of edges[i])if(!(path&bit)&&cost+next[path|bit]<best){best=cost+next[path|bit];choice=j}
    for(let mask=0;mask<width;mask++){
      const start=prefix[mask]
      if(!Number.isFinite(start))continue
      forward[mask]=Math.min(forward[mask],start+miss)
      if(margin>0&&choice!==-1&&start+miss+next[mask]-optimum<margin)ambiguous=true
      for(const [bit,cost,j] of edges[i]){
        if(mask&bit)continue
        const after=mask|bit
        forward[after]=Math.min(forward[after],start+cost)
        if(margin>0&&choice!==j&&start+cost+next[after]-optimum<margin)ambiguous=true
      }
    }
    if(choice!==-1)path|=1<<choice
    result.push(ambiguous?-2:choice);prefix=forward
  }
  return result
}

function completeMatch(edges){
  const owner=Array(edges.length).fill(-1)
  function augment(i,seen){
    for(const j of edges[i]){
      if(seen.has(j))continue
      seen.add(j)
      if(owner[j]===-1||augment(owner[j],seen)){owner[j]=i;return true}
    }
    return false
  }
  return edges.every((_,i)=>augment(i,new Set()))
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
    this.single=count===1&&policy==="candidate"
    if(!this.single&&(!Number.isInteger(count)||count<2||count>8||!["nearest","predict","guarded"].includes(policy)))throw Error("轨迹参数不符合约定。")
    this.count=count;this.policy=policy;this.slots=[];this.last=null;this.stats={resolved:0,unknown:0,recovered:0,ambiguous:0,expired:0,overflows:0}
  }
  reset(){this.slots=[];this.last=null}
  step(ms,blobs,overflow=false){
    if(!Number.isFinite(ms)||ms<0||this.last!==null&&(ms<=this.last||ms-this.last>240))return {status:"stopped",reason:"gap",targets:[]}
    this.last=ms;const careful=this.single||this.policy==="guarded"
    const observations=blobs.map(b=>({...b,xy:center(b.box)})).sort((a,b)=>a.xy[0]-b.xy[0]||a.xy[1]-b.xy[1])
    if(!this.slots.length){
      if(overflow||observations.length!==this.count)return {status:"stopped",reason:observations.length<this.count&&!overflow?"missing":"ambiguous",targets:[]}
      this.slots=observations.map(({box,shade,xy})=>({box,shade,points:[{ms,xy}],seen:ms,segment:1,uncertain:false,pending:null,blocked:false}))
      // A single observation is a seed only. It has no inherited identity.
      if(this.single){
        const slot=this.slots[0];slot.uncertain=true;slot.segment=0
        slot.pending={ms,xy:observations[0].xy}
        return {status:"searching",reason:"confirming",targets:[{slot:1,state:"confirming",segment:1,region:null}]}
      }
    }
    if(this.single&&observations.length>1)overflow=true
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
        const same=texture(a.shade,b.shade)<=1.3
        const shared=scores[i].some((cost,k)=>cost<1.6&&scores[j][k]<1.6)
        if(same&&incomplete&&shared){
          a.blocked=b.blocked=true;veto.add(i);veto.add(j);continue
        }
        if(incomplete&&separation<1.45){veto.add(i);veto.add(j)}
        // With the same texture both a bounce and a crossing can explain a blind interval.
        if(same&&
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
        return {slot:i+1,state,segment:Math.max(1,t.segment),region:null}
      }
      if(p.dt>460)return hidden("expired")
      if(t.blocked||j===-2||overflow)return hidden("ambiguous")
      if(!o)return hidden(observations.length>=this.count?"different":"missing")
      if(t.uncertain){
        if(!t.pending||ms-t.pending.ms>120||norm(o.xy,t.pending.xy)>24+1.25*(ms-t.pending.ms)){t.pending={ms,xy:o.xy};return hidden("confirming")}
        if(ms-t.pending.ms<12)return hidden("confirming")
        if(this.three&&t.pending.hits!==2){t.pending={ms,xy:o.xy,hits:2};return hidden("confirming")}
        t.segment++;this.stats.recovered++;t.points=[t.pending];t.pending=null;t.uncertain=false
      }
      if(t.seen!==ms)t.points.push({ms,xy:o.xy});t.points=t.points.filter(v=>ms-v.ms<=150).slice(-12);t.seen=ms;this.stats.resolved++
      return {slot:i+1,state:!this.single&&t.segment===1?"following":"candidate",segment:t.segment,region:o.box.slice()}
    })
    const visible=targets.some(v=>v.region)
    return {status:visible?"following":"searching",reason:visible?"match":"uncertain",targets}
  }
}

// Extended observations keep immutable first-view features, bounded motion and
// per-slot generations. No projection is exposed as an observed region.
const stop=reason=>({status:"stopped",reason,targets:[]})
const separatedAll=points=>points.every((a,i)=>points.every((b,j)=>i===j||separated(a,b)))
function seeded(point,ms,generation){
  return {box:point.box.slice(),shade:point.shade,detail:point.detail,anchor:point.anchor,generation,
    segment:1,seen:ms,points:[{xy:point.xy,ms}],blocked:false,uncertain:false,pending:null,cool:0,fit:{n:0,loss:[0,0,0],mode:0},
    visible:0,withheld:0,miss:0,recovered:0,longestGap:0,loss:null,motion:motionStats()}
}
function displayed(s,i,point,proof){
  return {slot:i+1,state:s.generation>1||s.segment>1?"candidate":"following",generation:s.generation,
    segment:s.segment,region:point.box.slice(),evidence:proof}
}
function hidden(s,i,state,why){
  if(state!=="confirming")s.pending=null
  s.uncertain=true
  return {slot:i+1,state,segment:s.segment,generation:s.generation,region:null,evidence:why}
}
function score(s,o,p,marked){
  if(s.blocked||!sizeOK(s.box,o.box,.27))return Infinity
  if(marked&&s.anchor!==o.anchor)return Infinity
  const d=appearance(s,o)
  if(d>2.1)return Infinity
  if(marked)return d*.25
  const distance=norm(p.xy,o.xy)
  if(p.dt>460||distance>p.range||norm(p.last,o.xy)>35+1.25*p.dt)return Infinity
  return distance/p.range+d*.24
}
function stableSet(current,prior,ms,marked){
  if(!prior||prior.length!==current.length)return false
  return current.every((o,i)=>successor(prior[i],o,ms)&&(!marked||o.anchor===prior[i].anchor)&&
    prior.every((old,j)=>i===j||marked||appearance(old,o)>1.3||norm(old.xy,o.xy)>norm(prior[i].xy,o.xy)+12))
}

export class RecoveryTracks extends VisualTracks {
  constructor(count,{marked=false,auto=false}={}){
    super(count);this.marked=marked;this.generation=1;this.windows=[];this.events=[];this.rebase=null;this.previous=[]
    this.auto=auto&&!marked;this.probe=null;this.zoom=null
    Object.assign(this.stats,{longRecoveries:0,renumbered:0,partialRegroups:0,regroupTimeouts:0,skippedGaps:0,
      automaticGroups:0,rescaledGroups:0,recordRecoveries:0,recordMissing:0,edgeFrames:0,unconfirmedFrames:0,completeFrames:0,mixedFrames:0})
    this.motion=motionStats();this.history=[];this.relations=new RelativeMotion()
  }
  reset(){super.reset();this.relations?.reset();this.relative=[];this.zoom=null;this.probe=null;this.previous=[];this.windows=[];this.events=[];this.rebase=null;this.history=[]}
  requestRebase(numbers=null){
    if(!this.slots.length||this.rebase||this.marked)return false
    const full=numbers===null
    const selected=full?this.slots.map((_,i)=>i+1):numbers
    if(!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length||
      selected.some(n=>!Number.isInteger(n)||n<1||n>this.count))return false
    const indices=selected.map(n=>n-1).sort((a,b)=>a-b)
    if(!full&&this.slots.some((s,i)=>indices.includes(i)!==s.uncertain))return false
    this.zoom=null;this.probe=null
    for(const i of indices){this.slots[i].blocked=true;this.slots[i].pending=null}
    this.rebase={indices,frames:0,points:null,since:this.last,full:indices.length===this.count}
    return true
  }
  slotReport(s,i,ms){
    const open=s.loss===null?0:Math.max(0,ms-s.loss)
    return {slot:i+1,generation:s.generation,segment:s.segment,visible:s.visible,withheld:s.withheld,
      recoveries:s.recovered,longestGapMs:Math.round(Math.max(s.longestGap,open)),motion:motionSummary(s.motion)}
  }
  report(){
    const pending=this.rebase,ms=this.last??0
    return {...this.stats,generation:this.generation,mode:this.marked?"uia-records":this.auto?"appearance-auto":"appearance",confirmingFrames:this.probe?.frames??0,scaleFrames:this.zoom?.frames??0,relabelPending:!!pending,
      relations:this.relations.history(),pendingSlots:pending?pending.indices.map(i=>i+1):[],motion:motionSummary(this.motion),
      slots:this.slots.map((s,i)=>this.slotReport(s,i,ms)),priorSlots:this.history.map(r=>({...r,motion:{...r.motion}})),
      windows:this.windows.map(w=>({...w})),events:this.events.map(x=>({...x})),historical:true,identityVerified:false}
  }
  event(value){this.events.push(value);if(this.events.length>96)this.events.shift()}
  record(targets,ms,broken,regroup=0){
    const seen=targets.filter(x=>x.region).length,fromMs=Math.floor(ms/30000)*30000
    let w=this.windows.at(-1)
    if(!w||fromMs!==w.fromMs){
      w={fromMs,complete:0,mixed:0,withheld:0,breaks:0,renumbered:0,recoveries:0};this.windows.push(w)
      if(this.windows.length>60)this.windows.shift()
    }
    w.lastMs=Math.floor(ms);w[!seen?"withheld":seen===this.count?"complete":"mixed"]++
    this.stats[!seen?"unconfirmedFrames":seen===this.count?"completeFrames":"mixedFrames"]++
    if(broken)w.breaks++
    if(regroup)w.renumbered++
    for(const [i,row] of targets.entries()){
      const s=this.slots[i],old=this.previous[i]
      if(row.region){
        this.stats.resolved++;s.visible++
        if(s.loss!==null){
          s.longestGap=Math.max(s.longestGap,ms-s.loss);s.loss=null;s.recovered++;this.stats.recovered++;w.recoveries++
          if(row.evidence==="distinct-return")this.stats.longRecoveries++
          if(row.evidence==="record-return")this.stats.recordRecoveries++
        }
      }else{
        s.withheld++;this.stats.unknown++;if(s.loss===null)s.loss=s.seen
        if(row.state==="ambiguous")this.stats.ambiguous++
        if(row.state==="expired")this.stats.expired++
        if(this.marked&&row.evidence==="no-record")this.stats.recordMissing++
      }
      if(!old||old.state!==row.state||old.segment!==row.segment||old.generation!==row.generation||old.evidence!==row.evidence){
        this.event({ms:Math.floor(ms),slot:row.slot,state:row.state,segment:row.segment,generation:row.generation,evidence:row.evidence})
      }
    }
    this.previous=targets.map(({state,generation,segment,evidence})=>({state,generation,segment,evidence}))
    this.last=ms
    this.relative=this.relations.observe(targets,ms,broken||regroup>0)
    return {status:seen?"following":"searching",reason:seen?"match":"uncertain",targets}
  }
  resolveConflicts(points,predictions,costs,chosen,broken){
    const veto=new Set(),conflicts=new Set()
    for(let i=0;i<this.count;i++){
      const j=chosen[i],point=points[j]
      if(point&&points.some((o,k)=>k!==j&&!separated(o,point)))veto.add(i)
      if(!this.marked&&this.rebase&&!this.rebase.indices.includes(i)&&point){
        const rival=this.rebase.indices.some(k=>{
          const peer=this.slots[k],pred=predictions[k]
          return appearance(peer,point)<=1.3&&sizeOK(peer.box,point.box,.27)&&
            (norm(pred.last,point.xy)<Math.max(48,1.55*side(peer.box))||this.slots[i].uncertain||broken)
        })
        if(rival)veto.add(i)
      }
      if(this.marked||this.rebase?.indices.includes(i))continue
      const a=this.slots[i],p=predictions[i]
      for(let k=i+1;k<this.count;k++){
        if(this.rebase?.indices.includes(k))continue
        const b=this.slots[k],q=predictions[k]
        const same=appearance(a,b)<=1.3&&sizeOK(a.box,b.box,.27)
        const shared=costs[i].some((v,n)=>v<1.6&&costs[k][n]<1.6)
        const incomplete=j<0||chosen[k]<0
        const near=sweep(a,b,p,q)
        if(same&&(a.blocked||b.blocked||p.dt>460||q.dt>460)){
          // A surviving twin cannot be taken as the missing slot just because
          // it happens to be nearest after a blind interval.
          if(p.dt>460||a.blocked)conflicts.add(i)
          if(q.dt>460||b.blocked)conflicts.add(k)
          if(broken||incomplete&&(a.uncertain&&b.uncertain||shared)||near<1.55){conflicts.add(i);conflicts.add(k)}
          continue
        }
        if(incomplete&&near<1.45){veto.add(i);veto.add(k)}
        if(!same)continue
        const actual=!incomplete?sweep(a,b,{...p,xy:point.xy},{...q,xy:points[chosen[k]].xy}):Infinity
        if(shared&&incomplete||near<.8||actual<.8||near<1.95&&(incomplete||a.uncertain||b.uncertain||broken)){
          conflicts.add(i);conflicts.add(k)
        }
      }
    }
    for(const i of conflicts){this.slots[i].blocked=true;veto.add(i)}
    for(const i of veto)chosen[i]=-2
  }
  measured(s,i,point,p,ms,broken){
    const drift=!broken&&p.fitted&&grade(p,point).miss
    if(drift&&!s.uncertain){s.motion.changes++;this.motion.changes++}
    const interrupted=broken||s.uncertain||p.dt>120||drift||this.marked&&norm(p.last,point.xy)>35+1.25*p.dt
    let evidence=this.marked?"record-match":"observed"
    if(interrupted){
      const hits=!broken&&successor(s.pending,point,ms)?s.pending.hits+1:1
      s.pending={...point,hits,ms}
      if(hits<3)return hidden(s,i,"confirming",drift?"motion-change":"recheck")
      s.fit={n:0,loss:[0,0,0],mode:0};s.segment++;s.points=[];s.cool=0;s.pending=null;s.uncertain=false
      evidence=this.marked?"record-return":p.dt>460?"distinct-return":"reappeared"
    }else{
      if(this.auto)learnModel(s,p,point)
      const fit=observeMotion(s.motion,p,point);observeMotion(this.motion,p,point)
      if(fit&&fit.error>fit.stationary+3)s.cool=3;else s.cool=Math.max(0,s.cool-1)
    }
    s.seen=ms;s.points.push({ms,xy:point.xy});s.points=s.points.slice(-10)
    return displayed(s,i,point,evidence)
  }
  regroup(ms,points,rows,broken,overflow){
    const group=this.rebase,indices=group.indices
    const used=new Set()
    let safe=!broken&&!overflow&&points.length===this.count&&separatedAll(points)
    for(const [i,row] of rows.entries()){
      if(indices.includes(i))continue
      if(!row.region){safe=false;continue}
      const k=points.findIndex(p=>p.box.every((v,j)=>v===row.region[j]))
      if(k<0||used.has(k))safe=false;else used.add(k)
    }
    const available=points.filter((_,i)=>!used.has(i))
    safe=safe&&available.length===indices.length
    if(safe&&!group.full){
      // Surviving tracks must have their own disjoint observation throughout
      // the reseed. Never promote a leftover twin in a shared search area.
      for(const [i,s] of this.slots.entries())if(!indices.includes(i)){
        if(available.some(o=>appearance(s,o)<=1.3&&sizeOK(s.box,o.box,.27)&&
          norm(o.xy,s.points.at(-1).xy)<Math.max(48,side(s.box)*1.6)))safe=false
      }
    }
    if(ms-group.since>5000){
      this.stats.regroupTimeouts++;this.rebase=null
      for(const i of indices){this.slots[i].blocked=true;rows[i]=hidden(this.slots[i],i,"ambiguous","regroup-timeout")}
      return 0
    }
    group.frames=safe?(stableSet(available,group.points,ms,false)?group.frames+1:1):0
    group.points=safe?available.map(p=>({...p,ms})):null
    if(group.frames<3){
      for(const i of indices)rows[i]=hidden(this.slots[i],i,safe?"confirming":"ambiguous","regroup")
      return 0
    }
    this.generation++;this.stats.renumbered++;if(!group.full)this.stats.partialRegroups++
    for(const [j,i] of indices.entries()){
      this.history.push(this.slotReport(this.slots[i],i,ms));if(this.history.length>24)this.history.shift()
      const s=this.slots[i]=seeded(available[j],ms,this.generation)
      rows[i]=displayed(s,i,available[j],"renumbered")
    }
    this.rebase=null;return indices.length
  }
  // Opt-in visual recovery creates a NEW generation. Even a perfect-looking
  // return cannot restore the identity of a visually indistinguishable twin.
  // A coherent size change of the whole set can invalidate all individual
  // distance gates. Re-seed only a complete, separated set as NEW candidates.
  rescale(ms,points,rows,broken){
    const stop=()=>{this.zoom=null;return 0}
    if(!this.auto||this.rebase||this.marked||broken||points.length!==this.count||!separatedAll(points)||
       rows.some(r=>r.region)||this.slots.some(s=>ms-s.seen>30000))return stop()
    const ratio=(a,b,i)=>(b[i+2]-b[i])/(a[i+2]-a[i])
    const scales=this.slots.map(s=>points.map(p=>{
      if(appearance(s,p)>1)return null
      const w=ratio(s.box,p.box,0),h=ratio(s.box,p.box,1)
      return {lo:Math.min(w,h),hi:Math.max(w,h)}
    }))
    const lower=new Set(scales.flat().filter(x=>x&&x.lo>=.55&&x.hi<=1.8&&(x.lo<.77||x.lo>1.29)).map(x=>x.lo))
    if(![...lower].some(min=>completeMatch(scales.map(row=>row.flatMap((x,j)=>
      x&&x.lo>=min&&x.hi<=Math.min(1.8,min*1.08)&&(min>.77||x.lo<.77)?[j]:[])))))return stop()
    const prior=this.zoom,steady=prior&&stableSet(points,prior.points,ms,false)&&
      points.every((p,i)=>sizeOK(p.box,prior.base[i],.06))
    this.probe=null
    this.zoom={points:points.map(o=>({...o,ms})),base:steady?prior.base:points.map(p=>p.box.slice()),
      frames:steady?prior.frames+1:1,first:steady?prior.first:ms}
    if(this.zoom.frames<5||ms-this.zoom.first<100)return 0
    this.zoom=null;this.generation++;this.stats.automaticGroups++;this.stats.renumbered++;this.stats.rescaledGroups++
    for(const [i,point] of points.entries()){
      this.history.push(this.slotReport(this.slots[i],i,ms));if(this.history.length>24)this.history.shift()
      const slot=this.slots[i]=seeded(point,ms,this.generation)
      rows[i]=displayed(slot,i,point,"scale-renumbered")
    }
    return this.count
  }
  reconnect(ms,points,rows,broken){
    const pause=()=>{this.probe=null;return 0}
    if(!this.auto||this.marked||this.rebase||broken||points.length!==this.count||!separatedAll(points))return pause()
    const lost=[],used=new Set()
    for(const [i,r] of rows.entries()){
      if(!r.region){
        if(r.evidence!=="twin-conflict"&&r.evidence!=="expired")return pause()
        if(ms-this.slots[i].seen>30000)return pause()
        lost.push(i);continue
      }
      const idx=points.findIndex(o=>r.region.every((v,k)=>o.box[k]===v))
      if(idx<0||used.has(idx))return pause()
      used.add(idx)
    }
    if(!lost.length)return pause()
    const open=points.filter((_,i)=>!used.has(i))
    const resembles=(s,p)=>sizeOK(s.box,p.box)&&appearance(s,p)<=1.1
    // Require a complete matching, not just one compatible pair per row.
    if(!completeMatch(lost.map(i=>open.flatMap((p,j)=>resembles(this.slots[i],p)?[j]:[]))))return pause()
    for(const [i,s] of this.slots.entries())if(!lost.includes(i)){
      const close=open.some(p=>sizeOK(s.box,p.box,.27)&&appearance(s,p)<=1.3&&
        norm(p.xy,s.points.at(-1).xy)<Math.max(60,side(s.box)*2))
      if(close||s.uncertain||rows[i].evidence!=="observed")return pause()
    }
    const signature=lost.join(","),prior=this.probe
    const steady=prior?.signature===signature&&stableSet(points,prior.all,ms,false)
    const frames=steady?prior.frames+1:1,first=steady?prior.first:ms
    this.probe={signature,first,frames,all:points.map(p=>({...p,ms}))}
    if(frames<5||ms-first<100){
      for(const i of lost)rows[i]=hidden(this.slots[i],i,"confirming","auto-check")
      return 0
    }
    this.probe=null;this.generation++;this.stats.renumbered++;this.stats.automaticGroups++
    if(lost.length<this.count)this.stats.partialRegroups++
    for(const [i,slot] of lost.entries()){
      this.history.push(this.slotReport(this.slots[slot],slot,ms));if(this.history.length>24)this.history.shift()
      const state=this.slots[slot]=seeded(open[i],ms,this.generation)
      rows[slot]=displayed(state,slot,open[i],"auto-renumbered")
    }
    return lost.length
  }
  step(ms,blobs,overflow=false,broken=false,anchors,clipped=false){
    if(!Number.isFinite(ms)||ms<0||this.last!==null&&(ms<=this.last||ms-this.last>240))return stop("gap")
    if(this.marked){
      if(!Array.isArray(anchors)||anchors.length!==blobs.length||anchors.some(id=>!Number.isInteger(id)||id<0||id>48))return stop("protocol")
      const present=anchors.filter(Boolean);if(new Set(present).size!==present.length)return stop("binding")
    }else if(anchors!==undefined)return stop("protocol")
    const points=blobs.map((o,i)=>({...o,xy:center(o.box),anchor:anchors?.[i]})).sort((a,b)=>a.xy[0]-b.xy[0]||a.xy[1]-b.xy[1])
    if(!this.slots.length){
      if(clipped)return stop("trackEdge")
      if(overflow||points.length!==this.count||!separatedAll(points))return stop(!overflow&&points.length<this.count?"missing":"ambiguous")
      if(this.marked&&points.some(p=>!p.anchor))return stop("trackMarkers")
      this.slots=points.map(o=>seeded(o,ms,1))
      return this.record(this.slots.map((s,i)=>displayed(s,i,points[i],this.marked?"record-match":"observed")),ms,false)
    }
    broken=broken||ms-this.last>120
    if(broken)this.stats.skippedGaps++
    if(clipped)this.stats.edgeFrames++
    if(overflow)this.stats.overflows++
    if(broken||overflow||clipped)for(const s of this.slots){s.uncertain=true;s.pending=null}
    if(clipped||overflow){
      this.zoom=null;this.probe=null
      const rows=this.slots.map((s,i)=>hidden(s,i,"ambiguous",clipped?"edge":"overflow"))
      if(this.rebase){
        this.rebase.frames=0;this.rebase.points=null
        if(ms-this.rebase.since>5000){
          this.stats.regroupTimeouts++
          for(const i of this.rebase.indices)this.event({ms:Math.floor(ms),slot:i+1,state:"ambiguous",segment:this.slots[i].segment,generation:this.slots[i].generation,evidence:"regroup-timeout"})
          this.rebase=null
        }
      }
      return this.record(rows,ms,broken)
    }
    const predictions=this.slots.map(s=>project(s,ms,this.auto))
    const costs=this.slots.map((s,i)=>points.map(o=>this.rebase?.indices.includes(i)?Infinity:score(s,o,predictions[i],this.marked)))
    const chosen=assign(costs,.24)
    this.resolveConflicts(points,predictions,costs,chosen,broken)
    const taken=new Set(chosen.filter(i=>i>=0))
    const rows=this.slots.map((s,i)=>{
      const p=predictions[i],match=chosen[i]
      if(this.rebase?.indices.includes(i))return hidden(s,i,"ambiguous","regroup")
      if(s.blocked||match===-2)return hidden(s,i,"ambiguous",s.blocked?"twin-conflict":"contested")
      if(this.marked&&match<0){
        const has=points.some(o=>o.anchor===s.anchor)
        return hidden(s,i,has?"different":"missing",has?"appearance-change":"no-record")
      }
      let point=points[match]
      if(!this.marked&&p.dt>460){
        if(p.dt>4000)return hidden(s,i,"expired","expired")
        if(broken)return hidden(s,i,"missing","gap")
        const possible=points.filter(o=>sizeOK(s.box,o.box)&&appearance(s,o)<=1.2)
        if(!possible.length)return hidden(s,i,"missing","absent")
        point=possible[0];const k=points.indexOf(point)
        if(possible.length!==1||taken.has(k)||points.some(q=>q!==point&&!separated(q,point))||
          this.slots.some(other=>other!==s&&appearance(other,point)<appearance(s,point)+.75))return hidden(s,i,"ambiguous","contested")
        taken.add(k)
      }
      if(!point)return hidden(s,i,points.length>=this.count?"different":"missing",points.length>=this.count?"appearance-change":"absent")
      return this.measured(s,i,point,p,ms,broken)
    })
    const rebased=this.rebase?this.regroup(ms,points,rows,broken,overflow):this.rescale(ms,points,rows,broken)||this.reconnect(ms,points,rows,broken)
    return this.record(rows,ms,broken,rebased)
  }
}
