// Cross-clock samples use a host-authoritative bracket. Offset intervals can
// bound age, but they cannot identify which object or window caused a sound.
export function boundedAge(clock,started,finished){
  if(!clock)return {basis:"call",oldestMs:Math.ceil(finished-started),uncertaintyMs:0}
  const {sentMs,remoteMs,receivedMs,sampleMs}=clock
  if(![sentMs,remoteMs,receivedMs,sampleMs].every(Number.isFinite) || sentMs<started ||
     sentMs>receivedMs || receivedMs>finished || sampleMs>remoteMs)throw Error("时钟校准无效。")
  const uncertaintyMs=Math.ceil(receivedMs-sentMs)
  if(uncertaintyMs>80)throw Error("无法确定源时间，请重新同步。")
  const oldestMs=Math.ceil(finished-sentMs+(remoteMs-sampleMs))
  return {basis:"bounded-remote",oldestMs,uncertaintyMs}
}

export function compareItems(previous,current){
  if(!previous||previous.truncated||current.truncated||previous.sourceId!==current.sourceId)return null
  const anchored=items=>new Map(items.filter(v=>!v.key.startsWith("local:")).map(v=>[v.key,v]))
  const prior=anchored(previous.items),next=anchored(current.items)
  const moved=[],changed=[],appeared=[],missing=[],replaced=[]
  for(const [key,old] of prior){
    const now=next.get(key)
    if(!now){missing.push(key);continue}
    if(now.instance!==old.instance||now.role!==old.role){replaced.push(key);continue}
    if(now.state!==old.state)changed.push(key)
    if(now.box&&old.box&&now.box.some((v,i)=>Math.abs(v-old.box[i])>2))moved.push(key)
  }
  for(const key of next.keys())if(!prior.has(key))appeared.push(key)
  return {moved,changed,appeared,missing,replaced,verified:false}
}
