import {pngInfo,stat} from "./program-frames.js"
import {timingWindow} from "./program-budget.js"

// At most one acquisition in flight. No buffered loop: each actual sample
// can arrange one successor, but there is never a backlog of screenshots.
export function captureLane(signal,stop){
  let pending,started=0,used=0,dropped=0,forReview=0,closed=false,bytes=0
  const overlap=timingWindow(),age=timingWindow(),cost=timingWindow()
  let asleep=0,misses=0,skip=0,penalty=0,stage=-1,expired=0,late=0,slow=0
  const wait=timingWindow(),wasted=timingWindow()
  const now=()=>performance.now()
  function offer(port,index,receipt=false){
    if(closed||signal.aborted||pending||!port.lookahead||port.subscribe)return
    if(stage!==index){asleep=misses=penalty=0;stage=index}
    if(asleep>0){asleep--;skip++;return}
    const at=now();started++
    const read=async()=>{
      const buffer=Buffer.from(await port.capture(signal))
      signal.throwIfAborted()
      const size=pngInfo(buffer)
      if(size.width!==port.clip.width||size.height!==port.clip.height)throw Error("geometry")
      const end=now();cost.push(end-at);bytes+=buffer.length
      return {bytes:buffer,at,end,receipt}
    }
    const work=read().catch(()=>{if(!signal.aborted&&!closed)stop("capture-failed");return null})
    pending={index,at,work}
  }
  async function take(index,earliest,maxAge,review=false){
    const item=pending;if(!item)return null
    const request=now(),frame=await item.work
    if(pending===item)pending=null
    signal.throwIfAborted();wait.push(now()-request)
    if(!frame||item.index!==index||frame.at<earliest||now()-frame.at>maxAge){
      if(frame&&frame.at<earliest)late++;else expired++
      dropped++
      wasted.push(now()-request)
      // A capture that exceeded its own lifetime cannot be rescued by
      // asking earlier. Use demand reads until the next short probe.
      const slowCapture=frame&&frame.end-frame.at>maxAge
      if(slowCapture)slow++
      if(slowCapture||++misses>=2){penalty=Math.min(6,penalty+1);asleep=2**penalty;misses=0}
      return null
    }
    misses=0;penalty=Math.max(0,penalty-1)
    used++;if(review)forReview++
    age.push(now()-frame.at);overlap.push(Math.max(0,Math.min(frame.end,request)-frame.at))
    return frame
  }
  async function discard(){
    if(!pending)return
    const item=pending;await item.work
    if(pending===item){pending=null;dropped++}
  }
  return {offer,take,discard,async close(){
      closed=true
      if(pending){
        let timer
        try{await Promise.race([discard(),new Promise(resolve=>{timer=setTimeout(resolve,3300)})])}
        finally{clearTimeout(timer)}
      }
    },
    stats:()=>({started,used,dropped,forReview,skip,expired,tooEarly:late,slow,waitMs:stat(wait),discardWaitMs:stat(wasted),bytes,captureMs:stat(cost),overlapMs:stat(overlap),ageMs:stat(age)})}
}
