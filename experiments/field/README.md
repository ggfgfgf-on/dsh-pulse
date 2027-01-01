# Pulse 现场复核 · 第 63 版开发稿与第 62 版基线

本轮按验收场景分开记录。工作簿交接、获准后的语义定位、长时场景观察和插话保护是面板或宿主功能。SQLite 回执是本机受信应用可选接口，须由应用方接入；路径预测只能给出建议。

## 应用回执和停止

Node 24 主机可从 `dsh-pulse/business` 导入 `BusinessJournal`、`SaveGuard`、`FlowReview`。程序不向模型暴露业务写工具。应用在独立的持久 SQLite 连接上构造 `new BusinessJournal(db,{read,apply})`；同步 `read(db)` 返回 `{owner,tables}`，`apply(db,intent,ticket)` 仅可使用传入的连接，返回布尔值，不能单独提交、写其他系统或触发网络。应用必须在接管时原子递增 owner，不得重复使用。

控制器在另一文件建立 `SaveGuard`，传入经过逐步批准的 `job` 与 `journal.adapter(job)`。排队时设置 `queueOnly:true`，应用按本机操作号调用 `settle`。`receipt` 用于查询应用状态。双侧停止和断线重查见下方。参考[隔离业务例子](office-service.mjs)和[两进程断点](transaction.mjs)。

### 排队后的停止与断线恢复

应用维护者在可信宿主调用下列接口。三个方法都不接受批准，不重发业务写入。命令 `/pulse stop` 只影响本机插件窗口与观察；业务系统要另外接入这些 API。

```js
const adapter = journal.adapter(job, {queueOnly: true})
const request = {...job, adapter}
const stopped = await guard.requestStop(request) // 本地持久停止，再送达应用
// 进程重开后，用原始计划、同一应用库生成的适配器查询。
const current = await guard.inspectStop(request) // 不向应用发送新的撤销请求
if (current.reason === "stop-unconfirmed") {
  const checked = await guard.retryStop(request) // 只重送已登记的撤销，绝不重放写入
  console.log(checked.status, checked.fenced, checked.completed)
}
```

`local:true` 表示本机已阻止新派发；仅当 `fenced:true` 时应用端才已确认拒绝后续落地。两者都不撤销已经提交的写入。`status:pending` 需要继续独立核实，不能当作“没执行”。`completed` 只统计逐项回执和两读结果均吻合的步骤；`already-applied` 可表示部分或全部已经提交。`no-reservation` 表示停止时本机还没有登记待发写入，此时无需宣称应用有回执。

应用和控制器用两个 SQLite 文件，保留稳定的应用库编号、任务摘要和停止标记。切换应用库、变更计划、缺少原回执或返回旧查询响应时不放行。旧版未记录应用库关联的未决任务沿用原来的人工对账方式；不能套用新回执。既有 `guard.stop(job)` 与 `journal.cancel(job)` 保持原语义。

在程序目录运行 `node --no-warnings experiments/field/stop-transport.mjs` 复测七种独立进程中断；`python -I -B experiments/field/audit-stop.py` 校验已有采集。首次六组与扩展七组分别记录，不能相加。跨物理机器的传输、真实业务审批和断电仍需独立验证。

同一工作区 120 秒内上限 64 次，同一目标、实例、键和版本最多两次，相隔至少 250 ms。时钟倒退、持有者变化、快照不一致、回执缺失或过期都不能当作新写入的许可。

## 只读多步建议

`pulse_sense` 的 `action:plan` 接收 `input`，其中 `current` 是 `{key,instance,role,state,revision}`，`goal` 为期望状态，`blocked` 可排除已取消的动作；改变要求后提交新观察和 `previous:{key,instance,revision,state}`。`training`、`holdout` 分别提供 `{run,layout,action,prior,after,outcome,ticket,observer}`，每条状态的字段与 current 一致。必须来自独立记录，不能用预测结果冒充回执。每步至少两轮训练和独立复验，冲突时放弃该路径。最多建议六步，不能授权或证明某项动作已经执行。

### 用现场状态生成建议

用 `action:planLive` 提交新授权的 `source`、`target:{role,label,key?,instance?,state?}` 和 `input:{goal,blocked?,training,holdout}`。缺少文字或结构授权、旧授权或用户提供的 `current` / `previous` 会被拒绝。单次授权在窗口内复读两次，不返回原始坐标、标签或邻行。发现歧义、换实例、缺键、时钟换代或两读版本不同，不生成候选。

改口后用新授权和前次的 `continueFrom: continuation`；上一轮仅保留绑定摘要、修订号、随机引用和有效期。引用一次有效，最多 60 秒。只有同会话、工作区、应用注册、实例和角色一致且版本递增才可继续。停止会清除引用；新候选既不是原目标完成的证明，也不是操作权限。

在 [实际 DSH 宿主测试](live-advice.mjs) 中，练习记录来自受控应用事务，审批由试验夹具负责。外部传入的示例与验证记录仍可能填错；工具不认证调用者自报的业务流水。

### 多语言控件的只读复核

第 64 版对 DOM 和应用 API 的结构采样共用截止检查。需要重新定位时，先在目标页执行 `/pulse listen dom text`，再用 `pulse_sense` 的 `sample` 和 `mode:window` 读目标；一次授权不跨窗口续用。[Excel 操作与时限试验](../sheet-labels/README.zh.md)。

`/pulse listen dom text` 只为本次读取开放可见文字和结构。按钮、链接可读取嵌套可见文字、控件自身的 `aria-label`、图片 `alt`、SVG 图标自己的 `aria-label` 或纯文本标题；不追到控件外取关联文字。跳过输入框、可编辑区域、隐藏及 `data-pulse-private` 子树。结构授权不附带标签。

