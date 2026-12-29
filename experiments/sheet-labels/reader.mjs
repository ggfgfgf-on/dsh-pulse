// One worksheet, in document points. This is not a screen or pointer hit test.
const token=/^[A-Za-z0-9_.:-]{1,64}$/
const validId=n=>Number.isSafeInteger(n)&&n>0
const requireData=ok=>{if(!ok)throw Error("Worksheet observation is not usable")}

export function sheetGeometry(shapes,area){
  requireData(Array.isArray(shapes)&&shapes.length<=64&&Array.isArray(area)&&area.length===4&&area.every(Number.isFinite))
  const [x0,y0,w,h]=area
  requireData(w>0&&h>0&&Number.isFinite(x0+w)&&Number.isFinite(y0+h))
  const ids=new Set(),layers=new Set(),keys=new Set()
  for(const s of shapes){
    requireData(validId(s.id)&&!ids.has(s.id)&&validId(s.layer)&&!layers.has(s.layer)&&s.rotation===0)
    ids.add(s.id);layers.add(s.layer)
    requireData([s.visible,s.active,s.button].every(v=>typeof v==="boolean"))
    requireData(Array.isArray(s.rect)&&s.rect.length===4&&s.rect.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e7))
    requireData(s.rect[2]>0&&s.rect[3]>0)
    if(s.button){
      requireData(typeof s.key==="string"&&token.test(s.key)&&!s.key.startsWith("local:")&&!keys.has(s.key))
      keys.add(s.key)
    }
  }
  // Never infer a unique match from only the first part of a crowded page.
  if(shapes.filter(s=>s.button&&s.visible).length>32)return {items:[],truncated:true}
  const items=[]
  for(const s of shapes){
    if(!s.visible||!s.button)continue
    const [x,y,width,height]=s.rect
    if(x<x0||y<y0||x+width>x0+w||y+height>y0+h)continue
    const covered=shapes.some(front=>{
      if(!front.visible||front.layer<=s.layer)return false
      const [u,v,fw,fh]=front.rect
      return u<x+width&&x<u+fw&&v<y+height&&y<v+fh
    })
    if(covered)continue
    const box=[(x-x0)/w,(y-y0)/h,(x+width-x0)/w,(y+height-y0)/h].map(n=>Math.round(n*1000))
    requireData(box[0]<box[2]&&box[1]<box[3])
    items.push({id:s.id,key:s.key,role:"button",state:s.active?"visible":"disabled",box})
  }
  return {items,truncated:false}
}

// The producer must bind one document and change epoch on reopen, including identical copies.
// Only the trusted producer has access to the Excel document; no edit channel is accepted.
export function sheetReader({name,document,area,open}){
  requireData(typeof document==="string"&&token.test(document)&&document.length<=58&&typeof open==="function")
  const bounds=Object.freeze([...area])
  return {name,async open({signal}){
    const source=await open(signal)
    const {epoch,revision}=await source.binding(signal),bound={epoch,revision}
    requireData(validId(bound.epoch)&&validId(bound.revision));signal.throwIfAborted()
    const binding=Object.freeze({instance:document+":"+bound.epoch,version:"sheet-1",context:name})
    return {binding,async read({signal,text}){
      signal.throwIfAborted()
      const snap=await source.inspect(signal)
      const geometry=JSON.stringify(snap.shapes)
      requireData(snap.epoch===bound.epoch&&validId(snap.revision)&&snap.revision>=bound.revision)
      const {items,truncated}=sheetGeometry(snap.shapes,bounds)
      const captions=new Map()
      if(text&&items.length){
        signal.throwIfAborted()
        const data=await source.captions(items.map(x=>x.id),signal)
        requireData(data.epoch===snap.epoch&&data.revision===snap.revision&&data.rows.length===items.length)
        for(const row of data.rows){
          requireData(!captions.has(row.id)&&typeof row.label==="string"&&row.label.length<=80)
          captions.set(row.id,row.label)
        }
        // Captions must belong to the same objects and layers as the initial observation.
        signal.throwIfAborted()
        const after=await source.inspect(signal)
        requireData(after.epoch===snap.epoch&&after.revision===snap.revision&&JSON.stringify(after.shapes)===geometry)
      }
      signal.throwIfAborted()
      return {binding,revision:snap.revision,truncated,items:items.map(({id,...item})=>{
        requireData(!text||captions.has(id))
        return {...item,instance:`sheet:${snap.epoch}:${id}`,...(text?{label:captions.get(id)}:{})}
      })}
    }}
  }}
}
