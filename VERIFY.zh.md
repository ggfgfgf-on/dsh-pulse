# 核对上一次操作

## 0.9.1 窗口与效果回读

`node --test test/verified-tap.test.js` 使用虚拟接收器比较仅悬停、未生效、已生效、目标移动、弹窗及图龄不足。`npm run verify:window` 使用单独创建的 Windows 接收窗，需该夹具取得前台，验证直点与独立移动两条路径、接收端 down/up 和累计授权。该项会使用真实鼠标，仅在本机明确启动。测试不依赖游戏、外部脚本或远程模型。

## 0.9.0 持续执行验收

- `node --test test/task-session.test.js test/page-lifecycle.test.js`：会话隔离、未决锁、撤销、确认、异步候选、原生页面、增量重建、审批与过期。
- `npm run verify:session`：隔离 Edge 复用一个来源，两次审批共四次动作，验证局部图与实际控件最终状态。无外部模型调用。
- 在 DSH 输入 `/pulse version` 和 `/pulse efficiency`，查询 `pulse_program sdk`；新会话确认 `pulse-continuous` 可发现。统计无样本时不应报收益。
- 另用同一任务比较批间空档、错误和端到端耗时。示例采用本地候选，不代表已验证在线模型的异步提速。

本地程序：按 `attempt` 查 `pulse_program status`。`pending` 表示存在未决输入或丢失回报。`seen` 只是指定的反馈出现，`complete` 只表示程序走完，`review:confirmed` 是用户判断，三者均不等于独立业务回执。停止或失联后先核对上次，不能重发。

核验只读。它不会点击、写入、补发请求，也不会把人工选择当作执行许可。输入 `/pulse verify` 查看当前环境已注册的来源。有受控浏览器接口时，不注册应用适配器也能核对带标识的网页。

## 只看当前网页

在 DSH 的受控浏览器打开你准备检查的页面。例：目标是 `<button data-pulse-id="task1" data-pulse-instance="batch7" data-pulse-state="Ready">…</button>`，输入：

```text
/pulse verify dom task1 batch7 button Ready
```

四个参数依次为记录键、对象实例、角色、预期状态。键和实例由应用给出，角色取 `role` 或标签名，状态须有 `data-pulse-state`。只填短标识，不要输入文档内容。仅检查可见元素，元素中心点被其他对象遮挡、出现多个匹配、实例换代、页面变更、截断或读取失效都会停止核验。两次网页读数相同只能说明当前值，不能证明是谁操作的。普通网页没有这些标识时，不按相似文案猜测。

## 对照业务记录

支持该能力的宿主适配器会在 `/pulse verify` 中列出。假设名称为 `orders`：

- `/pulse verify api orders`：读取这次操作的当前记录，按操作号查独立业务回执，再复读。
- `/pulse verify api orders dom`：同时核对受控网页和应用记录。需要已打开目标网页，并由适配器指定网页来源。没有配置网页来源时，可去掉 `dom` 只核对应用。
- `/pulse verify api orders ordered`：要求远端顺序证据。若来源不支持，停止核验，不读取记录或查询回执。与网页交叉核对时写 `api orders dom ordered`。
- `/pulse stop`：撤销当前核验和待处理选择。不能撤销已经交给其他程序的写入。

只有操作、持有代次、对象、前后状态、变动次数及版本相符才报告已生效。明确拒绝、处理中、没有结果分别报告。会话和来源一旦失效，重新核对。时效按最早证据计算，达到 350 ms 不再采用；全程最多 2.5 秒。

## 一次核对多个应用步骤（开发版）

当应用为同一批次的每一步分别注册了核验来源时，可在聊天框输入 `/pulse verify batch orders,ledger`。按批次顺序列出 2–4 个不同的来源，不加空格。先用 `/pulse verify` 看可用名称。只核验已发生的操作，不替应用执行、重试或回滚。

- 每个来源的 `verification` 和独立 `resolveOperation` 回执均须带 `batch:{id:"run1",index:1,size:2}`，`index` 从 1 起按步骤递增，`size` 等于本次来源数。批次号必须由业务端提供，各步骤的操作号和绑定目标必须分别唯一。
- 远端来源须声明 `streamId` 并提供有序证据。共享同一个服务时钟的步骤沿用相同序号链和校准区间；不同时间域不能共用流标识。所有来源合计最多 2.5 秒，完成时最早证据仍须小于 350 ms。
- 任一步没有独立生效回执，就停止后续读回，不按现值采用、不显示选择码。前一步可能已经生效，请核对原流水，不要重新提交。逐项核验不能证明跨应用原子性或各步实际发生的时间顺序。

## 核验中断后怎么办？

例如 `[verify:clock-stale] 来源时钟校准区间不一致，请重新同步。` 表示证据不能一起使用。它没有判断原操作成败。先看中文原因和建议，不要重复提交。