以整段标签比较，统一 Unicode 兼容形式、大小写及空白，不翻译、不做模糊近似。同角色重名时即使提供了目标键也不给建议。无稳定键或实例、换件、两读修订号不一致均交回人工核对。每个控件检查九个取样点并要求边框位于视口内；窄小遮挡、穿透鼠标的覆盖层、跨框架和任意自绘界面仍可能无法判断。

[多语言复验](labels-live.mjs) 在离线 Edge 自建页面测试 34 种情况，含中日韩、泰语、阿拉伯语、法语、全角字、重名图标、私有文本及中心可见的边缘遮挡。11 种给出只读建议，23 种放弃。与原有 40 次两读对照分开统计。

## 长场景、时钟与插话

- 多目标 `follow scene` 默认 6 秒，上限 300 秒，超过一分钟时按 30 秒记录统计。`scene-duration.mjs` 在离线 Edge 生成 360 张 JPEG，按 12 Hz 重放十轮。宿主状态机和 OpenCV 子进程实际运行，输入面板是夹具。`--smoke` 为 15 秒；完整试验约五分钟。
- `/pulse listen clock 来源名` 使用应用显式注册的 `probeClock`。`host-clock.mjs --expiry` 使用隔离 DSH 和同机两个进程，并实际等到历史摘要失效。只测往返与拒绝条件，不要求用户开启实时读数。
- `turn.mjs` 用转写和时间戳测试原生轮次隔离，不开麦、不播报。`node --test test/front-evidence.test.js` 使用离线夹具覆盖重复、前向、侧向及方向交替，不能推断发令者身份。
- `worker-cost.py` 紧密循环 16,000 帧，正式计时前或者强制回收一次，或者以 `--natural` 保留自然预热状态。对照组需指定已解压、未改动的 preview.12 程序根目录。两次运行须串行、模型摘要相同。短测仅度量进程内开销，不证明小时耐久性或超时根因。

## 复验

在完整研究包的程序目录执行：

```powershell
python -I -B experiments/field/audit.py
npm run test:field
node --no-warnings experiments/field/outcomes.mjs
node --no-warnings experiments/field/live-advice.mjs
node --no-warnings experiments/field/stop-transport.mjs
python -I -B experiments/field/audit-stop.py
node experiments/field/clock-peer.mjs
node experiments/field/turn.mjs
node experiments/field/scene-duration.mjs
node experiments/field/host-clock.mjs --expiry
python -I -B experiments/field/worker-cost.py ../distribution/Pulse-models-v1.zip --variant reused --natural
python -I -B experiments/field/worker-cost.py ../distribution/Pulse-models-v1.zip --variant baseline --baseline-root "上一版程序目录" --natural
python -I -B experiments/field/long-scene.py
node experiments/local-handoff/office.mjs --isolated-office
node experiments/field/bench-dom.mjs
node experiments/field/labels-live.mjs
python -I -B experiments/field/audit-63.py
node experiments/field/bench-page.mjs ../distribution/Pulse-models-v1.zip
```

独立复算只需 Python 3.12 标准库。重新采集需 Windows、Node 24、.NET Framework 4.8、Excel/Word 16.0、Edge、本机 Playwright Core 1.61.1、NumPy、OpenCV 与 PyTorch；`PULSE_BENCH_PLAYWRIGHT` 可指向已安装的 `playwright-core` 目录。浏览器使用新的离线上下文。Office 已打开时测试不会启动。复测不能覆盖已归档的记录。

`clock-peer.mjs` 默认只测同机独立进程。可由操作者在已配置受信 SSH 别名的两台设备上重复，要求远端登录目录已有相同程序代码、Node 24 及依赖。显式 `--ssh 别名` 只运行时间应答器，不修改配置。脚本无法自行证明为物理异机。

**可选历史实验。** [0.3.1 实测与边界](../../RELEASES.zh.md#031-实测与边界)不要求以下两项连续测试。按原严格标准复核时向[记录汇总工具](../../VERIFY.zh.md#正式版验收范围)提供现场和部署资料。

连续测试：`node experiments/field/soak.mjs 已解压的完整程序目录 新的结果目录 72`。每分钟保存一条累计记录，并在 8、24、72 小时保存实际检查点。运行 `python -I -B experiments/field/audit.py --soak 结果目录` 查看真实时长与缺口。断档、异常和重启不能算通过。原 preview.11、preview.12 和早期开发快照曾出现重启，之后中断。各次从零计时，未达到的整点不记通过。参见[测量条件](PROTOCOL.zh.md)。

宿主测量从程序目录运行 `node experiments/field/host-soak.mjs 新目录 smoke 模型包路径`，可把 `smoke` 改为 `timeout-check`、`8`、`24` 或 `72`。已安装匹配的模型时可省略末项。需要可运行隔离测试宿主的 DSH 源码环境。每次使用未占用的新目录。短测不生成小时检查点。

`timeout-check` 只延迟一帧真实 CPU 推理的返回，验证固定间隔回退、释放后重新绑定及旧回复失效。`restarts` 记录试验驱动的重绑，不代表插件自动恢复。时限次数来自同一绑定的 `period.timeouts` 累计值，提示次数 `notices` 单独记录。旧版按提示计数，不能将旧数字倒推为不同推理的次数。每半小时测试停止并重绑；宿主长测另要求至少一次停止、最长停止不超过 1500 ms、零超时。


实际浏览器读取是 Playwright 角色定位与 Pulse 两种方法相同页面、两次读回的局部对照；不代表 Skydive、Freefall 或 CUA Turbo 的整任务表现。真人声源、真实第三方业务、断电、异机和长期运行未取得的结果必须继续保留为待验。
