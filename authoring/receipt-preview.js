import {z} from "zod"

const label=z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/)
const stamp=z.number().int().nonnegative().max(86400000)
const binding=z.strictObject({operation:label,instance:label,epoch:z.number().int().positive().max(1000000),
  step:z.number().int().min(1).max(8),attempt:z.number().int().min(1).max(3),token:label})
const point=z.strictObject({ms:stamp,kind:z.enum(["queued","accepted","committed","receipt","observed","denied","timeout","stop","changed","exit"]),
  binding:binding.optional(),value:label.optional()})
export const receiptPreview=z.strictObject({action:z.literal("receiptProbe"),sample:z.strictObject({binding,expected:label,events:z.array(point).min(1).max(64)})})
const same=(a,b)=>Object.keys(a).every(k=>a[k]===b[k])

// Synthetic traces only. Independent readback must follow the commit; receipt and readback may arrive in either order.
export function inspectReceipt(input){
  const {sample:{binding,expected,events}}=receiptPreview.parse(input)
  let cause=null,changed=false,committedMatches=null
  let phase="empty",last=-1,stopped=false,receipt=false,observed=false,exited=false,timeout=false,late=false,
    conflicts=0,duplicates=0,code=null,stopAt=null,commitAt=null
  const notes=[]
  for(const [i,event]of events.entries()){
    const {kind,ms}=event
    if(ms<last)throw Error("请按事件到达的先后顺序提供时刻。")
    last=ms
    const bound=["queued","accepted","committed","receipt","observed","denied"].includes(kind)
    const value=["committed","receipt","observed"].includes(kind)
    if(bound!==!!event.binding||value!==(event.value!==undefined))throw Error("提交、回执和读回都要绑定本次操作并给出值标记；其他操作事件只需绑定。")
    if(bound&&!same(binding,event.binding)){conflicts++;notes.push({at:i+1,reason:"binding"});continue}
    const mismatch=value&&event.value!==expected
    if(mismatch){conflicts++;notes.push({at:i+1,reason:"value"});if(kind!=="committed")continue}
    if(kind==="stop"||kind==="changed"){stopped=true;changed||=kind==="changed";cause??=kind;stopAt??=ms;continue}
    if(kind==="timeout"){timeout=true;continue}
    if(kind==="exit"){exited=true;continue}
    if(kind==="queued"){
      if(phase!=="empty"||stopped||exited)code??="new_dispatch"
      else phase="queued"
    }else if(kind==="accepted"){
      if(phase!=="queued"||stopped||exited)code??="unbound_accept"
      else phase="accepted"
    }else if(kind==="committed"){
      if(phase!=="accepted")code??="unexpected_commit"
      else{phase="committed";commitAt=ms;committedMatches=!mismatch;late=stopped}
    }else if(kind==="denied"){
      if(phase!=="queued")code??="uncertain_denial"
      else phase="denied"
    }else if(phase!=="committed")code??="premature_proof"
    else if(kind==="receipt"){if(receipt)duplicates++;receipt=true}
    else if(kind==="observed"){if(observed)duplicates++;observed=true}
  }
  const result=code||conflicts?"conflict":phase==="denied"?"not_applied":phase==="committed"&&receipt&&observed?
    (changed?"changed_effect":stopped?"stopped_effect":"corroborated"):stopped&&phase==="empty"?"stopped_unsent":phase==="accepted"?"in_flight":"unresolved"
  const review=changed&&phase==="committed"||result==="conflict"
  return {simulation:true,result,phase,stopped,cause,changed,review,instance:binding.instance,committedMatches,
    timeout,exited,receipt,observed,late,stopAt,commitAt,conflicts,duplicates,code,notes,
    actionable:false,canResend:false,notice:review?"旧目标有结果或证据有冲突，先核对旧目标，不得自动更新新对象。":"仅解释显式输入的事件；未核实真实应用、授权或业务身份。不能用作重发依据。"}
}
