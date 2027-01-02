import assert from "node:assert/strict"

// Isolated Edge page, programmatic colors only. No model provider or network required.
const sdk=await import(process.argv[2]??"dsh-pulse/sdk")
const owner=new AbortController(),{signal}=owner
const {page,close}=await sdk.launchEdge({signal,viewport:{width:400,height:240}})
let source,session
let approvals=0,started=false
const region=[0,0,250,335],effect={action:"tap",region},tap={action:"tap",x:50,y:40}
function state({pixels,width}){
  const i=4*(40*width+50),[b,g,r]=pixels.subarray(i,i+3)
  if(g>130&&r<60&&b<130)return "on"
  if(r>170&&g<65&&b<90)return "off"
  return null
}
const transition=(from,to)=>({idleMs:1800,locate:f=>state(f)===from?tap:null,confirm:f=>state(f)===to})
const local=()=>sdk.localChoice([
  {when:f=>state(f)==="off",...transition("off","on")},
  {when:f=>state(f)==="on",...transition("on","off")}
])
const phase=(name,steps)=>({name,steps,ms:4500,maxAgeMs:215,effects:[effect]})
// Replace only this read-only function with an authorized planner. Return a label, not code.
async function prepare({signal}){signal.throwIfAborted();started=true;return "restore"}
try{
  await page.setContent("<style>body{margin:0}input{position:absolute;opacity:0}label{display:block;width:100px;height:80px;background:#cf2739}input:checked+label{background:#179c66}</style><input type=checkbox id=switch><label for=switch></label>")
  page.once("framenavigated",()=>owner.abort())
  source=sdk.pageSource(page,{signal,clip:{x:0,y:0,width:400,height:240},gestures:["tap"],limit:4,
    check:()=>page.url()==="about:blank",approve:plan=>{
      assert.equal(plan.kind,"javascript");assert.equal(plan.limit,[3,1][approvals++])
      assert.deepEqual(plan.stages,[{stage:1,effects:[{...effect,hold:0,dynamic:true}]}]);return true
    }})
  session=sdk.taskSession({source,signal,visual:true})
  const a=await session.runStage({...phase("choose by current color",[local(),local(),local()]),
    anticipate:{ids:["restore","hold"],prepare}})
  assert.equal(a.reason,"complete",a.reason);assert.equal(a.seen,3);assert.ok(started)
  assert.equal(a.delta.type,"full");const first=sdk.applyFrameDelta(null,a.delta)
  assert.equal(state(first),"on");assert.equal(session.hint()?.id,"restore")
  // The hint cannot send input. This second request gets fresh review and rechecks the on state.
  const b=await session.runStage(phase("restore after readback",[transition("on","off")]))
  assert.equal(b.reason,"complete");assert.equal(b.seen,1);assert.equal(b.delta.type,"patch")
  assert.equal(state(sdk.applyFrameDelta(first,b.delta)),"off");assert.equal(await page.locator("#switch").isChecked(),false)
  assert.equal(approvals,2);assert.equal(b.efficiency.stages,2);assert.equal(session.hint(),null)
  console.log(JSON.stringify({version:sdk.sdkInfo().version,approvals,seen:a.seen+b.seen,visual:[a.delta.type,b.delta.type],
    firstDispatchMs:a.timing.firstDispatchMs,ackToNextInputMs:a.timing.ackToNextInputMs,efficiency:b.efficiency}))
}finally{await session?.close();source?.close();owner.abort();await close()}
