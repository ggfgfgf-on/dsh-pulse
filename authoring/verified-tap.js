// The move has its own effect and receipt. No press is proposed until the
// owner identifies the intended target in a frame acquired after that move.
export function verifiedTap({locate,ready,confirm,hold=0,stableFrames=2,idleMs,progress}={}){
  if(typeof locate!=="function"||typeof ready!=="function"||typeof confirm!=="function"||
    !Number.isInteger(stableFrames)||stableFrames<1||stableFrames>8||
    !Number.isInteger(hold)||hold!==0&&(hold<20||hold>1500))throw Error("Invalid verified tap")
  let point,last=0,hits=0,approvedFrame=-1
  async function readyNow(frame){
    if(!point||frame.frame<=last||await ready(frame,point)!==true){
      hits=0;approvedFrame=-1;return false
    }
    last=frame.frame
    if(++hits<stableFrames)return false
    // Hover may satisfy a loose visual predicate even before down. Such a
    // predicate is not evidence of a new effect. Unknown does not authorize.
    if(await confirm(frame,{action:"tap",...point,hold},"before")!==false){hits=0;return false}
    approvedFrame=last;return true
  }
  return [{idleMs,progress,
    async locate(frame){
      hits=0;approvedFrame=-1;last=frame.frame;point=undefined
      const found=await locate(frame)
      if(found==null)return null
      const {x,y}=found
      if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))throw Error("Expected a fresh point")
      point=Object.freeze({x,y})
      return {action:"move",x,y}
    },
    confirm:readyNow
  },{idleMs,progress,
    async locate(frame){
      if(frame.frame!==approvedFrame&&!await readyNow(frame))return null
      approvedFrame=-1
      return {action:"tap",...point,hold}
    },
    confirm:(frame,input)=>confirm(frame,input,"after")
  }]
}
