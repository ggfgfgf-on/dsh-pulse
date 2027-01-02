import {readFileSync} from "node:fs"

export function mountStageSkill(ctx){
  ctx.inject(["skills"],scope=>{
    const content=readFileSync(new URL("./continuous/SKILL.md",import.meta.url),"utf8")
    scope.effect(()=>scope.skills.register({name:"pulse-continuous",source:"runtime",content,
      description:"用 Pulse 连续操作窗口或页面：按决策点编排、回读、处理停顿和中途改口。多步桌面任务、SDK 会话或排查 Pulse 响应慢时使用。"}))
  })
}
