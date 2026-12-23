# Pulse Hybrid 在线测量交接

> **当前工作请从[通用自动化与技能记忆交接](../pulse-motor-memory/HANDOFF.md)开始，参阅[白皮书 v0.6](REALTIME_AUTOMATION_PLAN.zh.md)。** 目前仅有独立的离线账本，未接入连招或真实 UIA；先验证未决动作恢复再考虑真实写入。下方是 Hybrid 1.1 冻结实验历史，其暂停、旧 Goal 和未交付项只适用于该实验。

## Hybrid 1.1 暂停时的状态（历史快照）

- 用户要求暂停后续工作；此刻没有运行中的后台任务，goal 为 `paused`（`history-session-omitted`，round 1/8）。
- 576 次在线测量已完成，原始分数结果已经生成。目标还没有全部交付：最终中文研究报告、正式 ZIP、清洁目录解压验证都尚未完成。下次继续前先按用户指示恢复 goal，再做这些剩余工作。
- 正式数据是 `runs/main`；只有新预检通过的 `runs/gate` 是有效 pilot。更早的 `runs/pilot`、`runs/pilot-online`、`runs/smoke*` 属于不同版本/失败试跑，不要和主样本合并。
- 没有操作 Windows 外部应用、鼠标、OS 输入或现有 Pulse 插件。测试窗是自有 WinForms 窗口；动作端点是内部 `Button.Click` handler。

## 实验结果

预声明样本是 24 个成对场景组 × 4 种条件 × 6 个控制臂，共 576 次窗口运行。每个臂都有 572 个cue；其中28个cue在条件掩码期间没有可用显示帧。其余544个cue均有可能采样。

事件响应定义为：cue开始处实际 `Refresh` 完成的 QPC，到同一cue内、由同一张含绿灯的截图触发的本地按钮handler回执。P50/P95只在命中cue上计算；另计所有cue在50 ms内的命中比例。漏检平均代价固定为300 ms，主要效果采用24场景配对bootstrap（5000次）。

| 控制臂 | 命中 / cue | 漏检 | 命中延迟P50 / P95 | 所有cue在50 ms内命中 | 每cue平均成本¹ |
|---|---:|---:|---:|---:|---:|
| GRU | 408 / 572 | 164 (28.67%) | 27.95 / 59.52 ms | 61.89% | 107.22 ms |
| EKF | 356 / 572 | 216 (37.76%) | 26.95 / 69.25 ms | 49.65% | 132.27 ms |
| Hybrid GRU→EKF | 358 / 572 | 214 (37.41%) | 27.44 / 69.45 ms | 51.92% | 131.56 ms |
| 视觉PLL | 348 / 572 | 224 (39.16%) | 23.05 / 69.66 ms | 47.90% | 135.41 ms |
| 固定13拍等距 | 376 / 572 | 196 (34.27%) | 25.92 / 65.45 ms | 54.37% | 122.29 ms |
| 密集固定64拍² | 544 / 572 | 28 (4.90%) | 4.96 / 6.57 ms | 93.53% | 20.74 ms |

¹ 命中cue用实际延迟；漏检cue计300 ms，再对每cue取平均。² 每trial读取64帧，和其他臂的13帧预算不同，只作密集采样参考。P95是命中响应的P95，并不把漏检伪装成300 ms延迟。

Hybrid减GRU的配对结果是成本 **+24.34 ms**（95% CI +3.69 至 +45.71）、漏检 **+8.74个百分点**（+1.38 至 +16.32）、50 ms命中率 **−9.97个百分点**（−18.49 至 −1.57）。预声明的Hybrid优胜门未通过，不应把混合臂推荐为GRU的替代方案。两臂各有28次完全不可见。Hybrid 的214次漏检＝28次完全不可见＋164次可见却未采到＋22次采到但未按时回执；GRU 的164次漏检＝28＋127＋9。差距来自采样覆盖和采后回执两部分。

混合臂一次含图像的截图耗时中位数4.68 ms/P95 5.83 ms；该臂视觉编码器及状态更新耗时中位数1.57 ms/P95 1.76 ms。完整cue延迟主要受错过cue起始后的下一次采样等待影响，不是网络计算的毫秒级耗时。所有臂共用同一绿灯像素检测器；模型影响下一帧采样时机，**并不直接决定本次按钮动作**。因此这些延迟衡量的是合成窗口中的采样调度与点击闭环，不是自然语言、一般图形识别或真实鼠标/显示扫描延迟。

Blackout及dropout各有24个Hybrid恢复场景，覆盖80/160/320 ms三种掩码长度，每种长度8场景。以实际掩码退出刷新为零点、相位误差不超过1/8圈计：Hybrid首次准确有效样本，Blackout 19/24，P50 85.84 ms、16/24在192 ms内；Dropout 19/24，P50 91.85 ms、16/24在192 ms内。连续三个有效采样均准确只在Blackout 5/24、Dropout 4/24场景出现；第三个确认样本在192 ms内分别2/24、2/24。两种条件各24/24场景都有完整192 ms后续观察时间。这表明首次回到阈值不能解读成稳定恢复。

## 已完成的完整性验证