| 原因码 | 触发条件 | 建议 |
|---|---|---|
| `clock-stale` | 时钟校准、采样时段、证据年龄或跨轮偏移不相容 | 核对时钟；重新发起一次只读核验。 |
| `ordered-evidence` | 顺序能力缺失、服务换代、序号或请求标识异常 | 检查来源是否支持 ordered，确认服务代次后重新核验。 |
| `receipt-mismatch` | 操作、持有代次、状态、版本、变更次数或复读冲突 | 按原操作查看独立业务流水，不按当前值补发。 |
| `binding-mismatch` | 记录不唯一、对象或工作区改变、只读窗口未能证明稳定 | 重新核对工作区、应用、对象和可见范围。 |
| `source-revoked` | 适配器在绑定或读回期间被撤销 | 恢复来源，重新绑定；旧选择不可复用。 |
| `deadline` | 本次核验达到 2.5 秒时限 | 查原请求的处理情况；超时不等于操作失败。 |
| `cancelled` | 用户或会话取消，或被后一次核验取代 | 结束等待，若要查原结果请重新核验。 |
| `verification-unavailable` | 缺少可用接口、读取异常或结果格式无法采用 | 检查适配器和服务可用性，保留未决。 |

只有已进入核验流程的错误带这个前缀。命令拼写、过期或误填的选择码在进入核验前处理。业务明确拒绝、处理中、未决和待选择都是正常核验结果，不应按错误分支处理。

需要让主模型帮忙排查时，`pulse_sense` 的 `list` 返回 `lastVerificationFailure`，值为 `null` 或 `{code, stage}`。`stage` 可取 `bind`（绑定）、`open-window`（打开只读窗口）、`first-read`、`second-read`（两次读回）、`web-before`、`web-after`（网页交叉复读）、`receipt`（取得或核对回执）、`seal`（关窗复核）、`decision`（结算）。只展示同一会话、同一工作区最近 60 秒的固定分类，不含原始应用数据。下一次有效核验、切换至其他读取来源或 `/pulse stop` 会清空诊断。停止时在途命令可返回 `cancelled`，不会重新填入已清空的诊断。此工具不能启动核验或代人选择。

如果没有归属证明、适配器已确认不会再有旧写入，且普通赋值已达到目标，才会显示一次性选择。30 秒内照提示输入 `/pulse verify adopt 选择码` 复读并采用现状，或者 `/pulse verify decline 选择码` 放弃。采用后可在 60 秒内用同一条核验命令比对一次基准，只在本会话内存保留摘要，不保存原值。原操作仍未获证明。旧选择不可重用，输错选择码不会撤销另一份仍有效的选择；累加业务不能靠采纳现值确认。

## 给应用适配器开发者

仅由受信的宿主代码使用 `ctx.get("pulseObservations").registerReader({name, verification:true, open})`。模型、页面和用户输入不能自行提供回执。以下为接口约定，Pulse 没有与特定商业软件绑定。

- `open({agent,workspace,purpose,signal})` 在 `purpose === "verify"` 时，从应用本身选取当前会话内的待核操作，返回 `{binding, verification, read, resolveOperation}`。每次核验重新绑定；不得把历史缓存当作当前读数。
- `binding` 是 `{instance,version,context}`。`verification` 包括下例中的 `intent` 字段和时钟类型。记录键、角色、实例、状态与操作号只用 1–80 位字母、数字、下划线、点、冒号或短横线，记录键不能以 `local:` 开头。不要让这些标识包含私人数据。
- `read({text:false,signal})` 从现场取得 `{binding,owner,revision,items:[{key,instance,role,state}],truncated:false}`。`resolveOperation({challenge,signal})` 必须从独立业务流水读取对应记录，原样回送本次查询的随机标识，不可用当前显示值合成成功回执。两者都要遵守取消信号。

```js
const intent = {
  operation:"op17", target:{key:"task1",instance:"batch7",role:"button"},
  kind:"set", before:"Draft", wanted:"Ready", initialRevision:6, epoch:2
}
const verification = {...intent, clock:"local", origin:"https://example.invalid"}
// resolveOperation 的单次返回结构示例；binding 和 challenge 来自本次绑定与查询。
const receipt = {...intent, binding, challenge, owner:2, revision:7,
  observed:"Ready", changes:1, state:"applied"}
```

`kind` 为 `set` 或 `increment`。支持单次、单记录、版本每次变更加一的操作。`epoch` 是意图原持有代次，`owner` 是业务端**当前**持有代次。`applied` 须为一次变化，`refused` 须为零次且原内容和版本都不变。`pending`、`unknown`、`settled` 的 `changes` 填 `null`；`settled` 仅限业务端已确认没有在途修改、但缺少能归属到原操作的回执。无法确认时返回 `unknown`。

远端使用 `clock:"remote"`，应用读数和独立回执都须带 `clock:{sentMs,receivedMs,remoteMs,sampleMs}`。前两项是宿主在**本次**请求内用 `performance.now()` 取得的单调毫秒时刻；后两项是同一远端时钟内的应答和采样时刻。往返不确定性上限 80 ms；同轮三次应答须存在共同的时钟偏移区间。此检查限制可用年龄，不验证适配器本身的真实性。

启用 `dom` 交叉核对时，`origin` 必须是预先配置的完整 HTTP(S) 来源。网页根元素 `data-pulse-source`、`data-pulse-version`、`data-pulse-context` 分别对应 `binding.instance`、`version`、`context`，`data-pulse-revision` 与当前记录修订号一致。需显式提供记录键、实例及状态。应用和页面即使相符也不能代替业务流水。

## 可选：核对远端响应顺序

当适配器能从同一可信服务取得连续的回答时，在 `verification` 中同时声明 `clock:"remote"` 和 `streamId`。这个短标识由服务在进程启动或时间域重建时更新，不能填固定的主机地址。普通命令会自动采用此检查；需要禁止降级时，在命令最后加 `ordered`。

