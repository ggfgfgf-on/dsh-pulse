import assert from "node:assert/strict"

// Can be copied into an empty directory: pass the trusted moduleUrl from pulse_program sdk.
const sdk=await import(process.argv[2]??"dsh-pulse/sdk")
const life=new AbortController(),{signal}=life
const {page,close}=await sdk.launchEdge({signal,viewport:{width:400,height:240}})
const runner=sdk.browserRunner()
let source
try{
  await page.setContent([
    "<style>body{margin:0}input{position:absolute;opacity:0}label{display:block;width:100px;height:80px;background:#cf2739}",
    "input:checked+label{background:#179c66}</style><input id=ok type=checkbox><label for=ok></label>"
  ].join(""))
  page.once("framenavigated",()=>life.abort())
  const clip={x:0,y:0,width:400,height:240},region=[0,0,250,330]
  const tap={action:"tap",region}
  const colour=({pixels,width})=>{
    const i=4*(40*width+50),[b,g,r]=pixels.subarray(i,i+3)
    if(g>130&&r<60&&b<130)return "green"
    if(r>170&&g<65&&b<90)return "red"
    return null
  }
  const steps=["green","red","green"].map(want=>({
    locate(frame){
      if(colour(frame)===(want==="green"?"red":"green"))return {action:"tap",x:50,y:40}
    },
    confirm:frame=>colour(frame)===want
  }))
  let reviews=0
  source=sdk.pageSource(page,{clip,signal,fastPng:true,check:()=>page.url()==="about:blank",
    limit:steps.length,gestures:["tap"],approve:plan=>{
      reviews++;assert.equal(plan.kind,"javascript");assert.equal(plan.limit,steps.length)
      assert.deepEqual(plan.stages,[{stage:1,effects:[{...tap,hold:0,dynamic:true}]}])
      return true
    }})
  const result=await runner.runJS({name:"local checkbox",source,signal,ms:5000,limit:steps.length,
    maxAgeMs:220,effects:[tap],steps})
  assert.equal(result.reason,"complete",JSON.stringify(result))
  assert.deepEqual([reviews,result.applied,result.seen,result.pending],[1,3,3,false])
  assert.equal(result.timing.ackToNextInputMs.n,2)
  const program={strategy:"monitor",ms:2500,limit:0,zones:{light:[5,5,180,200]},
    watch:{green:["color","light","#179C66",80,5]},code:[["frame"]],finish:["green",1,1000,0]}
  const stages=[{slot:0,program}]
  assert.ok(sdk.checkPrograms(stages).ok)
  const check=await runner.run({sources:[source],stages,signal})
  assert.ok(check.observedComplete,check.reason)
  console.log(JSON.stringify({version:sdk.sdkInfo().version,js:result.reason,applied:result.applied,seen:result.seen,
    frames:result.frames,dropped:result.dropped,reviews,timing:result.timing,standard:check.reason,verified:check.observedComplete}))
}finally{
  source?.close();life.abort();await Promise.all([runner.close(),close()])
}
