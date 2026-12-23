import {randomUUID} from "node:crypto"
import {z} from "zod"

const coord=z.number().int().min(0).max(1000)
const name=z.string().regex(/^[a-z][a-z0-9_-]{0,23}$/)
const token=z.string().regex(/^[a-z][a-z0-9_-]{0,23}@[a-f0-9]{16}$/)
export function patternKeys(p){return [p.sample,...p.refs,...(p.stages?.samples??[]),...(p.stages?.alternatives??[])]}
export const patternSpec=z.strictObject({sample:token,radius:z.number().int().min(0).max(8).default(4),
  stages:z.strictObject({samples:z.array(token).min(1).max(3),alternatives:z.array(token).max(2).default([]),
    firstFrames:z.union([z.literal(1),z.literal(2)]).default(1),withinMs:z.number().int().min(40).max(240),hideMs:z.number().int().min(0).max(48).default(0)}).refine(q=>q.hideMs<q.withinMs).optional(),
  evidence:z.enum(["color","edge","both"]).optional(),
  review:z.strictObject({withinMs:z.number().int().min(8).max(120),recover:z.boolean().default(false)}).optional(),
  adaptive:z.strictObject({budgetMs:z.number().int().min(8).max(40),withinMs:z.number().int().min(16).max(120),
    maxUncertain:z.number().int().min(0).max(4).default(0)}).optional(),
  refs:z.array(token).max(2).default([])}).refine(p=>new Set(patternKeys(p)).size===patternKeys(p).length)
export const patchSpec=z.strictObject({
  box:z.tuple([coord,coord,coord,coord]).refine(([a,b,c,d])=>a<c&&b<d),
  detail:z.strictObject({chroma:z.tuple([z.number().int().min(-255).max(255),z.number().int().min(-255).max(255)]),
    transitions:z.array(z.number().int().min(0).max(31)).length(64)}).optional(),
  aspect:z.number().int().min(1).max(1000000),bits:z.string().regex(/^[a-f0-9]{64}$/)
})
export const savedPattern=z.strictObject({key:token,patch:patchSpec})
export const viewSpec=z.strictObject({box:patchSpec.shape.box,aspect:patchSpec.shape.aspect,
  shade:z.string().regex(/^[a-f0-9]{1024}$/),chroma:z.array(z.number().int().min(-32).max(32)).length(32)})
export const savedView=z.strictObject({key:token,patch:viewSpec})
export function sampleTables(base,detail,views){
  function pick(k,key){
    if(key!==undefined){
      const exact=[base,detail,views].filter(t=>t?.get(k)?.key===key)
      if(exact.length>1)throw Error("样本版本重复，无法确定记录。")
      return exact[0]
    }
    if([base,detail,views].filter(t=>t?.get(k)).length>1)throw Error("样本名称在不同版本重复，请先核对。")
    if(views?.get(k))return views
    return detail.get(k)?detail:base
  }
  return {get:(k,key)=>pick(k,key)?.get(k),delete:(k,key)=>pick(k,key)?.delete(k),
    *entries(){yield* base.entries();yield* detail.entries();if(views)yield* views.entries()},
    put(k,v){return (v.patch.shade?views:v.patch.detail?detail:base).put(k,v)}
  }
}
export function usesRefs(rule){return !!(rule.anchor||rule.pattern?.refs.length)}

