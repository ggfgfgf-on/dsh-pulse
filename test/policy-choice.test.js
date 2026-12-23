import {strict as assert} from "node:assert"
import test from "node:test"
import {policyChoice,policyText} from "../authoring/policy-choice.js"
import {ruleSpec} from "../authoring/reaction.js"
import {mountRules} from "../authoring/rules.js"

function readonlyHost(){
  let tool,opens=0
  const scope={tools:{register(t){tool=t}},storageDomain:{open(){opens++;throw Error("not available")}},
    workspaceFiles:{scopeOf(){throw Error("should not inspect workspace")}},effect(fn){fn()}}
  const command=mountRules({inject(_,fn){fn(scope)}})
  const agent={id:"profile-test"},signal=AbortSignal.timeout(3000)
  return {cmd:op=>command(op,agent,signal),run:args=>tool.execute(args,{agent,signal}),opened:()=>opens}
}

test("profiles are immutable suggestions with no binding, command or activation side effect",async()=>{
  const h=readonlyHost()
  for(const profile of ["speed","balanced","quiet"]){
    const first=await h.run({action:"recommend",profile})
    assert.deepEqual(first,policyChoice(profile));assert.equal(await h.cmd("recommend "+profile),policyText(profile))
    assert.equal(first.training.foldBudgets.length,3);assert.ok(!first.command&&!first.active&&!first.patterns&&!first.region)
    first.adaptive.budgetMs=-10;first.training.foldBudgets.length=0
    const next=await h.run({action:"recommend",profile});assert.equal(next.training.foldBudgets.length,3)
    const pattern={sample:"badge@1111111111111111",refs:["a@2222222222222222","b@3333333333333333"],evidence:"both",adaptive:next.adaptive}
    assert.ok(ruleSpec.safeParse({target:"示范图案",pattern}).success)
  }
  assert.equal(h.opened(),0)
})

test("recommendations reject unknown profiles, grants and overrides",async()=>{
  const h=readonlyHost();await assert.rejects(h.cmd("recommend unknown"))
  for(const extra of [{profile:"__proto__"},{profile:"quiet "},{profile:"speed",rule:{}},{profile:"balanced",id:"demo"},
      {profile:"speed",actionName:"start"},{profile:"quiet",rev:1},{profile:"balanced",base:"new"},{}])
    await assert.rejects(h.run({action:"recommend",...extra}))
  assert.equal(h.opened(),0)
})

test("the result distinguishes empirical fitting cost from real verification",()=>{
  const q=policyChoice("speed");assert.ok(Number.isFinite(q.training.cost)&&Number.isFinite(q.training.crossValidation))
  assert.equal(q.training.targets,240);assert.equal(q.training.controls,120);assert.equal(q.training.candidates,255)
  assert.ok(q.weights.miss>q.weights.unwanted);assert.ok(policyChoice("quiet").weights.unwanted>policyChoice("quiet").weights.miss)
  assert.match(q.note,/历史|回放/);assert.doesNotMatch(JSON.stringify(q),/bits|chroma|transitions|windowId|token/)
})
