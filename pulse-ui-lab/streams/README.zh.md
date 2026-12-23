# 主模型可编程观察 02 · 一次调用里的短期记忆

主模型只交付代码、测试样例和调用参数。Pulse 负责绑定当前会话、收帧、传递记忆、核验时效、撤销和回收。模型不需要在两帧之间再发请求。插件没有内置实验任务的颜色、轨迹或识别规则。

本文是 02 冻结版本的档案。当前版本的[多模态感知与复核](../multimodal/README.zh.md)已增加独立输入。已有日志仍可在现版直接复算；重新采集 02 时须在独立副本中按[前版快照](../multimodal/before03.json)恢复旧入口及模块，避免混用不同发布清单。

## 实测结论

本会话的主模型在冻结底座后，通过已启用的 `pulse_skill` 写入驱动和技能。初版把回到起点的轨迹误判为静止。宿主在第 4 个样例返回预期 `return`、实际 `still`，主模型修订函数，结合记忆中的最小、最大横坐标区分这两类。第 2 版通过 4/4 条测试。随后两个首尾相同的 7 帧回放分别得到折返和静止；出现双目标的序列在第 3 帧停止。完整定义、失败证据和回放输入见[主模型记录](model.json)。演示驱动与技能已从正式目录移除。

**独立取证。** 固定上述代码，在隔离的 DSH 宿主中每回合调用一次 `watch`。Windows Graphics Capture（WGC）只绑定测试程序自己绘制的窗口。测试程序把像素降采样成 44×26 RGB 网格；真值、类别、种子、目标坐标与预期结果不进入技能。每 55 ms 计划重绘一次，正常回合 11 拍。

|正式试验情形|回合数|结果|
|---|---:|---|
|向左、向右、静止、折返|72|每类 18/18 正确，达到第 11 帧时返回末次读数。|
|中途消失、出现第二个候选|36|全部在第 6 帧主动暂停，没有沿用旧结果。|
|中间缺 4 拍|18|全部在第 3 帧后因无新证据暂停。|
|收到本会话停止命令|18|全部取消，没有交付结果；宿主收到停止请求到工具结束 P95 为 2.715 ms。|

正式组按原分母 144/144 符合预期。WGC 记录 1,512 帧，1,134 帧在订阅期间送达；1,062 次更新有明确的处理计数，取消回合没有返回处理数。其余采集帧包括主动暂停和取消后的画面。72 个正常回合的发布帧龄 P50/P95 为 4/6 ms，指宿主发布时末帧的估计年龄；不包含跨进程管道传输、模型响应或动作耗时。

**记忆对照。** 用同一份模型代码重放同一批已投递网格，保留记忆时 72/72 正确；清空记忆时只有静止的 18/72 正确。该代码的清空组等价于单独给最后一帧、`memory:null`，复算器据此只求末帧。比较只适用于该算法和这批自绘轨迹。

## 怎样使用

先 `list`，读取已启用技能的 `active`、`tag`、`runnable` 和当前 `sources`。可先用 JSON 回放测试，不需面板。下例演示连续观察如何累积一个计数；官方目录没有预装这个例子。

```js
// 作为 draft.source 提交的函数表达式；每个样例以完整帧信封作 input。
({observation, memory}) => {
  const count = observation.changed ? (memory ?? 0) + 1 : 0
  return {memory: count, value: count, status: count >= 2 ? "done" : "running"}
}
```

例如首帧输入为 `{"observation":{"changed":true},"memory":null,"meta":{"seq":1,"elapsedMs":0,"deltaMs":null}}`，期望输出为 `{"memory":1,"value":1,"status":"running"}`。计算逻辑由主模型编写，`changed` 只属于这个回放例子。完成 `draft → test → activate` 后，以最新响应 `row` 调用：

```js
await tools.pulse_skill({
  action: "watch", id: row.id, base: row.tag, rev: row.active,
  stream: {frames: [{changed:false}, {changed:true}, {changed:true}],
           periodMs: 50, durationMs: 1000}
})
```

若要观察现有面板，用户先 `/pulse servo` → 选择并预览一个窗口 → `/pulse observe`。普通面板或纯视觉面板已开时先 `/pulse close`。主模型再次 `list`，使用 `stream: {source: sources[0].source, limit: 6, durationMs: 2500}`。先为该来源编写并验证适配代码。面板只给 `{delta,workMs}`：`delta` 是 64×36 缩略网格中相邻两帧 RGB 通道绝对差之和超过 65 的点占比，首个无参照样本可为零。`workMs` 为本机采集耗时。没有像素、文字、窗口名或控件 ID，不能用这两个数字判断色块的运动方向。

