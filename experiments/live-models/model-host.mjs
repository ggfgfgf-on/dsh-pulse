// Check the unmodified Cordis apply() path; the optional panel probe lives in host.mjs.
import assert from "node:assert/strict"
import {mkdtemp,rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {open} from "./dsh-host.mjs"
import {inspectPack} from "../../authoring/runtime/pack.mjs"

const directory=await mkdtemp(join(tmpdir(),"pulse-apply-"))
try{
  const host=await open(directory)
  try{
    const def=host.ctx.commands.find(host.agent,"pulse")
    const cmd=rawInput=>def.handler({agent:host.agent,rawInput,signal:AbortSignal.timeout(12000)})
    const version=await cmd("version");assert.match(version.text,/0[.]3[.]0-preview[.]28/)
    assert.equal((await cmd("handoff injected")).kind,"error")
    const result=await def.handler({agent:host.agent,rawInput:"models",signal:AbortSignal.timeout(5000)})
    const installed=await inspectPack()==="ready"
    assert.equal(result.kind,"success");assert.equal(result.text.includes("模型包校验通过"),installed)
    assert.match(result.text,/model gru/);assert.match(result.text,/hybrid/);assert.match(result.text,/model auto-rgb/)
    const names=["pulse_skill","pulse_chain","pulse_sense","pulse_rule","pulse_control","pulse_flow"]
    assert.ok(names.every(n=>host.ctx.tools.get(n,host.agent)))
    const current={key:"row2",instance:"a",role:"order",state:"ready",revision:7}
    const edge=run=>({run,layout:run,action:"finish",prior:current,after:{...current,state:"stored",revision:8},outcome:"applied",ticket:"receipt-"+run,observer:"ledger"})
    const resultPlan=await host.sense({action:"plan",input:{training:[edge("a"),edge("b")],holdout:[edge("c")],current,goal:"stored"}})
    assert.equal(resultPlan.status,"candidate");assert.equal(resultPlan.authorized,false);assert.equal(resultPlan.steps[0].predicted,"stored")
    let handoff=false
    if(installed&&process.argv.includes("--handoff")){
      assert.equal((await cmd("handoff")).kind,"success")
      assert.match((await cmd("status")).text,/交接窗口已打开/)
      assert.match((await cmd("close")).text,/退出交接/);handoff=true
    }
    console.log(JSON.stringify({defaultApply:true,plan:resultPlan.mode+"-only",tools:names.length,installed,version:"0.3.0-preview.52",openedPanel:handoff}))
  }finally{await host.close()}
}finally{await rm(directory,{recursive:true,force:true,maxRetries:5})}