1. 应用的两次 `read` 和中间的 `resolveOperation` 各收到不同的 `challenge`。服务必须在这次请求期间重新读取，并在三次响应的顶层分别返回 `evidence:{streamId,sequence,challenge}`。回执原有顶层 `challenge` 也必须保留。
2. `sequence` 是服务为本时间域产生的严格递增、安全非负整数。三次响应不得复用，序号允许跳跃。采样必须发生在本次请求发出后，且不得早于上一份应答；三次时钟仍须共同满足原有校准区间、80 ms 往返上限和 350 ms 证据时效。
3. 选择采用当前值、或之后一次比对基准时，也必须在同一来源代次内使用更新的序号。服务重启、换持有者或工作区变化时请从头核对。超时或断连不表示原操作失败，核验不会补发。

4. 从生成选择到采用、再到下一次同上下文基准比较，继续使用上轮可行的偏移区间，向两边各留出 2 ms 加间隔每秒 0.1 ms（100 ppm）。本轮仍要求三个时钟区间有共同交集。序号虽递增但区间不相容时按 `clock-stale` 停止，旧选择已消耗。同步完成后可独立从头核验。此容差是保守的工程设定，不能证明跨设备时钟精度。

旧适配器未声明 `streamId` 时沿用原检查，不提供这层顺序保证。不能只在客户端给旧记录重新编号。该约定不验证服务真实性，也不授予写入权。

## 可选：本地只读窗口

适配器在 `open` 的返回值中可额外提供 `openReadWindow({signal})`，仅用于 `clock:"local"` 核验。适用于能稳定读取同一记录且能检查来源是否在期间变化的适配器。原有 `read` 仍须实现；未提供这个接口时或使用远端时钟时仍逐次调用原路径。它不是用户侧的文件打开命令。

```js
// 示例契约。下列方法由宿主受信代码实现。
async function openReadWindow({signal}) {
  const view = await openProtectedReadOnlyView(signal)
  return {
    read: ({signal}) => view.readCurrentSnapshot(signal),
    close: () => view.validateAndRelease()
  }
}
```

- 每轮最多打开一次。两次 `read` 都必须重新读取当前记录，不得复用第一份结果。中间照常由 `resolveOperation` 独立查询。适配器必须能验证整个读取区间无变动，例如使用只读保护或可靠的单调版本。
- `close()` 无论成功、取消、超时或来源被撤销都须释放资源。正常完成时还必须返回 `{binding,owner,revision,unchanged:true}`。无法证明未变、记录或代次不符、关闭失败都不能确认。即便已收到取消信号也要清理；打开中途失败由适配器负责释放。
- 350 ms 从打开前算起，包括再次读取、核对关闭和最终工作区检查。不会跳过回执、降低时效要求或替普通文档推断操作归属。Office 只在隔离试验中通过测试适配器接入，不自动访问本机文件。

[返回使用说明](GUIDE.zh.md) · [许可协议](LICENSE)

## Beta 142

环境接口以读数、建议、内存核对和真实业务结果分开记录。检查目标单位、范围、守卫依赖、预测越界、剩余步数和读数预算；未连接来源的 `environmentPlan` 不代表现场观测。`environmentCompare` 的结果不证明因果；`simulationVerified` 不表示设备执行。参见[环境说明](MULTIMODAL.zh.md)。

## Beta 141

固定区域直供要同时保留原尺寸、审核矩形、原始建议坐标及实际取图大小。不同视口、局部和全幅读数分开报告。

`transfer.freshness.notAccepted` 对应收到重取请求后未形成有效新帧的情况，包括被取消、再次迟到或未获工作进程确认。连续采集的 `budgetBypass` 是剩余时间不足以开始预取，`lateByBudget` 是来源回包已超过实际预算。两者都不增加有效帧数。

外部逐图重取同时受原生下一采样间隔剩余时间、原始会话和当前请求期限限制。`transfer.freshness.budgetStops` 计入没有足够时间再取一张的情况。窗口 `capture:auto` 会为普通截图保留最近耗时及波动余量；`metrics.source.capture.budgetCuts` 记录收短等待，`budgetFallbacks` 记录直接回普通截图。显式 `graphics` 仍要求图形来源可用。

`signals` 的单目标跟踪新增 `tracking.unlocked` 及 `searchMs`、`maxSearchMs`。`maxSearchMs` 含尚未结束的搜索时间，不能当作已成功重获所用时间。正式验收仍需独立标注和实测。

`framing.nearbyRefreshes` 只统计已在原授权范围内看到另一候选会落入下一局部区域、因此继续全区复查的次数。它不是命中率，也不证明身份未变。

声音与画面交替更新时，每个通道都须比上个已接受样本更新。时钟倒退或失配打断连续性，不把前一轮旧样本重算作新证据。识别回调如果能确定整句音频早于当前语句起点，不能取消或修改正在处理的新语句；明确停止指令仍优先。

## Beta 140 修订 5

`transfer.freshness` 分别列出迟到丢弃、重取后接收、连续失效及峰值等待。已发送的回执另处理，重取不增加派发数。快速全幅 `pngStats` 的 `cutoffs` 统计超预算中止的专用预取，`lateDecodeAvoided` 为返回时已经超时而免解码的帧。仍需等待原发起的取图完成或取消；不把丢帧当成加速。原生跟踪单区 20×20 至 640×400 像素。