**实际验证边界。** 在当前会话跑了技能创作、失败修订、带记忆回放和过期来源恢复提示；在隔离宿主跑了 WGC 真实采集、停止和撤销。另以原生普通面板测试模式提示，以面板事件测试字段投影和换窗撤销。未用用户窗口实采，未接入真实应用输入或自动调度。

## 运行约束

- 已采用的 `skill` 可以绑定一个特定 `driver`。无驱动时技能直接收 `{observation,memory,meta}`；有驱动时只有驱动收完整输入，技能只收驱动结果。驱动应显式转交需要的记忆与时间。`meta` 带来源序号 `seq`、从本次订阅起的 `elapsedMs` 和距上帧的 `deltaMs`，首帧间隔为 `null`。
- `durationMs` 为 100–3000；实时 `limit` 为 1–96，回放 `frames` 为 1–64，回放 `periodMs` 为 10–500。`memory` 与 `value` 各至多 4 KiB，整次请求 96 KiB，单帧输入 64 KiB，仍受 JSON 深度和节点上限约束。整个调用只复用 Worker 和 Wasm 模块，各帧每段函数都新建 QuickJS 上下文。
- `running` 传递短期记忆；`done/skill` 表示函数主动结束；`done/limit` 只是返回帧数上限时的读数。`pause` 不发布旧值，不能自动续跑。结果只作为数据，不构成外部操作凭据。`remainingMs` 在发布时估计，不保证模型收到时仍有效。
- 可信宿主通过 `pulseObservations.offer(agent, descriptor, subscribe)` 授予来源。必须提供标签、字段说明、有效期、最大帧龄和最大间隔。`subscribe(push)` 同步返回清理函数；事件为 `{seq, at, observation}`，`at` 使用同一宿主的 `performance.now()` 时间轴。来源由宿主生成，绑定会话对象、工作区、单次观察和期限。面板授权上限 60 秒，订阅期间仍受该截止时刻限制。
- 同一会话至多一条观察。无证据、超龄、乱序、跳号或上一帧计算未完即到新帧都会停止本次判断。停止、换窗、替换来源、版本写入、会话退出或卸载会撤销相应订阅；进程内不会把记忆写回技能库。常规工具请求与响应仍受正常会话记录机制约束。

## 复核与回退

在 `pulse-ui-lab/streams` 使用与验收相同的环境：Windows x64、DSH 0.3.0-rc.2 的源码安装（`DSH_INSTALL_DIR` 指向 `apps/cli`）、Node 24、Python 3.12、NumPy、OpenCV 4.10、psutil。先在插件目录安装锁定的本地依赖。已有档案复算不启动窗口：

```powershell
python -I -B assess.py live01
python -I -B audit.py live01
```

重新采集需 Windows 交互会话、VS 2022 Build Tools、Windows SDK 和 WGC。运行 `python -I -B build.py pilot fresh` 做 8 回合检查，或 `python -I -B build.py run fresh` 跑 144 回合；每次使用全新输出目录。再用上述两条命令把 `live01` 换成该目录名。固定输入与实验边界见[约定](PROTOCOL.zh.md)。

正式试验使用[冻结清单](frozen.json)。[汇总](live01/summary.json)与[记忆对照](live01/audit.json)由原始记录复算；复核前的[原汇总](live01/prior-summary.json)和[原对照](live01/prior-audit.json)保留。审阅后补充普通面板切换提示、来源恢复步骤和状态解释，另存[发布清单](release.json)。在发布版[复采八类](pilot02/summary.json)均通过；正式组的 72 个正常输出在发布版下逐一重放一致。

插件 `npm test` 共 52 项通过，上一阶段 `node replay.mjs` 的跨进程、跨工作区、回退验证通过。沿用前版对 PTC 声明的 `o200k_base` 估算，Pulse 单独 SDK 从 701 增至 730 tokens（+29），不代表实际会话计费。

单次观察可用 `/pulse stop` 中断；单个技能可 `disable` 或回退到已采用的兼容版本。恢复旧插件版本时先关闭面板，按[上一版本清单](../authoring/release.json)恢复入口与运行模块并重新加载。工作区保存格式不变，不迁移旧表单记忆。
