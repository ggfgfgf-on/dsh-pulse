// An interval is an accounting and scope checkpoint inside ONE user lease.
// Keep the same worker, counters and observation history; never re-arm on expiry.
export const maxFollowSeconds=86400
export const maxFollowFrames=12*maxFollowSeconds

export function followIntervals(match){
  if(!match||!["visual","recover"].includes(match[1]))return null
  const seconds=Number(match[3]??12)
  const span=Number(match[4]??Math.min(seconds,match[1]==="recover"?300:60))
  if(seconds<4||seconds>maxFollowSeconds||span<4||span>300||span>seconds)
    throw Error("总时长 seconds=4–86400；分段 segment=4–300，不能超过总时长。")
  return {seconds,span,total:Math.ceil(seconds/span),index:1,recent:[],visible:0,withheld:0}
}

export function nextInterval(t,at){
  const h=t.intervals
  if(!h)return true
  const index=1+Math.floor(at/(h.span*1000))
  if(index===h.index)return true
  if(index!==h.index+1||index>h.total||!Number.isFinite(t.scopeAt)||
     t.origin+at-t.scopeAt>500||!t.latest||t.origin+at-t.latest.acquired>240)return false
  h.recent.push({index:h.index,visible:h.visible,withheld:h.withheld})
  if(h.recent.length>12)h.recent.shift()
  h.visible=0;h.withheld=0;h.index=index
  return true
}
