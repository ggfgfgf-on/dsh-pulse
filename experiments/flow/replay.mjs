import assert from "node:assert/strict"
import {FlowReview} from "../../authoring/flow.js"
import {PredictClock} from "../../authoring/sense/predict-clock.js"

// Synthetic vision plus explicit transcripts, no capture or speech generation.
const names=["confirm","voiceOnly","stop","replace","replan","late","hidden","ambiguous","stopAndConfirm","drift"]
const table=(instance,value)=>({binding:{instance,context:"replay",version:"1"},revision:1,
  rows:[{key:"target",instance:"r1",value},{key:"guard",instance:"r2",value:"keep"}]})
async function play(kind,phase){
  const job={scope:"replay",owner:1,operation:"read"}
  const tables={left:table("old","before"),right:table("new","ready"),target:table("copy","empty")}
  const intent={...job,key:"target",instance:"r1",step:1,attempt:1,binding:tables.target.binding,revision:1,before:"empty",wanted:"ready"}
  let now=0,no=0,forecasts=0
  const seen=Promise.withResolvers(),answer=Promise.withResolvers(),clock=new PredictClock()
  const frame=()=>({sequence:++no,at:now,table:structuredClone(tables.right),complete:true,visible:true})
  const gate=new FlowReview({...job,tables,read:frame,now:()=>now,approve:()=>{seen.resolve();return answer.promise}})
  const pending=gate.review(intent,{signal:AbortSignal.timeout(1000)})
  await seen.promise
  for(let index=0;index<22;index++){
    now+=80;const grid=Array(16).fill(0.1);if(index%4===phase)grid[3]=0.95
    const advice=clock.observe(grid,4,now,now+5)
    if(advice.route==="forecast")forecasts++
    const view=frame();if(index%2)view.table.rows.reverse()
    assert.equal(gate.observe(view),true)
  }
  const event=frame(),voice={sequence:1,at:now,final:true,text:"确认"}
  if(kind==="replace")event.table.rows[0].instance="new-object"
  if(kind==="drift")event.table.rows[1].value="changed"
  if(kind==="hidden")event.visible=false
  if(kind==="late")voice.at-=351
  if(kind==="stop"||kind==="stopAndConfirm")voice.text="先停一下"
  if(kind==="replan")voice.text="改成后面一份"
  if(kind==="ambiguous")voice.final=false
  if(kind==="stopAndConfirm")answer.resolve(true)
  // Same turn: frame and interrupt arrive before the host consumes any pending click.
  gate.observe(event);const transcript=gate.transcript(voice)
  assert.notEqual(transcript,true)
  const click=kind!=="voiceOnly"
  answer.resolve(click)
  const allowed=await pending
  assert.equal(allowed,kind==="confirm");assert.ok(forecasts>0)
  return {kind,phase,frames:no,forecasts,click,allowed,reason:gate.reason}
}
const rows=[]
for(const kind of names)for(let phase=0;phase<4;phase++)rows.push(await play(kind,phase))
console.log(JSON.stringify({synthetic:true,transcripts:true,microphone:false,businessWrites:0,rows}))
