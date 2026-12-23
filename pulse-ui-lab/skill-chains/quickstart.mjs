import assert from "node:assert/strict"
import {hostAt,withTemp,twoSkills,adopt,action,steps,sample} from "./support.mjs"
await withTemp(async dir=>{
  const host=await hostAt(dir)
  try{
    assert.equal((await host.chain({action:"list"})).total,0);await twoSkills(host)
    const live=await adopt(host.chain,{action:"draft",base:"new",id:"find-ready",scene:"a".repeat(64),description:"Read two states",steps})
    const r=await host.chain(action(live,"review",{stream:sample()}));assert.equal(r.value.state,"ready")
    assert.equal(r.verified,false);assert.equal(r.completed,2);console.log(r.status,r.mode,r.checks,r.completed)
  }finally{await host.close()}
})
