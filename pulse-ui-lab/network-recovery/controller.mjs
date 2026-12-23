import {owned,listen,uid} from "./db.mjs"
import assert from "node:assert/strict"
owned();const permits=new Map()
listen(q=>{
  if(q.action==="grant"){
    const k=uid();permits.set(k,JSON.stringify(q.address));return k
  }
  assert.equal(q.action,"consume");const binding=permits.get(q.code);permits.delete(q.code)
  return binding!==undefined&&binding===JSON.stringify(q.address)
},()=>permits.clear())
