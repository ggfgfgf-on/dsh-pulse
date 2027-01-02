# Pulse 持续执行 · 以决策点分段

目标是减少不必要的往返，不是缩短每次点击后的安全检查。先说清要看到的最终结果。

1. **选择通道。** 有标准控件时先 `pulse_task`；只有画面用 `pulse_program`。`sources` 核对共享范围；没有授权先 `prepare` / `connect`。整屏只读。通道之间不继承手势、额度和权限。
2. **只在需要新判断时交接。** 从当前画面列出已知的连续操作、每一步的可见目标、完成条件、停止条件和输入上限。把“进入模式 → 选择已定模式 → 看到角色页”合成一段，不逐屏启动进程。抽到未知手牌、目标冲突、意外弹窗或用户改口时停下重读。
3. **先验证，再触发。** `guide` 查语法，`check` 预检，已授权窗口用 `offer`；多段用 `series`，段尾给 `finish`。用 `await`、`choose`、`ack` 和 `yield` 描述分支与交接。每次输入后用新画面确认目标的变化，而非“有像素在变”。超时或未决时查原 `attempt` 和 `pending`，只核对原结果，不重发。
4. **外部 Node 集成。** `pulse_program({action:"sdk"})` 查当前安装入口。已明确绑定的 Windows 窗口直接用 `await windowSession({hwnd,pid,width,height,limit,signal,check,approve})`，不再自建进程桥；对页面用 `pageSource` 加 `taskSession({source,signal})` 贯穿同一任务；每段 `runStage({name,effects,steps})`，复用进程与窗口桥，不在每个工具调用后关掉再启动。每步 `locate` 当前画面、`confirm` 新回执、可选 `progress` 和 `idleMs`；互斥分支可用 `localChoice`。例如回合结束后等旧手牌退场、能量恢复、新牌和按钮稳定，只交回最后一帧。
   普通按钮直接 `tap`。只有移动会改变对象时才选 `verifiedTap`：新画面复查同一目标，操作前效果须不成立，按下后再以预期效果确认。`level` 区分步骤已确认、效果已确认和未决；`verifyOutcome` 由调用方指定，对应目标的正向回读才算效果，悬停或任意差异不算。
5. **只预备候选。** 需要重叠规划时，受信集成可在已获准阶段提供 `anticipate` 终态候选标签。建议不是命令，必须复读新状态、重新审查权限，过期、暂停或冲突即丢弃。默认无远端调用，不接受模型返回的代码。`visual:true` 仅供已有图像许可的本地交接；丢包或更换上下文要重新发完整图。
6. **诊断。** `pulse_program({action:"efficiency"})` 查本会话的窗口与页面阶段；外部 SDK 看 `session.status().efficiency`。批间时间不等于模型推理。若出现 `consider-stage`，只合并已经确定且回执可靠的动作。有未决输入先核对。最后给出实际完成、未确认和停止位置，任务结束关闭会话及来源。

SDK 在调用方进程执行，Host 面板不会替它停止。所有者须传入取消信号并保留停机路径；缺授权、切换窗口、尺寸不符或无进展时停止。