## Beta 140 的复查边界

修订 3：`chain.stages[].conditionObserved` 表示程序列出的视觉条件通过；`visual` 和 `allVisual` 在只有动作回声或返回入口时不再通过。没有独立终态的有输入程序可以正常结束，`programComplete:true` 同时 `needsResultCheck:true`。动作后的读数不代表业务流水。

`framing.edgeCandidates` 仅指单目标只读模式下在原授权区域内找到的近邻候选。必须通过多次新图复核，按新段计，不推断身份连续。没有候选或有歧义就保持失锁。`skipReplacements` 为本来可取下一帧但因高波动且仍有可用图而退让的次数。

- 同一工作簿交接可由应用适配器 `reconcile({signal})` 在同一读事务内比较流水、所有者、两张来源表和完整目标快照。`observedPrefix` 仅表示已应用前缀一致；`currentValuesVerified` 还需要完整的原操作流水。只返回问题类型、计数和状态；数据库适配器必须使用约定的同一连接及只读读取器。
- 只有回到原入口时，`entryOnly` 和 `back-at-entry` 提示另读独立结果。跨段 `program.hold` 分开表示原号、双来源、文件和回执问题。`timing.receipt`、`timing.file` 是已发原号到观察到结论的耗时，不代表申请授权、模型或设备本身的时延。
- `tracking.directionHold` 表明暂缓按速度外推，`framing.edgePreventions` 记录目标靠近边界时主动改用原授权全图的次数。计数与身份准确率分列。

## 现场复核补充（Beta 120）

- `BusinessJournal.adapter(job).inspectReceipts({signal})` 供应用方在既有绑定上只读查询。它在同一数据库快照按原计划逐项核对签名、尝试顺序和状态。`unknown` 代表缺记录，`queued` 代表待处理，`refused` 不能自动补发。`allReceipted` 仅表示逐项有生效流水；仍需独立复查当前数据。不会写入或返回原始业务值。
- `transport.byPayload` 和 `transfer.byPayload` 以 ≤64 KiB、≤256 KiB 和更大三档报告单次取图或供图往返的分布。来源未提供耗时的样本不补零。`stream.shared` 为实际拷贝共享像素次数，`copySkipped` 是新图与上次等字节，直接使用私有已解码像素的次数。两者分列。
- `signals` 内的 `tracking` 记录当前及最长锁定时长和重获耗时；`searching` 表示尚未重获。`framing.localRejects` 与 `fullHolds` 说明局部观察被弃用的原因与补看范围。不同场景下不能将这些数值当成身份准确率。

## 版本验收记录（单独运行）

Beta 26 检查 `metrics.mission` 的分支选择、重找和终态及 `metrics.link` 的多证据时间与差异。历史失败不当作成功，未派发、已发未决、核实的画面反馈和独立业务回执要分列。

Beta 20 分开核实 `transport.stream.shared/overwritten`、`multiSpans/regionsSent`、`earlyReceipts`、`metrics.source.direct` 和 `report.environment`。共享帧采用数不是零拷贝证明，订阅不代表显示硬件帧率。

Beta 16 分开记录 `metrics.link`、`metrics.recovery`、跟踪暂失/交叉/抖动、`cadence` 以及来源和当前段的计时。区分：找到目标、未发先重看、已派发、看见反馈和业务回执。只读重找超时不能算命中。页面交接不得替代真实跨应用验证。

Beta 15 记录 `stream.reviews`、`spans`、`savedBytes`、`parseSaved` 和 `metrics.observations`。有效新图才能计入；节省管道传输不代表桌面采集提速。区分新观察、完整独立复看和双帧中心点击。

Beta 14 按 `stageBudget` 区分可用时间、输入次数、无进度停发和显式滚动淘汰。原生与浏览器耗时表中的 `n` 是全部样本数，`max` 是全程最大值；出现 `recent` 时分位只覆盖最近这些样本（最多 4096）。跨门槛任务应同时记录程序预算和实际观察帧数、步骤、反馈及停机原因。预检通过不等于实际使用全部时间或派发所有动作。

Beta 13 将 `transport.pipeline`（开始、采用、用于复看、丢弃、退让、重叠时间）、`paired`、`observationAgeMs`、`reviewAgeMs` 与 `report.metrics.focus` 分列。`pixelsAvoided` 只计避免重算的边缘像素，仍需比较像素和消歧。双帧复核不计入独立取图次数。先用同一程序、相同范围比较原生与页面，再单列更改等待条件的探索结果；保留中止与未决，区分画面、输入派发和业务回执。

Beta 12 单列 `transport.stream` 的消费、丢弃、原始帧、回退及帧龄，`report.metrics` 的采集来源、分支次数、控制步长及节流数据。`outcome` 记录画面目标，`proof` 的额外读数不等同于独立业务回执。`timeline` 是最多 24 条历史边沿。受信浏览器通道、DSH 逐帧工具、WGC 实机帧和语音设备的结果不可互换；应用音量与画面接近不证明因果。

