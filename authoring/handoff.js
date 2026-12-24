import {z} from "zod"

// Host data only. A discrepancy is a proposal for review, never proof or authority.
const tag=z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/)
const id=tag.refine(s=>!s.startsWith("local:"))
const binding=z.strictObject({instance:id,version:tag,context:tag})
const value=z.string().max(160).refine(s=>!/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(s))
const row=z.strictObject({key:id,instance:id,value})
const table=z.strictObject({binding,revision:z.number().int().nonnegative().safe(),rows:z.array(row).min(1).max(256)})
const input=z.strictObject({left:table,right:table,target:table})
const invalid=()=>Error("交接来源、版本、记录身份或内容不完整，请重新核对三张表。")

export function inspectHandoff(tables){
  try{
    const checked=input.parse(tables)
    const {left,right,target}=checked
    const seen=new Set()
    for(const view of [left,right,target]){
      const origin=JSON.stringify(view.binding)
      if(seen.has(origin)||view.rows.length!==left.rows.length)throw invalid()
      seen.add(origin)
      view.rows.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)
    }
    for(const [i,r] of left.rows.entries()){
      if(left.rows[i-1]?.key===r.key||[right,target].some(v=>v.rows[i].key!==r.key||v.rows[i].instance!==r.instance))
        throw invalid()
    }
    return checked
  }catch{throw invalid()}
}

export function planHandoff(tables){
  const {left,right,target}=inspectHandoff(tables)
  const changes=[]
  let matched=0,already=0
  for(const [index,{key,instance,value:wanted}] of right.rows.entries()){
    const before=target.rows[index].value
    if(left.rows[index].value===wanted)matched++
    else if(before===wanted)already++
    else changes.push({key,instance,before,wanted})
  }
  return {changes,matched,already}
}
