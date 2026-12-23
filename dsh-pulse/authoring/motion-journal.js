import {z} from "zod"

const token=z.string().regex(/^[a-zA-Z0-9_.:-]{1,80}$/)
const owner=z.strictObject({pid:z.number().int().positive(),birth:token,window:z.string().regex(/^[1-9][0-9]{0,19}$/)})
const bounds=z.number().int().min(0).max(1000)
const region=z.tuple([bounds,bounds,bounds,bounds]).refine(([l,t,r,b])=>l<r&&t<b)
const sample=z.strictObject({atMs:z.number().finite().min(0).max(2000),revision:z.number().int().nonnegative().safe(),
  complete:z.literal(true),items:z.array(z.strictObject({key:token,instance:token,box:region})).max(32)})
const receipt=z.strictObject({owner,source:z.string().uuid(),origin:z.number().finite(),
  binding:z.strictObject({instance:token,version:token,context:token}),rows:z.array(sample).min(1).max(500)})
const belongs=(a,b)=>a.pid===b.pid&&a.birth===b.birth&&a.window===b.window
const invalid="应用日志不完整、窗口已变或分镜时间不符，无法联合核对。"

export function checkOwner(reader,identity,session){
  const a=owner.safeParse(reader?.motionOwner),b=owner.safeParse(identity)
  if(!a.success||!b.success||!belongs(a.data,b.data)||b.data.pid!==session.pid||b.data.birth!==session.birth)throw Error(invalid)
  return b.data
}

export function checkedJournal(raw,ticket){
  const result=receipt.safeParse(raw)
  if(!result.success)throw Error(invalid)
  const {rows,binding,origin,source,owner:actual}=result.data
  if(origin!==ticket.origin||source!==ticket.id||!belongs(ticket.owner,actual)||
     ["instance","version","context"].some(k=>ticket.reader.binding[k]!==binding[k]))throw Error(invalid)
  for(const [i,row] of rows.entries()){
    if(i&&(row.atMs<=rows[i-1].atMs||row.revision<=rows[i-1].revision))throw Error(invalid)
    if(row.items.some(v=>v.key.startsWith("local:")||v.instance.startsWith("local:"))||
       new Set(row.items.map(v=>v.key)).size!==row.items.length)throw Error(invalid)
  }
  return rows
}

function overlap([x,y,x1,y1],[u,v,u1,v1]){
  const area=Math.max(0,Math.min(x1,u1)-Math.max(x,u))*Math.max(0,Math.min(y1,v1)-Math.max(y,v))
  return area/((x1-x)*(y1-y)+(u1-u)*(v1-v)-area)
}

// The journal may shorten a readout. It can never add a coordinate or bridge a loss.
export function constrainVisual(record,times,ready,rows){
  let cursor=-1,identity=null
  const stop=(k,reason)=>({boxes:record.boxes.slice(0,k),reason})
  for(const [i,box] of record.boxes.entries()){
    const end=ready[i]
    if(!Number.isFinite(end)||end<times[i]||end-times[i]>90)return stop(i,"gap")
    while(cursor+1<rows.length&&rows[cursor+1].atMs<=end){
      const r=rows[++cursor]
      if(identity){
        if(cursor>0&&r.atMs-rows[cursor-1].atMs>90)return stop(i,"evidence")
        if(!r.items.some(v=>v.key===identity.key&&v.instance===identity.instance))return stop(i,"binding")
      }
    }
    const row=rows[cursor]
    if(!row||end-row.atMs>90)return stop(i,"evidence")
    const matches=row.items.filter(v=>overlap(box,v.box)>=.45)
    if(matches.length!==1)return stop(i,matches.length?"ambiguous":"alignment")
    const item=matches[0]
    if(identity&&(item.key!==identity.key||item.instance!==identity.instance))return stop(i,"binding")
    identity=item
  }
  return record
}
