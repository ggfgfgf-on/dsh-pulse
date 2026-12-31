import test from "node:test"
import assert from "node:assert/strict"
import {spawnSync} from "node:child_process"
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"

const cli=fileURLToPath(new URL("../experiments/field/release-evidence.mjs",import.meta.url))
const {version}=JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8"))
function check(exit,...args){
  const r=spawnSync(process.execPath,[cli,...args],{encoding:"utf8",timeout:10000})
  assert.equal(r.status,exit,r.stderr||r.stdout)
  return JSON.parse(r.stdout)
}

test("no evidence: field and deployment are required, omitted soak reports never count as passes",()=>{
  const r=check(2)
  assert.deepEqual(r.missing,["field","deployment"])
  assert.deepEqual(r.notAssessed,["worker","host"])
  assert.deepEqual(r.runs,{})
  assert.equal(r.releaseApproved,false)
})

test("the release checker accepts field and deployment alone but still rejects unsafe or incomplete records",t=>{
  // Temporary schema fixtures only, never release evidence.
  const dir=mkdtempSync(join(tmpdir(),"pulse-evidence-fixture-"))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const field=join(dir,"field.json"),deployment=join(dir,"deployment.json")
  const deployed={version,cleanMachine:true,upgrade:true,migration:true,rollback:true,restoreAfterRestart:true,parallelOwnership:true}
  const runs=Array.from({length:30},(_,i)=>["pulse","fixture"].map(system=>({
    system,caseId:"case-"+i,run:"one",real:true,elapsedMs:500,result:"unknown",correction:"none",
    firstFeedbackMs:100,reactionMs:50,stopMs:50,reactionTrials:1,within50:1,
    wrongTarget:0,wrongWindow:0,duplicateWrite:0,falseCompletion:0,dispatchAfterStop:0
  }))).flat()
  function verify(exit){
    writeFileSync(field,JSON.stringify({version,protocol:"unit-test-only",currency:"CNY",runs}))
    writeFileSync(deployment,JSON.stringify(deployed))
    return check(exit,"--field",field,"--deployment",deployment)
  }
  const ok=verify(0)
  assert.deepEqual(ok.missing,[]);assert.deepEqual(ok.notAssessed,["worker","host"])
  assert.equal(ok.releaseApproved,false);assert.equal(ok.runs.field.pulse.confirmedRate,0)
  deployed.rollback=false
  assert.deepEqual(verify(2).runs.deployment.failed,["rollback"])
  deployed.rollback=true;runs[0].dispatchAfterStop=1
  assert.deepEqual(verify(2).runs.field.pulse.blocking,["dispatchAfterStop"])
  runs[0].dispatchAfterStop=0;runs.pop()
  assert.ok(verify(2).missing.includes("paired-case-coverage"))
})