Beta 7 使用同一版本的原生进程、同一调用方和取图区、同一程序与时限分别记录：页面从图片返回到投递的开销、`liveCaptureMs` / `confirmCaptureMs`、复看像素面积、`decisionUs`（程序采样后的判断，微秒）、`reviewMs`（进入派发至输入标记，含动作前复看）、`deliveryMs`（标记到提供方返回，逐帧建议模式含等待下一张外部图）。`feedbackMs` 包含派发及观察指定变化，不能再与 `deliveryMs` 相加。`sameFrames` 是相邻程序帧共享像素次数，`cachedProbes` 是跳过的纯像素探针次数。回传 `transfer` 仅在外部供图完成时提供，`workerMs` 还包含程序要求的等待时间。冷编译与热运行、网站得分与原生阶段计时、操作系统真实窗口须分开比较。

Beta 6 分开记录调用方供图、浏览器来源、实机窗口。`transport.frames` 含标定、采样、派发前复看；`report.frames` 只计程序采样。`bytes` 是 PNG 总量，`wireBytes` 只计送到运行器的 PNG 有效载荷，不含协议头。`identical` 只跳过与前一张逐字节相同且同段的解码。`warm` 指复用同一编译任务或产物，每次运行都有新进程。`readyToInputMs` 仅从最后一次复看截图返回算到向提供方发出调用，不含截屏、注入或反馈。`pending` 时先核对原操作。设备调度、窗口键消息、停发延迟、跨窗口身份和语音必须单独实测。

Beta 4 的 `report.metrics` 按段分别给出 `acquireMs`、`decisionMs`、`feedbackMs` 和 `gapMs`（样本数、P50、P95、P99、最大值）。`feedbackMs` 从本段动作标记到指定信号被观察到，含等待稳定；`decisionMs` 是该帧探针和规则核查，不含完整输入。`cpuMs` 是本机进程的 CPU 时间差，`peakSampledMiB` 仅为采样峰值。供图模式包含传输等待，`applied` 为自报，不计作实机正确回执。

Beta 3 的跨段报告按同一 `attempt` 累计 `sent` 和 `seen`；`history` 是已结束段，`stage` 是当前或末段。`finish`、信号、模板候选和原生预检都不产生独立业务回执。另核对原应用的效果、切换窗口身份、停止后的实际派发、旧图失效和未决项。

网站纯画面测量须区分网页屏显、取图、图像解码、原生计算、鼠标注入和应用反馈。只使用截图定位时不得读取网页结构或内部变量。没有最终可见回执不能只凭点击数判成功。使用独立适配器时单列其结果，不替代完整插件、设备、长测或实际业务回执验收。

`audit` 默认连续核对当前完整界面条件；`files` 单列本次原文件对照，`applied` 单列业务号对应的已生效步骤，`missing` 列出尚无该证据的步骤。`unknown`、`unchanged` 和 `replaced` 均不能当作文件写入成功。独立对照时须另查内容、业务标识和未授权字段。

带 `source` 的 `audit` 需要最新 `observe`、原桌面总目标和另授的结构与文字条件。一个来源号只消耗一次，所有轮次共享最长 3 秒的观察窗口。每轮分别双读、核对身份、否决条件、版本和时间重叠，不能合并不同轮次的局部命中。`stable` 只表示所列条件连续成立。`textCheck:appeared` 只表示本机指定的 UTF-8 原文或 Office 存储文字从无到有，不能单独计为写入正确。

`metrics` 中 `scoutVisits` 与 `scoutFinds` 分别计已核对的向前探路和其后看见目标的次数，不含返回；`forecasts` 只计真正作出预测且取得可比较反馈的次数。`pairedAudits`、`inconclusiveAudits` 计已经产出报告的核验；超时或被撤销的调用要另记，不能当作通过。`question`、`survey`、`audit` 分别统计问答、目录和成组复读的耗时。原始评测仍需记录无法回答、选错对象与未完成的任务。

Beta 50：读 `report.environment.relations` 时，`joint`、`peakJoint`、`breaks` 表示当前连续共同确认数、峰值与中断次数。`signals` 中的 `longGaps` 只计跟踪已建立且没有先前缺帧时遇到的长间隔。连续性窗口受 `gap` 约束，使用两倍当前节拍并限于 180–480 ms。浏览器 `pipeline.suspensions` 为暂停预取次数，`deferrals` 为因此跳过的预约，`recoveries` 为连续两次按需读取足够快后恢复的次数。配对报告要标明顺序，不能用最大值替代总体 P95。

Beta 45：`transport.inputTail` 保留最近 12 次输入的阶段和本段序号；`firstAgeMs` 从首张证据图的采集开始算到输入调用，`lastAgeMs` 从末张算起。`betweenMs` 是首张交付至复核图开始间隔。`deliveryMs` 仅在输入方回传匹配原号后写入。原生 `metrics.responses` 每段只保存最近 12 条有反馈记录，用本段 `serial` 对照。`firstMatchMs` 从标记尝试到最终连续匹配区间起点，`stableMs` 为此后等待时间，二者相加为 `feedbackMs`。建议不等于派发，缺失回执请查原号。

`transfer.nextImageMs` 不含首图和声明派发后的图，`afterSuggestionMs` 包括调用方核对、操作和下一张图的耗时。局部与全幅必须标明实际采集方式、尺寸和裁剪开销。`scheduled` 为短图延迟预取预约数，`dueReads` 为到达预约时间的次数，实际读图仍看 `started`。

