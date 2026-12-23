import {readFileSync} from "node:fs"
import {z} from "zod"
import {preference} from "./policy-choice.js"

const allowed=z.union([12,14,16,18,20,22,24].map(n=>z.literal(n)))
const row=z.strictObject({budgetMs:allowed,best:allowed,seeds:z.number().int().min(0).max(18),windows:z.number().int().min(0).max(42),
  wins:z.number().int().nonnegative(),gain:z.number().finite(),held:z.number().finite(),
  reason:z.enum(["selected","same","sparse","margin","split","holdout"])})
const table=z.strictObject({light:row,medium:row,heavy:row,slow:row})
const schema=z.strictObject({version:z.literal(36),profiles:z.strictObject({speed:table,balanced:table,quiet:table})})
export const baseline=profile=>profile==="speed"?16:22
let cached
function model(){
  if(cached)return cached
  try{
    const v=schema.parse(JSON.parse(readFileSync(new URL("./context-policy.json",import.meta.url),"utf8")))
    for(const [profile,cells]of Object.entries(v.profiles))for(const cell of Object.values(cells)){
      if(cell.windows<cell.seeds||cell.wins>cell.seeds)return null
      if(cell.reason==="selected"){
        if(cell.seeds<3||cell.gain<1||cell.held<=0||cell.wins*2<=cell.seeds||cell.best!==cell.budgetMs||cell.budgetMs===baseline(profile))return null
      }else if(cell.budgetMs!==baseline(profile))return null
    }
    return cached=v.profiles
  }catch{return null}
}
export function contextAdvice(profile){
  const key=preference.parse(profile),rows=model()?.[key]
  return {version:36,contextProfile:key,source:"rapid",adaptive:{budgetMs:baseline(key),withinMs:72,maxUncertain:4},
    cells:rows?structuredClone(rows):null,
    history:{versions:[34,35],windows:42,seeds:18,passed:rows?Object.values(rows).filter(c=>c.reason==="selected").length:null},
    note:rows?"情境规则须另取新名称并用 rapid。当前 12 项均未过换档门槛。先检查开头 13 帧；已知跳帧或持续漂移可撤回已采用的预算。实窗帧过期会停止观察。":"情境资料不可用，保留原预算。"}
}
const rounded=x=>Math.round(x*1000)/1000
function median(values){
  const sorted=values.slice().sort((a,b)=>a-b),i=sorted.length>>1
  return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2
}
function summary(block,opening){
  // Preview startup can pause before either of the first two intervals. Check all 13 states, but measure the last 10 intervals.
  const gaps=block.slice(1).map((v,i)=>v.stamp-block[i].stamp).slice(opening?2:0),spacing=median(gaps)
  return {spacingMs:rounded(spacing),madMs:rounded(median(gaps.map(x=>Math.abs(x-spacing)))),
    nativeMs:rounded(median(block.map(t=>t.cost))),regular:gaps.every(x=>x>=4&&x<=30)}
}
function environment(q){
  if(!q.regular||q.madMs>4.5||q.spacingMs<10||q.spacingMs>18.75||q.nativeMs<.45||q.nativeMs>6)return null
  return q.spacingMs>=14.5?"slow":q.nativeMs<1.6?"light":q.nativeMs<3.15?"medium":"heavy"
}
export const reasonText={warming:"开头证据不足",interference:"开头并非连续明确缺席",range:"时钟超出经验范围",
  clock:"缺少有效时间",gap:"发生跳帧",stale:"帧已过期",drift:"检测到时钟漂移",unavailable:"情境资料不可用",
  same:"原预算已合适",sparse:"独立样本不足",margin:"历史收益不足",split:"多数种子未改善",holdout:"留出验证未改善",selected:"历史支持换档"}

// Sample only the opening block. Later timing can invalidate a change, never promote a new one.
export class ContextPolicy {
  constructor(profile,initial,rows=model()?.[profile]){
    this.profile=profile;this.initial=this.budgetMs=initial;this.rows=rows
    this.block=[];this.n=0;this.bad=0;this.previous=null;this.start=null;this.cell=null
    this.reason="warming";this.selected=null;this.revertedAt=null
  }
  revert(reason){
    this.block.length=0;this.ended=true
    if(this.cell&&this.reason!=="warming"&&this.selected===null){this.observedStop={reason,frame:this.n};return}
    this.reason=reason
    if(this.selected!==null)this.revertedAt=this.n
    this.budgetMs=this.initial
  }
  observe(state,stamp,cost,blocked,gap,age){
    if(this.reason!=="warming"&&(!this.cell||this.ended))return
    this.n++
    if(gap)return this.revert("gap")
    if(age>=120)return this.revert("stale")
    if(!Number.isFinite(stamp)||this.previous!==null&&stamp<=this.previous||!Number.isFinite(cost)||cost<0)return this.revert("clock")
    this.previous=stamp
    if(!this.start&&(blocked||state!=="absent"))return this.revert("interference")
    this.block.push({stamp,cost});if(this.block.length<13)return
    const q=summary(this.block,!this.start);this.block.length=0
    if(!this.start){
      this.start=q;this.cell=environment(q)
      if(!this.cell)return this.revert("range")
      const item=this.rows?.[this.cell]
      if(!item)return this.revert("unavailable")
      this.reason=item.reason
      if(this.reason==="selected")this.selected=this.budgetMs=item.budgetMs
      return
    }
    const drift=Math.abs(q.spacingMs-this.start.spacingMs)>3||Math.abs(q.nativeMs-this.start.nativeMs)>2.5||q.madMs>4.5
    this.bad=drift?this.bad+1:0
    if(this.bad>=2)this.revert("drift")
  }
  report(){
    return {profile:this.profile,initial:this.initial,opening:this.start&&{...this.start},cell:this.cell,
      selected:this.selected,budgetMs:this.budgetMs,reason:this.reason,revertedAt:this.revertedAt}
  }
}
