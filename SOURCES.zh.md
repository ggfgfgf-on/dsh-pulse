# Pulse · 网页标记、同窗记录、声音方向与独立校时

这些都是可选的只读核对。普通外观跟随和 `/pulse stop`、Esc 停止的行为不变。任一候选都不能代替操作许可。

## 网页示范如何在新布局找回候选

- 只匹配当前工作区、站点及页面路由。同站链接按唯一目的地提示；滚动区须有唯一元素标记，整页单列。翻动还要核对原起点。页面变化后重新取当前编号。
- 独立行或单元格须满足原有完整可见、单行可转填条件，并有唯一 `id` 或成对的 `data-pulse-id` 与 `data-pulse-instance`。有稳定行标记的 `td` 也可用唯一 `headers` 指向同表中不跨行列的 `th scope="col"`。只有列序时仍可按当前画面手选，不能跨布局推断。
- 技能内保存加盐的标记摘要和先后依赖。标记由网页提供，不证明业务身份。重用同一个标记的内容可能改变，须检查当前原文、目标和写入前读数。候选不替代断点、操作号或授权。

## 多个图形很像：先确认应用能提供同窗记录

1. 在 DSH 输入 `/pulse listen sources`。只有列在“可核对同窗场景”的来源才支持这一模式。普通网页、通用读表或有业务流水的接口不一定有此能力。
2. 输入 `/pulse uniform precise`，选择自己要观察的窗口并仅预览；拖框后分别用 `/pulse learn star view`、`/pulse learn leaf view` 保存外观，再用 `/pulse patterns` 查完整编号。
3. 输入下面的命令。把示意编号换成你的两个完整编号，把 `roster` 换成上一步列出的同窗来源。`star` 和 `leaf` 也要是该应用约定的记录别名，不能只按位置命名。

```text
/pulse follow scene star=star@完整校验码 leaf=leaf@完整校验码 records=roster pace=even seconds=4 when=star与leaf持续靠近后，star进入区域(460,250,630,750)并停留300毫秒
```

`records=` 放在所有对象之后、`pace` 和 `seconds` 之前。可以省略后面的节拍、秒数与条件。不给 `records` 时仅看外观。明确要求了记录但无法核对时，不降级为纯视觉。

多目标场景默认 6 秒，可显式指定 4–300 秒，超过 60 秒时每 30 秒保留一组帧数；这些统计不提供旧位置。

- 记录匹配：当前候选才可用于显示和计算关系。`pulse_follow` 的 `scene.records.current` 显示 `matched`，返回的是当前观察线索，不是永久身份。
- 数据缺失、重复、时效不足或遮挡：整组撤框并中断计时；恢复后必须重新积累。
- 实例、容器或代次改变，或来源失效：结束本轮。核对新对象后重新选择来源。观察中用 `/pulse stats` 查计数。来源注销会终止观察；60 秒内 `/pulse stats` 仍可查脱敏计数，不能取回位置或继续观察。
- `/pulse stop` 或 Esc 停止。切换来源时不沿用旧位置。没有可信应用记录时，仅凭相同像素不能识别替换。

## 双麦克风：限制可选解释路径

只在已知双麦顺序、间距和朝向的设备上使用。`/pulse listen mic pair=100 front=20` 为本会话开放一次输入来源，建议让模型读取 `pulse_sense sample` 的 `mode:"window"`，四个完整活动块至少需 64 ms；过短或静音会给出证据不足。间距范围 80–300 mm，`front` 为 10–45 度整数半角；角度换算成 16 kHz 下的离散延迟档，并非精密测角。

`audioHistory.front.status` 取值：`front`（与前向时差相容）、`off-axis`（侧向）、`mixed`（方向冲突）、`duplicated`（左右声道疑似相同）、`uncertain`（不能判定）或 `insufficient`（质量或样本不足）。这是整段历史观察，不识别说话人或具体词。双麦也无法仅按时差区分前后、同方向口令或所有反射。

默认不向模型发送原音。只有你在授权命令中另加 `native`，且采样也要求 `native:true`、当前模型有已注册音频路径，才可能交给解释器。若同时指定 `front`，仅前向证据相符且完整有效的音频段可以交给该路径；否则见 `interpretationWithheld`。方向判断不保证片段没有旁人声音，不改变本地语音停止、Esc 或手动停止。

不需要真实设备即可使用 `node experiments/sources.mjs` 查看两个合成例子。也可以让模型调用 `pulse_sense replay`，提供已授权的双声道 16 kHz 小端 PCM16 帧（`origin:"mic"`、`stereo:true`）与 `input.spacingMm`、`input.frontDegrees`，不允许从单路或系统混音推断前向。总请求仍限 200,000 字符。

## 受信应用适配器

由宿主注册 `ctx.get("pulseObservations").registerReader({name,scene:true,open})`。不能由页面、模型或自定义只读技能提供现场记录。主机在 `open({purpose:"scene",names,agent,workspace,signal})` 时绑定别名，必须返回下列内容：

