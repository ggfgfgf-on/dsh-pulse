// Keep sums in the numeric domain shared with ProgramMachine.Finite.
// Grants are always smaller, explicit, and bound to their original source.
export const programNumber=1_000_000_000
export const planBytes=96_000
export const defaultPageLeaseMs=180_000
export const seedPixelBudget=6*2560*1600

export function timingWindow(){
  let count=0,peak=0
  const values=[]
  return {get length(){return count},get peak(){return peak},values,
    push(ms){values[count++%4096]=ms;peak=Math.max(peak,ms)}}
}

export function programBudget(program){
  const ms=program.ms??10000,limit=program.limit??0
  const profile=program.profile??(program.strategy==="react"?"fast":"balanced")
  const tick=program.tick??(profile==="fast"?8:profile==="quiet"?64:16)
  return {ms,limit,tick,estimatedMaxSamples:Math.ceil(ms/tick),requiresFeedback:limit>0}
}

// Never silently shorten a task to fit a lease. Setup and stage transitions
// also need time; cancellation remains authoritative throughout the run.
export function pageBudget(parts,ports){
  const duration=parts.reduce((sum,s)=>sum+(s.program.ms??10000),0)
  const setup=parts.length*700
  if(ports.some(p=>p.expires!==undefined&&!Number.isFinite(p.expires)))throw Error("page-lease")
  const deadline=Math.min(...ports.map(p=>p.expires??Infinity))
  const remaining=deadline-performance.now()
  if(remaining<duration+setup)throw Error("page-lease")
  return {duration,setup,deadline,remainingMs:Number.isFinite(remaining)?Math.floor(remaining):null}
}
