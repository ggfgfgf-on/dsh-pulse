// Only the pure estimator runs inside the Pulse guest. It cannot commit feedback.
export function estimate({prior,batches}){
  const same=(a,b)=>["workspace","app","version","operation","schema"].every(k=>a[k]===b[k])
  const okScope=s=>s && [s.workspace,s.app,s.operation].every(v=>typeof v==="string"&&v.length>0&&v.length<=96) &&
    Number.isSafeInteger(s.version)&&s.version>0&&s.schema===1
  const skip=reason=>({status:"handoff",reason,verified:false})
  const finite=(x,max)=>Number.isFinite(x)&&x>=0&&x<=max
  if(!Array.isArray(prior)||prior.length!==8||!prior.every(v=>finite(v,1))||
     !Array.isArray(batches)||!batches.length||batches.length>8)return skip("input")
  const symbols=["absent","beforeBusy","beforeIdle","after"]
  const results=batches.map(({scope,round,rows,profile})=>{
    if(!okScope(scope)||!okScope(profile?.scope)||!same(scope,profile.scope))return skip("identity")
    if(!Number.isSafeInteger(round)||round<0||profile.round!==round||profile.latest>=round||
       !Number.isSafeInteger(profile.latest)||profile.latest< -1)return skip("stale")
    const stats=profile.bins
    if(!Array.isArray(stats)||stats.length!==8||!stats.every(b=>Array.isArray(b)&&b.length===2&&b.every(n=>finite(n,1e7))))return skip("profile")
    if(!Array.isArray(rows)||!rows.length||rows.length>16)return skip("input")
    const seen=new Set()
    return rows.map(o=>{
      if(!o||Object.keys(o).sort().join(",")!=="notification,request,round,scope,symbols,target"||
         !okScope(o.scope)||!same(scope,o.scope)||o.round!==round||typeof o.request!=="string"||!o.request||
         typeof o.target!=="string"||!o.target||seen.has(o.request))return skip("identity")
      seen.add(o.request)
      if(!Array.isArray(o.symbols)||o.symbols.length!==4||!o.symbols.every(v=>symbols.includes(v)))return skip("input")
      if(o.notification!==null){
        return ["applied","refused"].includes(o.notification)?{status:"reported",report:o.notification,verified:false}:skip("conflict")
      }
      const index=2*symbols.indexOf(o.symbols[3])+Number(o.symbols.slice(0,3).includes("after"))
      const [neg,pos]=stats[index],weight=neg+pos,prob=(6*prior[index]+pos)/(6+weight)
      return {status:"unresolved",verified:false,bin:index,probability:+prob.toFixed(7),weight:+weight.toFixed(5),needsAudit:true}
    })
  })
  return {kind:"conditional-on-audit",verified:false,results}
}

const empty=()=>Array.from({length:8},()=>[0,0])
const profileKey=s=>JSON.stringify([s.workspace,s.app,s.operation,s.schema])
const same=(a,b)=>profileKey(a)===profileKey(b)&&a.version===b.version
const route=o=>JSON.stringify([profileKey(o.scope),o.scope.version,o.round,o.request])

// Scope rollover happens before the first observation, including any delayed
// feedback from an old version. Only counts survive a completed operation.
export class Experience {
  #profiles=new Map(); #pending=new Map(); #round=-1
  constructor(){this.tally={accepted:0,pending:0,retired:0,unused:0}}
  begin(round,scopes){
    if(!Number.isSafeInteger(round)||round<=this.#round||!Array.isArray(scopes)||!scopes.length)throw Error("clock")
    if(new Set(scopes.map(profileKey)).size!==scopes.length)throw Error("ambiguous scope")
    for(const scope of scopes){
      const prev=this.#profiles.get(profileKey(scope))
      if(prev&&scope.version<prev.scope.version)throw Error("retired version")
    }
    for(const scope of scopes){
      const key=profileKey(scope),old=this.#profiles.get(key)
      if(!old||!same(scope,old.scope)||round-old.touched>8){
        this.#profiles.set(key,{scope:{...scope},bins:empty(),round,latest:-1,touched:round})
      }else{
        const factor=2**(-(round-old.round)/4)
        old.bins=old.bins.map(b=>b.map(v=>v*factor));old.round=round
      }
    }
    this.#round=round
    for(const [key,p] of this.#pending)if(round-p.round>3){this.#pending.delete(key);this.tally.unused++}
  }
  profile(scope){
    const current=this.#profiles.get(profileKey(scope))
    if(!current||!same(scope,current.scope)||this.#round!==current.round)throw Error("scope")
    return structuredClone(current)
  }
  register(observation,result){
    const {scope,round,request,target,notification}=observation
    this.profile(scope)
    if(round!==this.#round||notification!==null||result.status!=="unresolved"||
       !Number.isInteger(result.bin)||result.bin<0||result.bin>7)throw Error("not eligible")
    const key=route(observation)
    if(this.#pending.has(key))throw Error("duplicate")
    this.#pending.set(key,{scope:{...scope},round,request,target,bin:result.bin})
  }
  accept(ticket,proof){
    if(!proof?.scope||!ticket?.scope||!same(ticket.scope,proof.scope)||ticket.target!==proof.target||
       ticket.request!==proof.request||ticket.round!==proof.round)return "identity"
    const key=route(ticket),saved=this.#pending.get(key)
    if(!saved||saved.target!==proof.target)return "unbound"
    if(!Number.isSafeInteger(proof.available)||proof.available>this.#round||proof.available<=saved.round||
       proof.available-saved.round>3)return "timing"
    const current=this.#profiles.get(profileKey(saved.scope))
    if(!current||current.round!==this.#round||!same(saved.scope,current.scope)){
      this.#pending.delete(key);this.tally.retired++;return "retired"
    }
    if(proof.attempts!==1||!Number.isSafeInteger(proof.writes))return "conflict"
    if(proof.verdict==="unknown" && proof.writes===0){
      this.#pending.delete(key);this.tally.pending++;return "unresolved"
    }
    if(!["refused","applied"].includes(proof.verdict)||proof.writes!==Number(proof.verdict==="applied"))return "conflict"
    current.bins[saved.bin][proof.writes]++;current.touched=this.#round
    current.latest=Math.max(current.latest,saved.round);this.#pending.delete(key);this.tally.accepted++
    return "accepted"
  }
  snapshot(){return {round:this.#round,profiles:structuredClone([...this.#profiles.values()])}}
}