- 常规 `binding:{instance,version,context}`、`read` 和 `motionOwner:{pid,birth,window}`，所有者必须和面板选定窗口严格相符。
- `sceneTargets` 与 `names` 顺序相同，每项包括 `name,key,instance,container,generation`。实例或容器替换后，即使内容改回相同也须更新代次。
- `sceneAt({source,origin,ordinal,stamp,through,challenge,signal})` 必须同步查询应用已发布的记录历史。返回同一来源及请求标识、时间区间、序号、`owner`、`binding`、`complete:true`、单调 `revision` 与 `items`。每项含 `key,instance,container,generation,box`；`box` 为客户区千分坐标 `[左,上,右,下]`。
- 时间戳使用宿主单调毫秒时钟，记录必须覆盖从采集到预览准备完成的区间，读回和发布时都须在 120 ms 内；不能把当前内容倒填成过去的证明。每个框只允许一个重叠匹配，交并比至少 0.45。解析失败、异步结果、重复记录或覆盖不足不会提供位置。

详见[实现](authoring/scene-records.js)及[专项测试](test/scene-records.test.js)。没有通用的 `roster` 接口；是否支持取决于应用。设备和应用记录都必须在目标环境再次验证。

## 独立校时：只读时间应答

在 `/pulse listen sources` 里找到“可独立校时”的名称后，输入 `/pulse listen clock 名称`。这个命令会撤销此前的一次性来源授权并立即执行，不需要普通应用数据授权。若要停止独立场景跟随，请用 `/pulse stop`。连续六个回包的标识、序号、来源代次、单调时钟与最长 80 ms 往返必须相符；单组异常立即停止。停止、切换观察来源、注销、工作区改变或到期后摘要不可用。

适配器在现有 `registerReader({name,open,probeClock})` 里另行提供 `probeClock({id,agent,workspace,signal})`。它从已经授权的时间通道返回且只返回 `{id,generation,sequence,stamp}`：原样回传本次随机编号；代次变更表示重新连接；来源序号为连续递增的安全正整数；`stamp` 为来源的单调毫秒。单组命令超时 1.8 秒。遵守 `signal`，不要在探针中打开业务内容。校时路径不会调用 `open`。可运行[隔离宿主试验](experiments/field/host-clock.mjs)查看例子。

可以指定 1–4 个不同名称；加 `seconds=3..30` 后循环测量，每组按 100 ppm 的时间漂移假设把各来源偏移区间投到同一宿主时刻。端间差用一端下界减另一端上界及相反组合。首尾时差区间相减、除以本机间隔得到平均相对漂移区间。诊断只使用最后一段连续观测，不修改其他授权的时钟。

默认的单组和连续全组策略仍适用。连续全组可在剩余预算内重新同步一次，要求全组都有完整新段。也可使用 `/pulse listen clock camera room seconds=10 resync=each`。来源名替换为当前列表里的名称；与 `seconds=3..30` 连用。

### 逐源连续诊断

- 每轮每端最多六次应答。同一批读数按共同的宿主单调时刻比较。目标轮距 850 ms，组间超过 1600 ms、单次往返超过 80 ms、响应超时、探针暂不可用、跳号或换代时仅清空受影响来源的末段。每端整个命令最多重取三次，第一次中断后等 1 轮，第二次等 2 轮，第三次等 4 轮。预算不随成功重置，时间不足不补时。
- 逐源模式把先前所有连续组的相容偏移范围按 100 ppm 假设投到当前时刻，再与新组求交。没有交集即断段。平均漂移用末段首尾两组独立区间作差后除以宿主间隔，不能把 100 ppm 假设写成实测误差。两端只取共同的连续末段，至少三组且首末间隔 ≥1.5 秒。
- 跳号、换代和恢复前保留本次命令中已见的序号及时间下界。结构不合法、编号错误、重复或倒退、旧代回流、注销、切换来源或工作区、取消，均不输出部分结果。跨注册周期不得自动重绑同名来源。
- 已打开的普通面板 `local:panel` 和收件箱 `local:inbox` 只向原会话和工作区提供时钟。它们复用各自的命令管道，返回进程计时器的单调毫秒；不打开窗口或设备，不接触输入、预览、待办数据和按钮核验。`local:` 是保留前缀，与普通适配器名称分开。

### 报告与保留

`/pulse listen clock-report` 不申请新授权或探针。`pulse_sense list` 返回可用名称 `clocks`、进行中计数 `clockProgress` 与最近的 `lastClockCheck`。汇总只在同会话同工作区保留至多 60 秒，不输出原始时刻、探针编号、来源代次或序号。