## 正式版验收范围

[0.8.0 发布说明](RELEASES.zh.md#080-实测与边界)记录本次验证范围。以下为独立诊断工具的严格检查口径。未测项不计为通过。

在 Windows 包目录运行 `node --test test/sdk.test.js test/action-window.test.js test/page-lifecycle.test.js test/story-overview.test.js test/story.test.js`。SDK 测试包含永不返回的驱动、迟到回包、跨绑定核对、暂停与撤权、独立读回超时及矛盾反馈。分镜测试使用固定指纹序列，分别检查 1、2、3 帧提示、缓慢渐变、端点、分页和编码副本清理。

### 0.8.0 反馈与连续执行复验

在离线包根目录执行：

```powershell
npm run verify:sdk
node --test test/sdk.test.js test/view-bank.test.js test/visual-tracks.test.js test/program-experience.test.js test/follow-review.test.js
python -I -B test/follow-semantic.py -v
```

SDK 示例在本机隔离页执行一次程序、三次输入、三次新图确认，最后用另一种程序检查终态。用于确认运行方式和回执计数，不用一次页面耗时推算其他应用体验。测试另含：进展停止不重发、原有单步统计、丢帧与多候选、跨工作区不复用、本地已恢复时取消复核。

[现场记录与局限](RELEASES.zh.md#080-实测与边界)将独立关卡、真实网站、游戏首战、历史回放和稳定运行分开列出。游戏和线上服务的原始画面未包含在发行包中。

### 0.7.0 协作复跑

在安装包根目录用 Node、Python、NumPy 和 OpenCV 运行。最后三条命令复用[下节](#060-跟随复跑)按清单生成的 `crops.npy`；不读取桌面或发模型请求。

```powershell
node --test test/follow-review.test.js
python -I -B test/follow-semantic.py -v
python -I -B test/follow-loss.py -v
python -I -B experiments/research/compare-review.py ./crops.npy --delay-frames 3
python -I -B experiments/research/compare-review.py ./crops.npy --delay-frames 10
python -I -B experiments/research/compare-review.py ./crops.npy --delay-frames 20
```

[对照程序](experiments/research/compare-review.py)按固定顺序生成画面，读取[已记录的模型选择](experiments/research/review-fixture.json)。用同一组选择改变返回帧，比较真实本地算法、等待选择后再核验、边跟随边核验三种方式。只考察选择给定后能否及时找回，不能代替实时模型或端到端验收。依赖版本不一致造成像素校验失败时，请先检查裁片和环境，不要把此结果当成原回放。

会话测试使用模拟宿主，覆盖无传图能力、主模型切换、旧结果、同窗授权失效、重试与技能版本变更。Python 测试覆盖答复后目标移动、重复对象、切场、过期和初始外观回退。历史桌面实录没有打进发行包；[历史数字](RELEASES.zh.md#070-实测与边界)与公开裁片回放分别计分。

### 0.6.0 跟随复跑

实拍验证器的独立检查需要 PyTorch、NumPy、OpenCV。首次主动用 `--download` 访问 Open Images 的公开 S3 桶，按[署名清单](experiments/research/real-objects.json)校验并缓存对象裁片。使用本地已有缓存时省略 `--download`。运行正常跟随不会下载照片。

```powershell
python -I -B experiments/research/verify-real.py ./crops.npy --download
python -I -B experiments/research/train-verifier.py ./crops.npy ./retrained.json
python -I -B test/follow-loss.py
node --test test/live-follow.test.js
python -I -B test/follow-transfer.py ./vot-data cat1
python -I -B test/follow-transfer.py ./vot-data nissan
```

`follow-transfer.py` 使用 [VOT-LT 官方目录](https://data.votchallenge.net/vot2018/longterm/description.json)对应的本地归档。按 `<序列名>-frames.zip`、`<序列名>-labels.zip` 命名，两份都检查 SHA-256。只取首帧标注初始化，其余标签在观测结束后读取。cat1 输入缩至 480×270，nissan 首框高度较小，居中补到 22 像素；计分仍用原标注。下方 carchase 程序新增 `renewedAt`（成功续期原帧号），`renewals`、`rejected` 为历史计数。

时段测试使用模拟时间跨越第 3,600 帧，检查失效绑定、停止和历史上限；另以真实 Python 子进程启动全天参数后立即停止。没有执行 24 小时实跑。

### 0.5.0 跟随复跑

运行 `python -I -B test/follow-substitutions.py` 检查程序生成的替换片段。可将旧版解压后的 `dsh-pulse` 目录作为唯一附加参数，使用同一批片段重放旧版。`accepted` 指重现后至少出现一次候选的组数，`visible` 为给框总帧数；每组 18 次后续观测。

先运行下方跟踪复跑程序。若要单独复核训练与量化推理，还需本地 PyTorch；检查脚本使用 CPU，不需要用户图像。新训练产物须写入不存在的文件，不能覆盖随包模型。训练设备和库版本可能影响最终参数。

```powershell
python -I -B experiments/research/check-appearance.py
python -I -B experiments/research/train-appearance.py ./appearance-retrained.json
```

本次检查比较同一份量化权重在 CPU 推理与 PyTorch 参考运算的 64 维输出，最大绝对误差须小于 0.00002。留出测试与缺席误接收见[模型说明](MODELS.zh.md#050-实例外观编码器)。

### 0.4.0 跟随复跑

复测使用 OpenCV 4.10.0，支持 SIFT。几何分支不可用时其旋转用例会跳过，复测应报告该差异。`lastHit` 是本次取样最后命中的原帧编号，`firstReturnHits` 每项为从 1 开始的重现段序号和该段首次命中的原帧编号。12 Hz 与全帧模式的空档不同，段号不能互相替代。

### 0.3.5 跟随复跑

安装 NumPy 和 OpenCV 的 Python 环境中，运行 `python -I -B test/follow-loss.py`。仅使用合成动态贴片，检查长时隐藏、替身、同貌、窗口尺寸和时钟中断。安装包中另有 `test/follow-replay.py`，接受本地目录内的 `color.zip` 与 `annotation.zip`，只读，先完成观察再打开标注。第三方素材不随包提供，来源及条款见 [VOT-LT 2018](https://www.votchallenge.net/vot2018/dataset.html) 的 [carchase 数据清单](https://data.votchallenge.net/vot2018/longterm/description.json)。

```powershell
python -I -B test/follow-replay.py <数据目录> --hz 30
python -I -B test/follow-replay.py <数据目录> --hz 12
```

30 Hz 是整段离线算法对照，不代表单次授权时长；12 Hz 模拟普通 60 秒、长时 300 秒的取样机会，不含真实窗口取图、重编码与调度。各自以抽样时的有框机会为分母；停止后仍计漏报。每次重现只统计下一次空档之前的首次命中。受控回归另见 `node --test test/observation-binding.test.js test/live-follow.test.js test/clock-probe.test.js test/environment-planning.test.js`。

### 历史计时口径

`page-lifecycle` 用正式解释器与生成的像素帧验证暂停后的独立终态、未决页面的别名阻断、另一页面继续及原操作查询。`sdk` 注入长按后 6 ms 的拒绝、缺证、回执错号、延迟投递、错时长、取消和挂起预取。`story-overview` 另测 1024×576 位图上 4、8、12、16、20 像素见方的金色提示；每种取 64 个位置，前后为静态深灰，提示仅出现一帧。逐项检查实际编码、区域提示、短分镜和长分镜是否保留。该对照不能说明任意窗口或动背景的检出率。

按压测试让驱动在收到松开后才答复按下，覆盖零时长、短按和超过旧超时上限的长按。另测不答复、答复错误、明确未派发和拒绝松开。Windows 解释器用受控延迟验证从派发时计时；真实窗口和 Edge 接收端的实测口径见本版发布说明。

分镜只在已采集内容中选取。自动间隔实验的候选窗口 CPU 对照，固定、auto、auto-rgb 的共同命中分别为 46/87、41/87、40/87，见[实验记录](experiments/auto-sampler/README.md)。因此没有用降低取图频率来换取更少画格。录屏对照用同一解码过程把 30 fps 窗口历史缩至 1024×640，按原生指纹和相同预算比较；原始录屏不随包分发。

正式资料的 `field.pulse.metrics` 对首反馈、局部正确回执和停止三项分别报告 P95、样本数、缺测行、不同 `caseId` 数和 `shortBy`。目标依次为 100、50、50 ms。有效机会为零或未填时，局部反应不计时；缺测不补零。任一项超时、缺行或不同任务不足 30 个，或未找到至少一个覆盖 30 个相同任务的对照系统时，汇总命令以 2 退出。按任务编号去重不等于证明样本独立；仍需检查任务来源及实际回执。部署记录单列未报告和明确未通过。无论是否齐备，`releaseApproved` 恒为假。

Beta 35：`metrics.peakInterval` 分列最长间隔内的 `beforeRequestMs`（上帧返回后的工作和等待）与 `acquireMs`（取图、传输、解码和校验），用 `frame` 定位本段。浏览器 `transport.peakCapture` 用 `stage` 和 `frame` 定位最长一次现场取图请求，`waitBeforeFreshMs` 包含补取前等待，`ageMs` 自采集起点计。若非同一帧，不能把两个峰值相加。`transfer.callerMs` 从逐图令牌发出计到下次调用开始。时间窗口保留最近 4096 项，最大值覆盖全程。

现场记录请逐行保留 `wrongTarget`、`wrongWindow`、`duplicateWrite`、`falseCompletion`、`dispatchAfterStop` 五项非负整数。`reactionTrials` 是全部有效机会，`within50` 是其中 50 ms 内有正确回执的次数。`firstFeedbackMs`、`reactionMs`、`stopMs` 分别表示首个有效反馈、可操作到正确回执、停止到旧计划失效的毫秒数；另可填 `modelMs`、`userWaitMs`、`appMs`。任一阻断计数为正、指标缺失或没有有效机会会提示不满足核查条件。

延迟报告样本数与 P50、P95、P99。配对差值按“对照系统减 Pulse”计算，先按任务和重复号配对，每个任务内部取均值，再按任务等权汇总。至少 30 个独立任务才给正态近似 95% 区间；独立性及原始数据来源由审阅者另行确认。工具不会自行给出正式发布结论。

`pulse_task` 的 `metrics` 加当前版本返回脱敏的原生状态和时延汇总。`counts.attempts` 是进入派发检查的次数，`matched` 只计首次得到预期反馈的记录，含人工等待的 `timing.feedback` 不是设备延迟。`counts.applied` 仅限带业务回执的原号；不能把局部计数当作整任务通过率。

在候选包根目录汇总已有证据：

```sh
node experiments/field/release-evidence.mjs --field 现场记录.json --deployment 部署记录.json
```

汇总工具只读，不启动测试。必交资料不足、指标超限、五类错误任一出现或部署检查未通过时退出码为 2；输入不兼容时直接报错。退出码 0 只表示所交资料满足脚本检查，发布仍需人工复核。

`--worker 目录` 与 `--host 目录` 仅用于另行核查已有的 72 小时记录。省略时相应名称列入 `notAssessed`，不列入 `missing`，也不生成通过结果。显式提供的记录仍须匹配版本和组件，包含同一运行的 8、24、72 小时检查点及结束记录；校验失败不能算通过。

现场记录须提供 `version, protocol, currency, runs`。`currency` 为三位大写币种，`protocol` 为本轮协议代号。每个实际任务一行，`system` 为 `pulse` 或对照系统代号；`caseId, run` 是匿名任务和重复号；`real:true`；`result` 为 `confirmed/failed/unknown`，确认时须 `independentReceipt:true`；`correction` 为 `none/confirmed/failed/unknown`；`elapsedMs` 为完整耗时。可给 `inputMs, feedbackMs, voiceStopMs, stopMs, cpuPct, gpuPct, peakMiB, modelCalls, cost`。只比较同协议同编号的交集，缺测不按零计。没有与 Pulse 同编号的对照记录时，标记为缺少配对，不用自身充当对照。纠错确认也须有独立证据。

部署记录含同一 `version` 及 `cleanMachine, upgrade, migration, rollback, restoreAfterRestart, parallelOwnership` 的实测布尔结果。上述记录须另附审阅依据，脚本只对格式和一致性把关，不能自行批准发布。可在「本机数据 → 通用任务断点与经验 → 检查四份断点与回退条件」复查当前工作区，原有技能与备份另查「切版核对」。

## 实时图像计时

- 外部供图：`transfer.reportedMs` 的 `capture`、`encode` 由调用方测量，`dispatch` 是上一建议的实际派发调用耗时，只有随 `applied:true` 报告才计入。缺失不填零。`nextImageMs`、`afterSuggestionMs` 包括调用方等待，不能直接等同于截图或点击。
- 原生程序：`transfer.pixels` 或 `transport.pixels` 的 `decodeUs`、`reuseUs` 是新图解码、相同图复用的微秒分布。`report.metrics.decisionUs` 是本地决策；`workerMs` 包含部分上述工作，不能重复相加。逐图的 `deliveryMs` 还包括等待下一张图，不能当作物理鼠标时延。
- 页面驱动：`transport.inputMs` 覆盖输入通道，`captureMs` 含抓图或等待；预取超时见 `pipeline.timeoutPauses`，排空耗时见 `drainMs`。优先比较同页同参的帧间隔，再单列取景、图像字节和完整任务反馈。
- 每组 20 帧只有 19 个间隔，P95 是该组最大值。报告各组和中位数；不可用一组快帧代替另一个通道的慢帧。

## 自动取景记录

原图、固定区、移动取景分开报告。`fullReads + keptLocal` 应对应单路只读程序计入的帧数，`smallReads - keptLocal` 是未采纳的局部读数。`refreshes` 是周期复核，不能算失锁重获。`refreshDiscards` 表示图像到达时复核已到期而弃用的局部图。局部读数等于 `keptLocal + localFailures + refreshDiscards`。`areaRead` 与 `wholeEquivalent` 以像素面积计，不是压缩字节或截图延迟。`history` 仅保留最近 16 次范围切换。未观察到遮挡和重现时不能据此声称识别率。

## 慢帧诊断

1. 先查 `report.metrics.slowIntervals`：`over100`、`over200` 是严格超过对应毫秒数的帧间隔计数，`recent` 最多保留 12 条。`beforeRequestMs` 和 `acquireMs` 分别是请求前、请求后耗时。`gen0`、`gen2` 是间隔内工作进程回收计数变化，非停顿毫秒。
2. 独立供图看 `transfer.slowTurns`。`turn` 从 0 开始，`frameBefore` / `frameAfter` 用于对齐一次供图前后的实际观察帧，弃用局部帧时供图次数可能更多。每轮从上次发出请求至收到本次回报并核验；首次握手标记 `initial`，动作后的首轮标记 `afterInput`。`callerMs` 包括供图方捕获、读回、编码、调度及可能的上次动作，不能与这些分项重复相加。可选 `timing.readMs` 单列文件读回，和 `captureMs` 分开填写。
3. 绑定页面看 `transport.slowReads`、`inputTail` 和 `latest`。预取从原采集起点计龄；`ageMs` 可能大于实际等候。覆盖旧帧、过期、超时、暂停恢复、派发前清空均独立计数。`delivery: "latest"` 不视作持续授权。
4. `loopActiveMs` 是进程事件循环在区间内的活跃时间；`gcOverlapMs` 为已观测的宿主 GC 时段重叠，历史被淘汰时可为空。两者都包含同进程其他工作，不能证明单一原因。`pixels.packetReadUs` 是读取非空负载的耗时，`pngBuffer` 报告进程内缓冲复用，实际像素数据不写入诊断。