- `runs/gate/precheck.json`：48-trial pilot gate通过；每个臂8 trial；**pilot自身**实测Blackout帧49、Dropout不可用帧48、可见绿灯样本348、按钮回执222；663个流式/完整前缀比较最大误差9.536743e-7；mask、计时、在线视图和模型路径核对通过。注意这些pilot计数与main不同。
- Main环境：Python 3.12.10、PyTorch 2.11.0+cu128，单线程CPU、Windows 11，QPC频率10,000,000 Hz。576 trials、12,384 observations、2,427本地回执。正式批次约610.8秒。
- `runs/main/lock.json`在采集开始前冻结25个核心源/权重项目和3个场景/dispatch输入。gate锁的pilot Lock SHA-256：`ba7664815185063344a176191a554a558ba1498649b51caade63f1ca003e8070`；main锁SHA-256：`719438cd6283ad4cbc63fe37d4ffef0b87a4942ec22e80ab07899c3ac1591e1d`。main lock写明`pilot:false`，输入trial/arm/modelSeed和场景sidecar均已锁。
- `runs/main/online-raw-audit.json`由后来添加的独立审计器生成：逐项解析C# UI日志的37,440帧时间、12,384张shot、2,427条handler回执；独立重算11,801张有效BGRA截图的提示灯像素；确认583张Blackout截图为纯背景，577个Dropout采样实际无图。早期审计逐项核对了3,432条事件命中与成本；现行审计的分臂命中数、平均惩罚成本、P50/P95与窗口外动作数均与主结果相符。现行脚本用相机日志内的 ack 计分，尚未逐条将原生 A 记录与嵌套 ack 交叉验证。UI日志有576条B、37440条F、12384条S、2427条A，E记录为0；窗口循环以tick64结束，因此采集完成本身已经由完整输出、环境结果和最后一帧确认。
- main有50个实际tick不同于请求tick；6条terminal请求抵达tick64。现有评分保留了迟到观测/窗口终帧，不能静默删除或作为正常无损截图处理。
- 仍未完成：用冻结权重从原始BGRA逐trial复现12,384次采样和调度，其中4,992次有模型状态输出；整理First-after-release分母/首cue结果；编制审阅版中文报告；生成包含输入数据与locks的ZIP；在临时清洁目录解压并重跑审计。不要因当前原始像素复算通过，就声称模型重放/归档验证已完成。

## 权威文件与容易混淆之处

- 冻结方案与QPC口径：[`plan.json`](plan.json)。
- 实时取样路径：[`online_run.py`](online_run.py)；在线状态与调度：[`stream.py`](stream.py)。
- 自绘窗口源：[`TargetWindow.cs`](TargetWindow.cs)。按钮回执用同一窗口进程和QPC，不是OS鼠标事件。
- 权重/上游校验：[`source-lock.json`](source-lock.json)。
- 主数据：[`runs/main/camera.jsonl.gz`](runs/main/camera.jsonl.gz)、[`runs/main/ui.csv`](runs/main/ui.csv)、[`runs/main/scenarios.jsonl`](runs/main/scenarios.jsonl)、[`runs/main/scenes.txt`](runs/main/scenes.txt)、[`runs/main/dispatch.txt`](runs/main/dispatch.txt)、[`runs/main/lock.json`](runs/main/lock.json)、[`runs/main/environment.json`](runs/main/environment.json)。
- 主结果：[`runs/main/result.json`](runs/main/result.json)，其中`events`按臂存逐cue行，`trajectories`存恢复行。该文件约3 MB。
- 最新独立复算：[`audit_online_raw.py`](audit_online_raw.py)和[`runs/main/online-raw-audit.json`](runs/main/online-raw-audit.json)。旧的[`runs/main/raw-timing-audit.json`](runs/main/raw-timing-audit.json)来自早期审计器，仅作历史参考，不包含按臂的误动作明细。
- 有效pilot门：[`runs/gate/precheck.json`](runs/gate/precheck.json)。其原始数据也在[`runs/gate/`](runs/gate/)。
- 项目根目录已有陈旧的`TargetWindow.exe`，不是这次运行时编译的临时exe，打包时排除。也排除早期`runs/smoke*`、`runs/pilot*`旧日志。

## 继续时的建议顺序

1. 先读main的每一个文件hash并确认[`analyze_online.py`](analyze_online.py)与main lock中的SHA一致；重放前不要改已冻结运行源。
2. 完成保存版的冻结权重逐帧重放审计，按main的`dispatch.txt`播种，只让模型读原始BGRA和QPC；逐trial比较phase/rate/gain和`following`调度、lamp、ack。用户目前明确说暂停，所以这一步尚未执行。
3. 如需改善评分细节，另建版本化的审计/报告代码，不覆写main `result.json`；明确same-cue截图匹配、late和invalid计数、提示可见/实际采到的机会定义，以及Blackout/Dropout分别的首恢复和连续三采样恢复。
4. 写出报告，给出“混合臂没有胜过GRU”的结论，以及不同预算下dense参考。严格限定为内部WinForms测试端点；不推断真实UI、人机输入、显示scanout或一般视觉性能。
5. 制作`pulse-hybrid.zip`，内含研究报告、协议/锁、准确版本代码、gate/main原始数据、结果及审计。避免陈旧exe和其他版本运行目录。写manifest/hash后用`TemporaryDirectory`解到新位置，校验SHA并从该位置运行只读审计。最后再向用户交付报告与归档。

用户暂停Goal后，除非收到恢复指令，不启动上述操作。
