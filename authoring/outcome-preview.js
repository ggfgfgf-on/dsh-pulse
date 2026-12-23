import {z} from "zod"

const alias=z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const context=z.strictObject({workspace:alias,session:alias,subject:alias,frame:alias,revision:z.number().int().min(1).max(100000)})
const decision=context.extend({choice:z.enum(["adopt","stop"]),observed:alias})
export const outcomePreview=z.strictObject({action:z.literal("outcomeProbe"),sample:z.strictObject({
  context,kind:z.enum(["set","increment"]),before:alias,wanted:alias,application:alias.nullable(),file:alias.nullable(),
  binding:z.enum(["same","changed","duplicate","unknown"]),others:z.enum(["same","changed","unknown"]),
  dispatch:z.enum(["none","returned","uncertain"]),signal:z.enum(["run","stop","change"]),decision:decision.optional()
})})
const explanations={
  stopped:"停止有效。已发生的变更不会因此自动撤销。",changed_goal:"目标已变，旧观察不能沿用到新任务。",
  binding:"记录不再唯一，或实例已变。请重新定位目标。",missing:"缺少一项独立读回或身份信息，不能推断操作是否生效。",
  disagreement:"应用读数与独立文件读数不一致，先重新核实。",other_fields:"非目标字段变化，旧基准失效。",
  drift:"当前值既不是原值也不是目标值，不能沿用旧计划。",
  arrived:"尚未派发时现场已变为目标值，来源未知。重新核实基准，不再执行该次修改。",
  unchanged:"当前仍是原值。没有执行和执行后被恢复都可能产生这个结果。",
  preexisting:"请求前已经满足目标；无需再次修改。",fresh_required:"尚未发出，执行前仍需新的单步确认。",
  returned:"调用正常返回，两个读数与目标一致。可记录当前目标满足，但没有独立的操作归属证明。",
  ambiguous:"两项独立读回均达到目标，但无法确认是谁写入。可以请用户核对是否采用现状。",
  irreversible:"累加结果无法仅凭当前数值归属。请核对原始业务记录，不重复累加。",
  expired:"现场、会话或选择与此前不同，原决定已失效。",declined:"演练中拒绝采用当前结果，停止后续步骤。",
  adopted:"演练中仅将当前值作为新基准。未确认原操作成功，后续步骤仍需独立确认。"
}

// A readback can corroborate a value, not who caused it. Even an adoption is not a receipt.
export function inspectOutcome(input){
  const {sample:s}=outcomePreview.parse(input),d=s.decision
  const agreed=s.application!==null&&s.file!==null&&s.application===s.file
  const value=agreed&&s.binding==="same"?(s.file===s.wanted?"target":s.file===s.before?"original":"other"):"unknown"
  const finish=(result,reason)=>({simulation:true,result,reason,value,attribution:"unproven",
    canAdopt:reason==="ambiguous"&&d===undefined,decision:d?.choice??null,actionable:false,canResend:false,
    notice:(d?.choice==="stop"&&reason!=="declined"?"本次演练已拒绝采用，停止后续步骤。":"")+explanations[reason]})
  if(s.signal!=="run")return finish("stopped",s.signal==="stop"?"stopped":"changed_goal")
  if(s.binding==="changed"||s.binding==="duplicate")return finish("conflict","binding")
  if(s.others==="changed")return finish("conflict","other_fields")
  if(s.binding!=="same"||s.others!=="same"||s.application===null||s.file===null)return finish("unknown","missing")
  if(!agreed)return finish("conflict","disagreement")
  if(value==="other")return finish("conflict","drift")
  if(d&&(!Object.keys(s.context).every(k=>d[k]===s.context[k])||d.observed!==s.application))return finish("review","expired")
  if(d?.choice==="stop")return finish("stopped","declined")
  if(s.dispatch==="none"){
    if(s.kind==="set"&&value==="target"&&s.before===s.wanted)return finish("satisfied","preexisting")
    return value==="original"?finish("confirm","fresh_required"):finish("review","arrived")
  }
  if(value==="original")return finish("unknown","unchanged")
  if(s.kind==="increment")return finish("review","irreversible")
  if(s.dispatch==="returned")return finish("satisfied","returned")
  if(d?.choice==="adopt")return finish("adopted","adopted")
  return finish("review","ambiguous")
}
