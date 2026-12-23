import {readFileSync} from "node:fs"
import {z} from "zod"

export const preference=z.enum(["speed","balanced","quiet"])
const budget=z.number().int().min(8).max(40)
const row=z.strictObject({name:z.string().min(1).max(12),miss:z.number().positive(),false:z.number().positive(),latency:z.number().nonnegative(),
  adaptive:z.strictObject({budgetMs:budget,withinMs:z.number().int().min(16).max(120),maxUncertain:z.number().int().min(0).max(4)}).refine(p=>p.budgetMs<=p.withinMs),
  train:z.number().nonnegative(),crossValidation:z.number().nonnegative(),foldBudgets:z.array(budget).length(3)})
const fit=z.strictObject({version:z.literal(35),source:z.string().regex(/^[0-9a-f]{64}$/),windows:z.literal(15),targets:z.literal(240),controls:z.literal(120),
  candidates:z.literal(255),profiles:z.strictObject({speed:row,balanced:row,quiet:row})})
let model
export function policyChoice(profile){
  const key=preference.parse(profile)
  // No storage, observation or activation is reached when querying a recommendation.
  if(!model){
    try{model=fit.parse(JSON.parse(readFileSync(new URL("./policy-fit.json",import.meta.url),"utf8")))}
    catch{throw Error("无法核对本地策略资料，请继续使用已有规则。")}
  }
  const v=model.profiles[key],adaptive=structuredClone(v.adaptive)
  return {profile:key,label:v.name,adaptive,weights:{miss:v.miss,unwanted:v.false,latency:v.latency},
    training:{source:"Pulse 34",windows:model.windows,targets:model.targets,controls:model.controls,candidates:model.candidates,
      unit:"每百计划事件的加权代价，越低越好，仅比较同一偏好。历史送达按宿主收帧后 +0.35 ms 估计。",
      evaluation:"按尺寸留出验证选参过程，非新窗口实测。没有证据表明推荐稳定优于固定策略。",
      cost:v.train,crossValidation:v.crossValidation,foldBudgets:[...v.foldBudgets]},
    note:"仅供选参，来自自绘窗口的历史回放。使用新的规则名、主示范 detail、两处参照和 evidence:both。须另行试跑、启用及用户选窗启动。"}
}
export function policyText(profile){
  const v=policyChoice(profile),p=v.adaptive,b=v.training.foldBudgets
  return [`${v.label}：建议软预算 ${p.budgetMs} ms，${p.withinMs} ms 内复查，最多 ${p.maxUncertain} 帧疑似。`,
    `历史 15 窗按尺寸留出后分别选出 ${b.join("、")} ms。预算不保证送达时限。`,
    `每百计划事件的历史代价：拟合 ${v.training.cost.toFixed(2)}，按尺寸留出 ${v.training.crossValidation.toFixed(2)}。仅同一偏好内越低越好。`,
    "历史送达用收帧后 +0.35 ms 估算。留出结果评估选参过程，不保证优于固定设置。",
    "本次查询不启动或停止观察。/pulse stats 查看当前状态，/pulse stop 停止。采用前用 /pulse patterns 核对示范与参照。"].join("\n")
}
