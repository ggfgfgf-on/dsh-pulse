// Disposable application process. Two independent read-only connections share one database.
import {DatabaseSync} from "node:sqlite"
import {resolve,basename} from "node:path"
import assert from "node:assert/strict"
assert.ok(process.send && /^pulse55-[a-zA-Z0-9_-]+$/.test(basename(resolve(".."))))
const record=new DatabaseSync("../fixture.sqlite",{readOnly:true}),ledger=new DatabaseSync("../fixture.sqlite",{readOnly:true})
const screen=record.prepare("SELECT * FROM current"),receipt=ledger.prepare("SELECT * FROM journal WHERE operation=?")
let sequence=0
const clock=()=>Number(process.hrtime.bigint())/1e6
process.on("message",q=>{
  if(q===null){record.close();ledger.close();process.disconnect();return}
  const sampleMs=clock()+q.offset
  const row=q.type==="receipt"?receipt.get(q.operation):screen.get()
  sequence+=q.stride
  process.send({row,streamId:process.argv[2],challenge:q.challenge,sequence,sampleMs,remoteMs:clock()+q.offset})
})
process.send("ready")
