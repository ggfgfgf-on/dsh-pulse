import {test} from "node:test"
import assert from "node:assert/strict"
import * as diagnostics from "../index.js"

test("the public surface cannot accept a device or execution request",()=>{
  for(const name of ["Outcome","Receipt","Takeover","Network"]){
    const fn=diagnostics["inspect"+name]
    assert.equal(typeof fn,"function")
    assert.throws(()=>fn({action:name.toLowerCase()+"Probe",sample:{execute:true,source:"live"}}))
  }
})

test("the same ambiguous read does not retain an earlier decision",()=>{
  const context={workspace:"demo",session:"s1",subject:"row",frame:"v2",revision:1}
  const sample={context,kind:"set",before:"A",wanted:"B",file:"B",application:"B",binding:"same",others:"same",dispatch:"uncertain",signal:"run"}
  const check=s=>diagnostics.inspectOutcome({action:"outcomeProbe",sample:s})
  const decision={...context,observed:"B",choice:"adopt"}
  assert.equal(check({...sample,decision}).result,"adopted")
  assert.equal(check(sample).result,"review")
  assert.equal(check({...sample,decision,context:{...context,session:"s2"}}).reason,"expired")
  assert.deepEqual([check(sample).canResend,check(sample).actionable],[false,false])
})
