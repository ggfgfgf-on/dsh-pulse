import {catalog} from "./pack.mjs"

export const automaticModes=Object.freeze({
  auto:{title:"自动 · 亮度格",input:"grid",choices:["fixed","sync","value"]},
  "auto-rgb":{title:"自动 · 缩略图",input:"rgb",choices:["fixed","sync","value","filter"]}
})
export const policies=Object.freeze({...catalog.routes,...automaticModes})
export const isAuto=name=>Object.hasOwn(automaticModes,name)
export const basisLabels=Object.freeze({
  numeric:"估计无效",start:"等待第二帧",still:"画面静止",scene:"大范围突变",load:"负载偏高",cooldown:"短暂冷却",
  lighter:"减轻负载",strip:"上方进度变化",local:"局部变化",wide:"多处变化",hold:"等待变化稳定"
})
export function validDecision(mode,m){
  if(!isAuto(mode))return m.depth>=1&&m.choice===undefined&&m.basis===undefined
  if(!automaticModes[mode].choices.includes(m.choice)||!Object.hasOwn(basisLabels,m.basis))return false
  if(m.choice==="fixed")return m.interval===80&&m.depth===0&&m.reason==="weak"&&["start","still","scene","load","cooldown","numeric"].includes(m.basis)
  const reasons={filter:["strip","hold"],sync:["wide","lighter","hold"],value:["local","hold"]}
  return m.depth>=1&&reasons[m.choice].includes(m.basis)
}
