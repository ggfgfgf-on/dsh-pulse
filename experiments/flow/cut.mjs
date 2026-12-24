import {once} from "node:events"
import {basename,dirname,resolve} from "node:path"
import {tmpdir} from "node:os"
import assert from "node:assert/strict"
import {HandoffLedger} from "../../authoring/handoff-ledger.js"

const root=process.cwd()
assert.ok(process.send&&dirname(root)===resolve(tmpdir())&&/^pulse-chain-[a-zA-Z0-9_-]+$/.test(basename(root)))
const stop=AbortSignal.timeout(34000)
const {job}=(await once(process,"message",{signal:stop}))[0]
const ledger=new HandoffLedger("handoff.sqlite")
async function request(kind,value){
  const next=once(process,"message",{signal:stop});process.send({kind,value});return (await next)[0].value
}
const adapter={read:()=>request("read"),dispatch:intent=>request("dispatch",intent),resolve:()=>request("unexpected")}
const result=await ledger.run({...job,adapter,approve:intent=>request("approve",intent),signal:stop})
ledger.close();process.send({kind:"unexpected",value:result.status});process.disconnect()
