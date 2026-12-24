import {openService} from "./office-service.mjs"
import {fixture} from "../handoff/service.mjs"
import {SaveGuard} from "../../authoring/business.js"
import {join,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"

const [dir,action,operation,tick]=process.argv.slice(2)
assert.ok(dirname(dir)===tmpdir()&&/^pulse-transaction-[a-zA-Z0-9_-]+$/.test(basename(dir)))
const now=()=>Number(tick),job={...fixture(),operation}
const app=openService(join(dir,"business.db"),{now,fault:action}),guard=new SaveGuard(join(dir,"controller.db"),{now})
try{
  const adapter=app.business.adapter(job,{queueOnly:action==="queue"})
  const key={...job,step:1,attempt:1};let approvals=0
  const request={...job,adapter,approve:()=>{approvals++;return true}}
  let result
  if(action==="recover")result=await guard.recover(request)
  else if(action==="settle"||action==="exit"){
    result=app.business.settle(app.business.receipt(key).ticket)
  }else if(action==="stop"){guard.stop(job);result=app.business.cancel(job)}
  else if(action==="takeover")result=app.db.exec("UPDATE orders SET owner=owner+1")??null
  else result=await guard.run(request)
  const state=app.business.receipt(key)?.state??null
  console.log(JSON.stringify({result,state,approvals,writes:app.count()}))
}finally{guard.close();app.db.close()}
