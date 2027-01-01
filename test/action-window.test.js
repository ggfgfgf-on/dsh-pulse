import test from "node:test"
import assert from "node:assert/strict"
import {execFileSync} from "node:child_process"
import {compile} from "../bridge.js"
import {checkPrograms} from "../authoring/program.js"
import {programBudget,pageBudget} from "../authoring/program-budget.js"
import {reviewStreams} from "../authoring/program-browser.js"

function program(gesture="tap",hold=350){
  return {ms:360,tick:12,gap:1400,limit:1,anchor:"ref",
    zones:{ref:[0,0,200,300],hit:[310,310,450,500],end:[510,310,650,500],result:[800,0,1000,1000]},
    watch:{lit:["color","result","#33CC66",35,30]},
    code:[["frame",175],["send",gesture,"hit",hold],["ack","lit",1,250]]}
}

test("Windows: a committed gesture finishes across the trigger cutoff; hard stops win",
  {skip:process.platform!=="win32",timeout:32000},async()=>{
    const first={...program("ArrowRight"),finish:["lit",1,200,40],proof:[1,30]}
    const late=program();late.limit=2;late.code.push(["frame"],["send","tap","hit",40],["ack","lit",0,250])
    const normal=program("Space");normal.code.push(["point","done"])
    const tests=[[program()],[normal],[program("ArrowUp+ArrowLeft+Space")],[program("drag","end")],
      [program("ArrowUp",["pulse",350,20,380])],[first,program("Space")],[late],[program()],[program()],[program()]]
    const cases=tests.map((programs,i)=>({programs,mode:["stop","lost","missing"][i-7]??"normal"}))
  cases.push({programs:[program("Space")],mode:"late-reply"})
    const {exe,clear}=await compile("--action-window-check")
    try{
      const output=JSON.parse(execFileSync(exe,{input:JSON.stringify(cases),encoding:"utf8",windowsHide:true,timeout:12500}))
      for(const [i,r] of output.slice(0,6).entries()){
        assert.equal(r.reason,"complete",JSON.stringify(r))
        assert.equal(r.sent,tests[i].length);assert.equal(r.sent,r.seen);assert.equal(r.pending,false)
        assert.ok(r.releases.every(t=>t>=345),JSON.stringify(r))
        const plan=checkPrograms(tests[i].map(program=>({slot:0,program})))
        assert.equal(plan.ok,true,JSON.stringify(plan.issues));assert.equal(r.ms,plan.totalMs)
      }
      assert.equal(output[5].stage,2)
      assert.equal(output[6].reason,"deadline");assert.equal(output[6].sent,1);assert.equal(output[6].seen,1)
      for(const r of output.slice(7,9)){
        assert.notEqual(r.reason,"complete");assert.equal(r.pending,true);assert.equal(r.sent,1)
        assert.ok(r.releases[0]<300,JSON.stringify(r))
      }
      assert.equal(output[9].reason,"feedback-timeout");assert.equal(output[9].pending,true)
    assert.equal(output[10].reason,"complete")
    assert.ok(output[10].releases[0]>=345&&output[10].releases[0]<520,JSON.stringify(output[10]))
    }finally{await clear()}
  })

test("a sequence reserves one final action per stage, shares its budget and respects leases",()=>{
  const p=program(),body=p.code.slice(1);p.fn={press:body};p.code=[["frame",175],["call","press"]]
  const budget=programBudget(p),parts=[{slot:0,program:p}],port={clip:{width:160,height:100},
    gestures:["tap"],limit:1,signal:new AbortController().signal,review(){},input(){},capture(){}}
  assert.equal(budget.triggerMs,p.ms);assert.ok(budget.ms>=p.ms+350+250)
  assert.equal(pageBudget(parts,[port]).duration,budget.ms)
  assert.equal(reviewStreams(parts,[port])[0].ms,budget.ms)
  assert.throws(()=>pageBudget(parts,[{...port,expires:performance.now()+p.ms+720}]),/page-lease/)
  assert.equal(programBudget({ms:380,code:[["frame"]]}).ms,380)
})