| 字段 | 含义 |
|---|---|
| `mode`、`finished`、`complete` | `group` 沿用原口径；`each` 独立重建。完成命令不意味着所有端可比。全部不足时 `complete:false`、`observations:[]`，只剩原因与统计。 |
| `sources`（逐源） | `ready` 连续、`recovered` 重建成功、`warming` 新段不足、`waiting` 进行中等待重取、`interrupted` 窗口结束尚未恢复、`exhausted` 重试用完。`interruptions` 按轮次记录原因与旧段组数。 |
| `observations` | `source` 减 `relativeTo`，`null` 指本机。逐源模式另列共同首末轮号、组数、跨度、区间宽度。`direction` 为 `faster`、`slower` 或 `unresolved`。未列出的端对不能推断为零。 |
| `probes`、`worstRoundTripMs` | 只计算可用末段中的应答及最长往返。逐源 `attempts` 含未通过的请求。 |

计时器起点不同会影响时差；不能把偏移量解释成音画延迟。进程间结果不能证明物理异机同步。不会设置系统时间、更新业务回执或替代下次授权。

## 关联原生按钮的独立业务回执

受信宿主在 `registerReader` 中显式设置 `verification:true, flowReceipt:true`，并实现原有 `open({purpose:"verify", agent, workspace, signal, flow})`。只有面板的「业务按钮」、清单末步「业务核验」和「查业务回执」发送 `flow`。普通 `verify api` 继续走原协议，不自动具备按钮能力。

- `flow.phase` 为 `prepare`、`confirm` 或 `resolve`。首次 `flow.operation` 为 null；之后为首次由应用产生的操作号。不得用“最近一笔”替代指定操作。
- 除原来的 `binding`、`verification`、`read` 和 `resolveOperation` 外，返回 `flowOrigin:{owner:{pid,birth,window},control,operation,link,state}`。`birth` 是 Windows 进程 UTC 启动 ticks 的十进制字符串，`window` 为 HWND 十进制字符串，`control` 是该窗口中唯一按钮的 AutomationId。`link` 为由应用绑定原意图和按钮的稳定标记。
- `prepare`、`confirm` 均要求 `state:"prepared"`，应用确认该操作尚未派发，且两个原值读数与原意图一致。`resolve` 必须按原操作返回 `state:"recorded"` 和原 `flowOrigin` 身份；不得换为当前重开的窗口。以上接口均只读，只有用户确认后的原生按钮处理器实际执行业务。应用须保证原计划和按钮操作的原子校验及幂等。
- 仅限单项原生意图；远端须提供有序 `streamId`。已有独立核验的先读、按本次 challenge 查流水、再读、代次、时效和版本要求全部适用。查询不可以替换新实例或升级持有代次。没有能力时不要启用此标记。
- 面板保存的关联摘要绑定会话、工作区、受信来源、窗口、控件、原意图及业务实例。操作号须在相同来源名下唯一。站点或模型不能注册来源，也不能从工具调用发起按钮派发。

## 本机待办收件箱 `local-inbox`

`/pulse inbox` 由当前会话显式启动另一个原生进程。窗口连接后核对启动进程、窗口及登记按钮标识；当前工作区和会话形成单独的存储范围。`pulse_sense list` 的 `structured.localInbox` 区分已注册、运行条件和当前窗口状态。`flowReceipts` 只列当前可选的来源；未打开收件箱时不参与待派发来源选择。此内部来源只向连续任务开放，不通过 `listen api` 暴露个人待办。

预演不登记。准备与确认都读取当前操作号、填写内容摘要并查询本地库；确认窗口从原生字段独立取回五项内容，比对一致后显示。只有用户明确确认，才可在登记前预留该操作号；预留本身不会创建任务。原生按钮处理器要求同一放行、对应操作号和派发记录，再把任务和登记事件写入同一事务。没有写入回执的 UI 调用不得补认成功。

宿主使用独立的只读 SQLite 连接。首次读取任务表、中间按本次查询号读取登记流水、再读任务表。原意图、数据库实例、持有代次、登记状态、版本、变化次数和密文内容摘要均须相符。业务结论限于本机是否登记；办结是另一项独立动作。若收件箱意外退出，不能凭离线判定拒绝。原会话重开取得独占写入锁后才能撤销未提交的遗留预留。

## 同色多目标的可选 UIA 标记核对

仅 `/pulse follow tracks … recover uia` 走这条路径。使用已有的 `dsh.records:v1:版本:数量` 根标记，直接子控件的帮助文本为 `dsh.record:键`。版本和数量是正整数，最多 48 个标记；直接子控件总数最多 96。键是 1–64 位英文字母、数字、点、下划线或连字符。窗口版本、记录键集合和对应运行时对象在一轮中保持稳定。

采集前后分别读取可见、已启用的同进程非密码记录框。首帧须全部匹配。已标记子项暂不可见时仍须保留其原记录和运行时标识；消失或复用会使这一轮失去稳定依据。对应关系不唯一、外观不符或标记位置不支持当前区域时不报位置。恢复只算新候选段。

该方式不需要 `registerReader`，与 `follow scene … records=来源名` 的应用记录接口分开。不能将单一程序自己提供的 UIA 标记当作系统级身份认证或提交凭据。