// Only the explicit user command can materialize a selection. Model-facing records contain opaque references.
export class Patterns {
  constructor(table){this.table=table}
  list(pre){return [...this.table.entries()].filter(([k,s])=>k.startsWith(pre)&&!s.patch.shade).map(([,v])=>v.key).sort()}
  views(pre){return [...this.table.entries()].filter(([k,s])=>k.startsWith(pre)&&!!s.patch.shade).map(([,v])=>v.key).sort()}
  detailed(pre){return [...this.table.entries()].filter(([k,s])=>k.startsWith(pre)&&s.patch.detail).map(([,s])=>s.key).sort()}
  async learn(pre,id,read,check){
    if(!name.safeParse(id).success)throw Error("用法：/pulse learn badge。名称用小写字母开头，最多 24 位，可加数字、下划线或短横线。")
    if(this.table.get(pre+id))throw Error("此名称已使用。请换名，或用 /pulse patterns 查看原样本。")
    if(this.list(pre).length+this.views(pre).length>=32)throw Error("本工作区已保存 32 个示范，请先用 /pulse patterns 查看。")
    const {patch,current}=await read()
    const key=id+"@"+randomUUID().replaceAll("-","").slice(0,16)
    const record=(patch.shade?savedView:savedPattern).parse({key,patch});await check();current()
    await this.table.put(pre+id,record)
    try{await check();current()}catch(err){await this.table.delete(pre+id,key);throw err}
    return key
  }
  resolve(pre,key){
    const value=this.table.get(pre+key.split("@")[0],key)
    if(!value||value.key!==key)throw Error("示范已删除或已更换。请用 /pulse patterns 核对，再修订规则。")
    return value.patch
  }
  async forget(pre,key){
    if(!token.safeParse(key).success)throw Error("请用 /pulse patterns 查看样本编号，并复制完整删除命令。")
    this.resolve(pre,key);await this.table.delete(pre+key.split("@")[0],key)
  }
  bind(pre,rule){
    const spec=rule?.pattern;if(!spec)return
    const patches=[spec.sample,...spec.refs].map(k=>this.resolve(pre,k))
    if(patches.some(p=>p.shade))throw Error("外观视图用于 follow views，不能作为同位提醒示范。")
    for(const [i,p] of patches.entries())for(const q of patches.slice(0,i)){
      const [a,b,c,d]=p.box,[l,t,r,h]=q.box
      if(Math.max(a,l)<Math.min(c,r)&&Math.max(b,t)<Math.min(d,h))throw Error("示范与参照区域不能重叠，请重新选框。")
      if(Math.abs(p.aspect-q.aspect)>.03*q.aspect)throw Error("各示范的窗口比例不同，请使用同一布局重新框选。")
    }
    if(spec.evidence&&!patches[0].detail)throw Error("该目标只有明暗轮廓。请重新拖框并用 /pulse learn 新名称 detail 保存颜色和边缘，再更新规则。")
    const selected=patches.map(({detail,...patch},i)=>spec.evidence&&i===0?{...patch,detail}:patch)
    if(spec.stages){
      const samples=spec.stages.samples.map(k=>this.resolve(pre,k)),alternatives=spec.stages.alternatives.map(k=>this.resolve(pre,k))
      const all=[...samples,patches[0],...alternatives],base=patches[0]
      for(const [i,p] of all.entries()){
        if(p.shade)throw Error("外观视图不能作为阶段示范。")
        if(!p.detail)throw Error("每个前奏和终态都须用 /pulse learn 名称 detail 单独保存。")
        if(Math.abs(p.aspect-base.aspect)>.03*base.aspect||p.box.some((v,j)=>Math.abs(v-base.box[j])>3))
          throw Error("请在同一位置、相同大小和比例下框选所有阶段。")
        if(all.slice(0,i).some(q=>p.bits===q.bits&&p.detail.chroma.every((v,j)=>Math.abs(v-q.detail.chroma[j])<=40)&&p.detail.transitions.reduce((s,v,j)=>s+Math.abs(v-q.detail.transitions[j]),0)<=14))
          throw Error("前奏或终态外观无法区分，请换用差异明确的示范。")
      }
      // Match every sample against the main box. Never enlarge the capture area for a variant.
      const align=p=>({...p,box:base.box,aspect:base.aspect})
      return {patches:selected,radius:spec.radius,evidence:"both",...(rule.association?{motion:true,record:rule.association==="record"}:{}),stages:{samples:samples.map(align),alternatives:alternatives.map(align),hideMs:spec.stages.hideMs}}
    }
    return {patches:selected,radius:spec.radius,...(spec.adaptive?{grade:true}:{}),...(spec.evidence?{evidence:spec.evidence}:{})}
  }
}
