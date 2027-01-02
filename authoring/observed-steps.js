// A callback may see the same pending input on many successive frames. Never
// locate another action until this input has its own fresh confirmation.
export function observedSteps(steps){
  if(!Array.isArray(steps)||!steps.length||steps.length>1000000)throw Error("Invalid steps")
  const plan=Array.from(steps,s=>{
    if(typeof s?.locate!=="function"||typeof s.confirm!=="function"||
       s.progress!==undefined&&typeof s.progress!=="function"||
       s.idleMs!==undefined&&(!Number.isSafeInteger(s.idleMs)||s.idleMs<1||s.idleMs>1800000))
      throw Error("Each step needs a locator and a fresh receipt check")
    return {locate:s.locate,confirm:s.confirm,progress:s.progress,idleMs:s.idleMs}
  })
  let index=0,proposed,milestone=-1,changedAt=0,stalled=false
  async function waiting(frame,action){
    const s=plan[index]
    if(s.progress){
      const value=await s.progress(frame,action)
      if(!Number.isSafeInteger(value)||value<0)throw Error("Invalid progress milestone")
      if(value>milestone){milestone=value;changedAt=frame.atMs}
    }
    if(s.idleMs!==undefined&&frame.atMs-changedAt>=s.idleMs){
      stalled=true;throw Error("No new evidence")
    }
  }
  const step=async frame=>{
    frame.signal.throwIfAborted()
    if(index===plan.length)return {done:true}
    let ack=false
    const receipt=frame.previous??frame.confirmed
    if(receipt&&(!proposed||receipt.serial!==index+1||frame.frame<=proposed.frame))throw Error("Unexpected receipt")
    if(proposed&&(receipt||proposed.readback)){
      if(frame.confirmed)proposed.readback=frame.confirmed
      const feedback=proposed.readback?{...frame,confirmed:proposed.readback}:frame
      if(await plan[index].confirm(feedback,proposed.input)!==true){
        await waiting(feedback,proposed.input);return null
      }
      frame.signal.throwIfAborted();ack=!!frame.previous;index++;proposed=undefined
      milestone=-1;changedAt=frame.atMs
      if(index===plan.length)return {ack,done:true}
    }
    // A pause may have discarded the last proposal before dispatch. Locate
    // again using this frame; no proposal is a receipt.
    const input=await plan[index].locate(frame)
    frame.signal.throwIfAborted()
    if(input==null){await waiting(frame,null);return {ack}}
    if(!["tap","move"].includes(input.action)||"ack" in input||"done" in input)throw Error("Invalid located effect")
    proposed={frame:frame.frame,input:{...input}};milestone=-1;changedAt=frame.atMs
    return {...input,ack}
  }
  return Object.assign(step,{status:()=>({total:plan.length,confirmed:index,stalled})})
}
