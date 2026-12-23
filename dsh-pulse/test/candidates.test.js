import assert from "node:assert/strict"
import {candidate} from "../authoring/sense/candidate.js"
import {Timeline} from "../authoring/sense/timeline.js"
import test from "node:test"

test("candidate clocks consume only current, delivered structure; missing cues reset to neutral",()=>{
  for(const name of ["ct01","loop02"]){
    const t=new Timeline({origin:"mix",channels:["structure","vision"],policy:name,started:0,epoch:1})
    const ref=candidate(name)
    const g=Array(16).fill(.1)
    t.put("structure",{stage:"later",pending:true},120,121)
    for(const [at,pending] of [[60,false],[140,true],[390,false]]){
      assert.ok(t.put("vision",g,at,at===60?122:at+3,1,9))
      const value=t.snapshot(at+65).sampling
      assert.equal(value.policy,name);assert.equal(value.interval,ref.observe({ms:at,pending,delta:0,workMs:9}))
    }
    t.close()
  }
})
