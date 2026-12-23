// A local graph of goals, never an application command receipt.
import assert from "node:assert/strict"
const alias=["Code","Revision","Category","Comment","Tag","Total"],fields=["Record","Item","Group","Note","Label","Count"]
export function locate(rows,record,instance,field){
  if(!Array.isArray(rows)||rows.length!==6||rows.some(row=>!Array.isArray(row)||row.length!==6))return {binding:"unknown"}
  const ids=rows[0].map(x=>fields.includes(x)?x:fields[alias.indexOf(x)])
  if(ids.some(x=>!x)||new Set(ids).size!==6)return {binding:"unknown"}
  const named=k=>ids.indexOf(k),keys=rows.slice(1).map(t=>t[named("Record")]);if(new Set(keys).size!==5)return {binding:"duplicate"}
  const row=keys.indexOf(record)+1,col=named(field)
  if(!row||rows[row][named("Item")]!==instance)return {binding:"changed"}
  return {binding:"same",row,col,value:rows[row][col],group:rows[row][named("Group")]}
}
export function compile(goals,start){
  assert.ok(Array.isArray(goals)&&goals.length>0&&goals.length<=12,"goal count")
  const nodes=[],ids=new Set(),sinks=new Set()
  for(const g of goals){
    assert.ok(/^[a-z][a-z0-9]{0,20}$/.test(g.id)&&!ids.has(g.id),"duplicate node");ids.add(g.id)
    assert.ok(["excel","word"].includes(g.app)&&["Note","Label","Count"].includes(g.field),"unsupported field")
    assert.ok(["read","set","increment"].includes(g.mode)&&Array.isArray(g.needs)&&g.needs.length===new Set(g.needs).size,"unsupported action")
    const key=[g.app,g.record,g.field].join(":");if(g.mode!=="read"){assert.ok(!sinks.has(key),"overlap");sinks.add(key)}
    const found=locate(start[g.app],g.record,g.instance,g.field);assert.equal(found.binding,"same")
    if(g.mode==="increment")assert.ok(g.field==="Count"&&/^Q[0-9]+$/.test(found.value))
    const target=g.mode==="increment"?"Q"+(Number(found.value.slice(1))+1):g.mode==="read"?found.value:g.target
    assert.ok(typeof target==="string"&&/^[A-Za-z0-9_-]{1,40}$/.test(target),"target")
    assert.ok(!g.when||["Review","Normal"].includes(g.when),"invalid condition")
    nodes.push({...g,before:found.value,target,enabled:!g.when||g.when===found.group})
  }
  assert.ok(nodes.every(t=>t.needs.every(key=>ids.has(key))),"missing dependency")
  const ordered=[],resolved=new Set();while(ordered.length<nodes.length){
    const wave=nodes.filter(t=>!resolved.has(t.id)&&t.needs.every(k=>resolved.has(k))).sort((a,b)=>a.id.localeCompare(b.id))
    assert.ok(wave.length,"cycle");ordered.push(...wave);for(const node of wave)resolved.add(node.id)
  }
  return ordered
}
export function next(nodes,done){
  const all=new Set(done);return nodes.filter(n=>!all.has(n.id)&&n.needs.every(k=>all.has(k)))
}
export const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y)
export function observe(task,n,application,files){
  const f=locate(files?.[n.app],n.record,n.instance,n.field),a=locate(application,n.record,n.instance,n.field)
  const binding=[a,f].find(t=>t.binding!=="same")?.binding??"same"
  const expected=structuredClone(task.base),before=locate(expected[n.app],n.record,n.instance,n.field)
  let others="unknown"
  if(binding==="same"){
    const appCopy=structuredClone(application),disk=structuredClone(files)
    appCopy[a.row][a.col]=before.value;disk[n.app][f.row][f.col]=before.value
    others=same(expected,disk)&&same(expected[n.app],appCopy)?"same":"changed"
  }
  return {context:{workspace:"local",session:task.session,subject:n.id,frame:"read"+task.view,revision:1},
    kind:n.mode==="increment"?"increment":"set",before:before.value,wanted:n.target,application:a.value??null,file:f.value??null,
    binding,others,dispatch:task.dispatch,signal:task.signal}
}
