# Pulse 62 · 现场复核

本轮按验收场景分开记录。工作簿交接、获准后的语义定位、长时场景观察和插话保护是面板或宿主功能。SQLite 回执是本机受信应用可选接口，须由应用方接入；路径预测只能给出建议。

## 应用回执和停止

Node 24 主机可从 `dsh-pulse/business` 导入 `BusinessJournal`、`SaveGuard`、`FlowReview`。程序不向模型暴露业务写工具。应用在独立的持久 SQLite 连接上构造 `new BusinessJournal(db,{read,apply})`；同步 `read(db)` 返回 `{owner,tables}`，`apply(db,intent,ticket)` 仅可使用传入的连接，返回布尔值，不能单独提交、写其他系统或触发网络。应用必须在接管时原子递增 owner，不得重复使用。

控制器在另一文件建立 `SaveGuard`，传入经过逐步批准的 `job` 与 `journal.adapter(job)`。排队方式设置 `queueOnly:true`，应用按本机操作号调用 `settle`，`receipt` 查询状态。用户取消须同时调用 `guard.stop(job)` 和 `journal.cancel(job)`；未确认一侧不宣称已经撤销。进程恢复只调用 `guard.recover`，不传批准。参考[隔离业务例子](office-service.mjs)和[两进程断点](transaction.mjs)。

同一工作区 120 秒内上限 64 次，同一目标、实例、键和版本最多两次，相隔至少 250 ms。时钟倒退、持有者变化、快照不一致、回执缺失或过期都不能当作新写入的许可。

## 只读多步建议

`pulse_sense` 的 `action:plan` 接收 `input`，其中 `current` 是 `{key,instance,role,state,revision}`，`goal` 为期望状态，`blocked` 可排除已取消的动作；改变要求后提交新观察和 `previous:{key,instance,revision,state}`。`training`、`holdout` 分别提供 `{run,layout,action,prior,after,outcome,ticket,observer}`，每条状态的字段与 current 一致。必须来自独立记录，不能用预测结果冒充回执。每步至少两轮训练和独立复验，冲突时放弃该路径。最多建议六步，不能授权或证明某项动作已经执行。

## 复验

在完整研究包的程序目录执行：

```powershell
python -I -B experiments/field/audit.py
npm run test:field
node --no-warnings experiments/field/outcomes.mjs
node experiments/field/clock-peer.mjs
node experiments/field/turn.mjs
python -I -B experiments/field/long-scene.py
node experiments/local-handoff/office.mjs --isolated-office
node experiments/field/bench-dom.mjs
node experiments/field/bench-page.mjs ../distribution/Pulse-models-v1.zip
```

独立复算只需 Python 3.12 标准库。重新采集需 Windows、Node 24、.NET Framework 4.8、Excel/Word 16.0、Edge、本机 Playwright Core 1.61.1、NumPy、OpenCV 与 PyTorch；`PULSE_BENCH_PLAYWRIGHT` 可指向已安装的 `playwright-core` 目录。浏览器使用新的离线上下文。Office 已打开时测试不会启动。复测不能覆盖已归档的记录。

`clock-peer.mjs` 默认只测同机独立进程。可由操作者在已配置受信 SSH 别名的两台设备上重复，要求远端登录目录已有相同程序代码、Node 24 及依赖。显式 `--ssh 别名` 只运行时间应答器，不修改配置。脚本无法自行证明为物理异机。

连续测试：`node experiments/field/soak.mjs 已解压的完整程序目录 新的结果目录 72`。每分钟保存一条累计记录，并在 8、24、72 小时保存实际检查点。运行 `python -I -B experiments/field/audit.py --soak 结果目录` 查看真实时长与缺口。断档、异常和重启不能算通过。已启动的是 preview.11 基线，采用真实 CPU 推理和自建帧，不覆盖新版整机耐久性。参见[测量条件](PROTOCOL.zh.md)。

实际浏览器读取是 Playwright 角色定位与 Pulse 两种方法相同页面、两次读回的局部对照；不代表 Skydive、Freefall 或 CUA Turbo 的整任务表现。真人声源、真实第三方业务、断电、异机和长期运行未取得的结果必须继续保留为待验。
