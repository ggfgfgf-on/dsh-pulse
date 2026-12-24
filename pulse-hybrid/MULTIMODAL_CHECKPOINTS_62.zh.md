# Pulse 多模态检查计划书｜第 62 版

**62 · 区分说话方向、命令和身份。** 识别器在播报期间先处理停止词；其他疑似插话在稳定后可以打断，不能直接执行。双麦时差多次切换会标记混合证据，不能从方向估算人数或授予权限。13 个转写分支与方向单元测试不等于真人全双工实测。另有同机独立进程时钟、受控图标语义两读及长遮挡分段记录。[现场验收](Pulse_现场验收_62.html) · [证据与边界](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/field/README.md)。

**61 · 本机工作簿交接。** `/pulse handoff` 只在本机选择两份三列工作簿，按编号和实例匹配。用户逐项勾选后，才生成新的 Word 交接单。会话收到阶段和计数；核验靠本机交接单、文件身份及完成回执。没有引入声音、模型发送或跨机控制权限。原有语音和视觉能力评级不变。[双应用试验](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/local-handoff/README.md) · [重启复核](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/local-handoff-61/office.json)。

**60 · 两种自动模式只调节本机取帧。** 亮度格模式不接收彩色缩略图。用户主动选择 `auto-rgb` 才会把 48×32 缩略图送入本机采样进程，启用 Filter 候选。两种自动模式均不请求声音、文字、会话模型规划或控制权限。最终 CPU 面板，固定、亮度格、缩略图各命中 46、41、40 个共同事件（共 87 个）；自动模式的缩略图输入分别为 0 和 266 帧。未采集真人语音，不改变声音、声画对齐或全双工等级。[自动采样复盘](Pulse_自动采样复盘_62.html) · [实窗原始记录](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/accepted.json) · [复算结果](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/audit.json)。

**59 · 本地模型可参与预览采样。** 10 个方向的 13 条路线分别在 CPU 和 CUDA 自绘面板核验。9 条读取 4×4 亮度格，4 条按需读取 48×32 RGB 缩略图；两类都只输入已观察的前缀。面板没有同时提供语音和文本，缺少的通道使用零值，不能据此认为已实现真人全双工。本期不调整 A03、A16 等级。[第 59 版复算](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/audit.json) · [使用说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/MODELS.zh.md) · [验收记录](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/validation.json)。

**58 · 文件身份和操作权限分开核验。** 16 个新文档的保存结果相同。12 份凭持久登记的保存响应匹配到改名后的硬链接，其中 4 份已接管，不能由旧任务确认。4 份未登记响应的文件不能仅凭界面值重新绑定。未重测语音或感知模型，不改变相关等级。[双退出记录](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/dual-recovery-dev/runs.json)。

**57 · 目标身份和执行证据。** 16 份临时文档更换行序和列序，以业务键、行实例与列名匹配 K2。即使目标值均已保存，首次无回执时仍必须保留未决。接管组的 4 份不能由旧持有者确认。[保存断点记录](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/save-gap-dev/runs.json)。本轮没有采集音频或真人口令，不调整 A03 和 A16 的证据等级。

**56 · 画面和指令能否及时阻断一次旧确认。** 10 种转写及视觉条件各 4 个相位，40 例中只有 4 个稳定画面加显式确认的对照通过。单独的“确认”、改口、等待时替换记录、过时文本、隐藏行和同轮停止均未放行。没有新采集语音，本组不改变 A03、A16 等级。[回放记录](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/flow-dev/replay.json) · [第 56 版复测说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/flow/README.md)。

四轮应用联测使用自建 Edge、Excel、Word 临时副本，按记录键而非外观或语音确定对象。旧任务只在改口前写入 K02，之后重新取证并获得新的脚本确认。下一轮需要真人插话与实际设备噪声测试，分开记录听见、识别、停止派发和应用最终停写的时刻。

**55 · 核验时间与来源。** 有序适配器在采用和后续一次比对时延续时钟偏移约束。旧版在 8 次跳时后继续采用或比对，新版均在首读中断，1 ms 对照 4/4 通过。八类固定原因只解释核验中断。实验不含麦克风、真实跨机或真人接管；音频与交互验收状态不变。[第 55 版试验](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/REPORT-v0.59.zh.md) · [交互复盘](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-hybrid/Pulse_连续核验_55.html) · [安装与使用](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/GUIDE.zh.md)。

**54 · 来源撤销后的脱敏终态统计。** preview.6 在来源撤销、窗口切换或观察结束后短时保留结束原因、帧数、跳过数和同窗记录计数；新观察启动时清除旧摘要，摘要不含目标键、位置、实例、来源标识、应用记录或选择码。主包回归 358/358。[B07 复核](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/README.zh.md)。

**53 · 跨进程顺序与接管恢复。** 新增 224 条独立进程记录，17 个服务进程，ordered 与兼容路径各 112 条；16 次重启、48 条旧回执/序号异常及 24 条来源中断均按预期处理，mismatches=0。[第 53 版复核](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.57/pulse-ui-lab/continuity-check/README.zh.md)。ordered 可以拒绝重启后的旧选择，兼容路径不能提供这层保证。[独立复核](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/README.zh.md) · [适配器协议](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/PROTOCOL.zh.md)。

**52 · 同窗记录和前向判断。** 48 窗中 16 次实例或代次变化均终止，另 4 个完整纯外观对照在替换后继续报告 144 帧。两批双麦合成共 672 条，单独前向停止 32/32、重叠停止漏掉 32/32；同向音源仍不可区分。追加 224 条研究相减对照，误停 64 → 22；反射、换位各损失 1 个应停。实际停止路径不接此限制。[正式记录和反例](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/README.zh.md) · [双麦和场景说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/SOURCES.zh.md)。

**51 · 远端时钟核对。** 响应顺序验证不代替发声者身份。两批均在同机独立进程上检查代次、序号与时钟偏移，未开启音频采集或重测真实跨机漂移。[实测](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/REPORT-v0.55.zh.md)。

**50 · 研究模型与语料归属。** 研究参数和测量结果在同仓库单列。逐条核对 2,163 个公开来源编号，附署名、许可和使用记录。公开衍生数值不授予底层语料的完整商用许可。主程序不自动加载研究语音分类器；真人身份和多人叠声仍待验。[研究来源](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/ATTRIBUTION.md) · [第 50 版结果](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/README.zh.md)。

**49 · 跨来源的时钟。** 应用与受控网页核验按最早证据的时效判断。新命令没有访问音频或验证发令者身份。现有叠声与替身限制造成的验收缺口仍保留。[实测报告](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/README.zh.md)。

**48 · 分发与授权边界。** 本轮未重测音频。只读诊断源码不含模型、录音或设备入口。完整插件内部包仍包含语音头及其他参数，训练录音条款和分发权需单独复核；未将通过离线测试视为真人可用。[发布检查](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/README.zh.md) · [模型清单](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/plugin/MODEL_SOURCES.md)。

**47 · 长回声与旁路说话。** 两批共 560 条合成混音，分别测 64 ms 原窗、64 ms 扩窗和 32 ms 扩窗。64 ms 扩窗在固定长回声中检出 29/32、误停 0/80；在旁路指令中检出 14/32、误停 31/80。说话人的实际意图只供评分，算法没有身份信息。两批合并该路径仍漏停 102/160，不接实时停止，也不推断真人身份。[合成方法](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/AUDIO.zh.md) · [两批判分](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/evidence.json)。

**46 · 分段长度和复杂声场。** 在两批 448 条合成输入中 64 ms 路径检出 128/128 次停止、0/320 误停；新增的 168 条压力输入中仅 11/48，误停 8/120。独立保留，不接设备命令。[基础组](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/AUDIO.zh.md) · [压力组](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/CONTRAST.zh.md)。

**45 · 分段回声对照与跨会话恢复。** 相同音量和噪声下交叉改变插话时间和反射路径。分段重估识别 126/128 次停止，0/320 误停；128 ms 的块缓冲会增加等待时间，未实测真人对话。冷启动提前确认的复验效果不稳定，不更换默认。[复核记录](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/README.zh.md)。

**44 · 异步回执和合成插话。** 144 个临时副本任务中有 18 次停后落盘，6 次仅回执迟到。中文识别固定参考声校准阶段能识别 24/24 次停止，提前插话与反射路径变化后 12/24、误停 5/60。仅离线，不据此开启设备或命令。[应用与声音证据](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/README.zh.md)。

**43 · 匀帧与双应用核对。** 预热后首个完整双对象 P95 96.26 ms，含准备 298.89 ms。两种 Office 应用临时副本发布 102 次，未修改音频状态或一般业务权限。[实测与应用边界](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/README.zh.md)。

**42 · 有序事件。** 交付主测 12/12、变化验证 15/15，早期替身与换段失败保留。单帧敏感性检查已接入只读试跑。设备语音、系统混音重连和原生音频模型未据此升级。[时间证据](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/README.zh.md) · [研究状态](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/PROGRESS.zh.md)。

**41 · 多对象视觉场景。** 终版主测 21 窗，额外 7 个边界窗口，早期 39 窗单列。独立重找重复占用 49 次，联合检查 0 次；同貌替身 90/90 次仍会误续。[现场证据与复盘](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/README.zh.md)。

**40 · 外观重找。** 21 窗主测，单目标可见时正确 872/902。12 窗复验、4 窗边界与修订后另开的 11 窗分别留档。完全同貌替身仍然误续。[报告与时延口径](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/README.zh.md)。

**39 · 纯视觉多目标。** 21 窗主测，九窗复验，六窗边界。可评时段正确 5,235/5,604，另有 369 次未报。完全同貌替换后三窗 199 次全部误续。[同帧比较与恢复边界](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/README.zh.md)。

**38 · 对象关联与记录佐证。** 终版主测 27 窗、15,481 帧。核对记录后可归属干扰 0/72，有记录组确认 108/126。错误复用身份字段仍误报 18/24。[实测与失效边界](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/README.zh.md)。

**37 · 有序阶段和短时记忆。** 主测长前奏 48/48，双终态 48/48，短遮挡 43/48。位置修正后另测 47/48。外观完全相同的替换仍会误报。[本轮证据](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/README.zh.md)。

**36 · 情境与回退。** 42 窗训练、18 个独立种子，12 项环境与偏好均保留基线。主测 54 窗完整确认 793/864；中途变慢和帧距缩短分列。[实窗与同帧对照](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/README.zh.md)。

**35 · 按代价学习等待参数。** 在 15 个历史窗口拟合，按尺寸留出并在 30 个新窗口验证。少漏建议 16 ms，均衡和少扰 22 ms；三种偏好均没达到稳定胜出门槛。[新窗口逐项回读](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/README.zh.md)。

**34 · 自适应等待与连续疑似。** 按当前证据、近期帧距和软预算选择单帧或复查；主测 14 ms 的短提示确认 24/24，干扰 14/48。另测常规过渡 45/48，长过渡仅 3/48。[预算试验](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/README.zh.md)。

**33 · 颜色、边缘与新帧复查按任务启用。** 轮廓基线的干扰通知 30/48，增加细节后 17/48，严格复查 6/48。等待代价集中在 16 ms 组；残缺首帧另测，有限恢复确认 23/48。[时序与失效记录](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/README.zh.md)。

**32 · 从预览学习图案。** 三种尺寸、四种方法、384 次有效目标与 192 次干扰。用户指定并保存示范后，主模型可以引用编号组合任务。终版另测九窗，跨会话重开和删除后旧编号失效均已核实。[示范复用与位移](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/README.zh.md)。

**31 · 一帧内同时确认与跨帧按序确认分开判断。** 24 窗主测、7 窗边界、9 窗终版复验。有效目标、干扰、来源不明和应用回读单列。局部纹理不能排除区域外变化。无声音、OCR 或 UIA 输入。[组合规则与异常复核](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/README.zh.md)。

**30 · 本地规则在已选窗口内判断图案出现、消失或区域变化。** 32 个无控件测试窗、512 次目标，分别核对本地通知、应用响应与像素回读。主模型只创作和试跑合成输入；用户点名版本启动实窗。未启用声音、OCR 或 UIA。[持续重绘与确认](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/README.zh.md)。

[实施总计划](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-hybrid/Pulse_实施总计划_53.zh.md) · [可筛选的进度总表](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v1)。本文保留声音与感知的专项证据；所有按需功能都在交付范围内。

## 1. 声音要点一览

|编号|能力|当前接入与证据|尚缺的验证|
|---|---|---|---|
|A01|麦克风输入|默认端点在开通来源与实际采样前核对，20 次错误端点均拒绝|未采用户麦克风；物理切换与实录另测|
|A02|语音转文字|保留 Windows 中文语法与听写；内存合成“停止”识别通过|真实口音和噪声|
|A03|插话打断|旧规划撤销，播报有独立的开始确认与中断；本机停止已测|人与播报重叠时的漏断和误断|
|A04|系统播放声|默认输出端点绑定，实测错配 20/20 拒绝，混音不归属应用|未采用户全局混音；需设备实测|
|A05|指定应用声音|Windows 进程树回环，绑定 PID、进程创建时间和预览代次。两个独立自绘进程实测|同一进程内多个标签页无法按窗分离；外置音频进程要另测|
|A06|声学特征|16 ms 一组，7 个频带、能量、峰值与频谱；接入可选 Duplex|硬件增益、采样率切换|
|A07|声音事件|现场及回放均可识别末尾 10 ms 的合成事件；低噪 1 小时误触 0|−66 dBFS 短哔 0/100；还需真实环境测量|
|A08|原始和增强声音的局部复核|已有录音开启增强可查背景与同窗原声弱支持|另取 224 条，合计少报 1 次、多漏 8 次；不作为硬性筛选|
|A09|声音来源|区分设备输入、系统混音、选定进程树；混音只说明时间关联|无法从麦克风推断现实中是谁发声|
|A10|短期音频记忆|每次调用最多 3 秒单声道 PCM 环形缓冲；结束清空，原音不写技能库|不支持查询授权前的声音|
|A11|多模态时钟|同机单调时钟、包序号与位置，首命中冻结，按最早过期通道限制发布|跨设备校时、真实硬件重连待验证|
|A12|主模型原生听音|主机可为精确 provider/model 注册 WAV `input_audio` 适配器，协议与撤销已测|当前 DSH 会话 `nativeAudio:false`；没有原生音频模型实测|
|A13|韵律|输出基频候选范围、变化、静默间隔和脉冲频率|不推断情绪或真实说话意图|
|A14|方向估计|已知双麦间距下做延时相关；合成左右延迟和拒绝条件通过|真实双麦标定、多径干扰；不估距离|
|A15|语音播报|`/pulse speak 文字` 或 `/pulse voice` 后由主模型播报一次。仅采集测试面板自己的进程，检测到发声与停止回执|长句、不同系统音色|
|A16|双向语音|播报时屏蔽语音操作，检测到不同话语可中断并要求重述，结束有 450 ms 保护期|仍非全双工声学回声消除；真人重叠说话待测|

**首个验收问题：** 你让 Pulse 关注 A，B 却发出和 A 完成时一模一样的“叮”声。它能不能说清“听到了什么、来自哪里、是否足以说明 A 完成”？

## 2. 核心必建与按需必建

|层次|底座必须提供|由主模型按任务选择|
|---|---|---|
|感知|列出可用来源、可读内容、来源范围和时效；区分用户指令与环境证据|文字、画面、声音可以单独使用或组合；UIA、DOM、OCR 等作为补充|
|时间与中断|统一事件时间、标记任务和来源代次、丢弃失效结果，停止不依赖模型响应|单次读取、发生变化时通知、短时 `watch`；需要时才保存本轮状态|
|推理与扩展|让主模型读写方法、检查样例、试跑、看失败证据、复用或回退|直接理解、临时函数、已有技能、本地模型、跟踪、运动预测、肌肉记忆|
|反馈与验证|分开呈现观测事实、推断、尚缺的证据；旧授权不能随方法保存|文字、标记、可选语音；本阶段只核验判断，不新增业务派发|

例：问“刚才有声音吗”可只听声音；问“进度条是多少”可只读画面或文字；问“A 是否处理完成”时，声音可触发复核，需要目标任务自己的完成状态才能下结论。无需每次都开启所有通道。

## 3. 分阶段检查表

原计划门槛保留在下表。[本次实测与复算](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/README.zh.md)：C0/C1 在自有进程验证，C2 部分达标，C3 已做受控联动与主模型按需选通道检查，C4 按模型和硬件单列。设备未测及单类未达标不能用总体分数替代。

|检查点|怎么检查|通过条件|交付证据|
|---|---|---|---|
|C0 · 统一来源与时钟|用自绘测试窗、模拟文本事件、合成短音建立同一任务；注入乱序、传输阻塞、换窗、断流和中途停止|能还原发生顺序；时间范围重叠且无法确定顺序时明确报不确定。旧代次结果被采纳 0 次；收到停止至本地旧代次失效 P95 ≤ 50 ms|来源清单、事件时间线、延迟分布、失败片段|
|C1 · 区分音源|两个自有测试应用播放相同音色，分别测试系统混音、指定应用和麦克风路径；仅使用测试信号|目标音可检出，非目标音不能归给目标。切换设备或应用后原绑定失效；不支持指定来源时不可静默改采混音|分来源计数表、错归样例、可用与不支持的环境清单|
|C2 · 从声音提取事件|用没参与调试的提示音、警报、敲击、语音、安静与混合噪声做盲测。按原始录音或音源拆分，不能把同一录音切片后分到两组|建议已知事件各类精确率和召回率均 ≥ 90%；未知声误判成已知事件 ≤ 5%。单列安静时每小时误报、漏报和事件起点误差|混淆矩阵、误报与漏报清单、设备与负载说明|
|C3 · 多模态与主模型调度|同种子比较文字、画面、声音、按需组合。含先响后完成、只响未完成、静默完成、另一应用发声、回放“停止”、用户改口|建议明确完成样本检出率 ≥ 95%；误报完成、把应用音当指令、使用过期证据均为 0 次。声音不够时允许回答“待核实”。无需每项任务都创建技能或开 `watch`|分组对照、实际选择的来源和理由、主模型调用次数、成本及反例|
|C4 · 按需增强（必建）|分别验证原生音频模型、空间听觉、语音播报|逐项与简化方案对照；无对应模型或硬件时能明确降级。播报不能触发自身命令，关闭增强后原任务仍可用|各模块独立结论，不合并为总分|

## 4. 第一个可执行检查点：来源与时间

**条件。** 使用两个独立测试进程 A、B，一套合成短音、一套有独立真值日志的测试界面。测试时只给主模型当前允许的证据，不给播放脚本、答案或未来事件。先用合成信号验证，再单列真实设备复核，二者成绩不混合。

|测试情形|应当报告|不能据此推断|
|---|---|---|
|A 单独响，A 仍显示处理中|若能锁定来源，报告 A 发声；任务待核实|A 已经完成|
|只有 B 响，目标是 A|有独立来源时排除 B；只取得混音时报告来源未知|把声音归给 A|
|A、B 同时响|只报告能够分别验证的来源；无法拆分时保留不确定性|只凭当前前台窗口认定来源|
|A 静默完成|看到 A 的独立完成状态后可以报告完成|没有声音就一定没完成|
|先切换任务，再收到上一轮声音或画面|标记旧代次并舍弃，不影响新任务|把迟到的证据用于新任务|
|播放中收到停止，随后又有回包|记录停止时刻和失效时刻，忽略旧结果|把已经取消的判断继续报告为当前结果|

**首批执行。** 每类 20 回合，目标进程交替；Duplex 与固定 80 ms 各 120/120。指定树以外的同音干扰未误归给目标；切换与停止均返回取消。切换由测试宿主替换绑定，停止由宿主撤销，未模拟真人操作耗时。未打开用户系统混音或麦克风，尚不能认定设备级 C1 全部通过。

**短时读取。** [原合成对照](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/coverage/README.zh.md)与[04 实机](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/README.zh.md)分列。普通定时下两批液态净增 76、61 个短码；高精度唤醒下差值区间跨零。不把音源分离结果当作瞬间读回能力。

**[05 声文前兆](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/README.zh.md)。** 现场自绘画面与归档提示回放分开计量。主批与复验的 Dual1 声文相对仅图各少 2/1,024；提示一致不能证明它们仍领先于目标。未观察到净增时允许保留单路。该组不涉及真人麦克风、设备混音或新分类训练。

**C3 追加检查。** 先给每份提示关联独立任务与目标编号，再测同目标延迟和不同目标紧邻。对齐、只迟一路、同时迟到、缺失分别报覆盖、反向漏读与过期。未绑定的提示不得接续另一任务。

**[06 分镜回看](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/README.zh.md)。** 预览后用户在聊天框输入 `/pulse story`，可记录接下来的两秒。`pulse_story` 仅能读取这段历史；录音和文字来源不自动授权分镜。自绘窗首测及时 35/96，新增 46；复验及时 33/96，新增 50。主模型抽读 4 张图有 3 处待机误报，具体结果应再核对单格。

**[07 时间索引与局部](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/README.zh.md)。** 在 `/pulse story` 后加 `app` 只关联所选应用进程树的声音时间，加 `detail` 允许按格裁剪历史原像素。两者可同时启用。仅在覆盖合格时给出起点相差不超过 80 ms 的候选，缺测不等于安静。复验迟到事件 8 次均未误配，只有另一个进程发声的 4 段没有误报。

**[08 历史轨迹](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/README.zh.md)。** 采集前在分镜命令加 `track`，可指定起点格和图形。只用已采到的样本，遇遮挡、相似竞争或时间缺口便停止。近邻声音不补视觉空白，重选不把两段当作已核实的同一个业务对象。

**[09 历史状态与短期估计](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-state/README.zh.md)。** 主模型可用 `state` 查看对象状态。未完成帧不得参与，预测与后帧核验分开返回。已知断点后不再预测；外界变化可能早于结果可用，按软件回执、帧起点和可用时刻分别报告。复验未胜匀速，不用于动作。

**[10 动作后果与回执](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/README.zh.md)。** N18 受控实验以外观状态和候选动作预测位置。200 个留出快照逐分支检查 800 条路径。拒绝与已执行但无回执各 60 次，后者不能凭超时自动重发。90 组失效前缀拒绝推演，不计为防误触。

**[11 简化模型与回执](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/README.zh.md)。** 单时延估计按真实可用时间修正。两批 720 次请求，240 次已生效无回执，其中 70 次在 200 ms 仍未看到动作效果。画面与回执相悖时拒答；仅见运动变化不确认业务结果。

**[12 限时复查](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/README.zh.md)。** 同一授权仅消费一次。`review` 可在一次调用内检查 1–4 次，超时、错序或证据冲突时不返回旧值。两批比不复查多读到 24 条明确回执；预览流跳过早到样本和真实减少取图分开验收。

**[13 结果假设与独立对账](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/README.zh.md)。** 四状态分数只在没有通知的截点上比较。两批 96 对相同提示估计一致，复验不支持调温带来稳定收益。526 次未决中 334 次核实生效、96 次未生效，96 次仍无结论。

**[14 经验分区与换版失效](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/README.zh.md)。** 7,680 个模拟请求中，5,674 个早期没有通知、事后可核实。分应用和版本更新优于冻结参考率；减权没有稳定胜过仅按版本清空，校准误差仍需改善。

**[15 结构化来源、声音与恢复](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/README.zh.md)。** 真实 Edge 和测试应用共用一次性来源。多声候选不硬配；参考回放中 24 个叠声片段提示、24 个仅回声对照无误报。旧录音 270 条中的候选命中 195→200，真实设备和新语料仍待实测。

**[16 只读技能链](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/README.zh.md)。** 同一来源分步读取，重新核实身份和目标状态。120 条回放中 30 条完成、90 条正确交还。独立 Edge 页验证 48 次，浏览器未记任何熟练度。

**[17 候选补差复验](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/README.zh.md)。** 197 条新录音中，候选判对 150 条，现用 114 条。新增未知误报仍为 4/70，语音 25/50；只挑四法既有输出最多达到 27/50。仍需时域与独立来源训练。周期信号的两批新窗口表现改善，复验另加 0.5 ms 时差值区间跨零。

**[18 两种实时采样与语音补检](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/README.zh.md)。** 新组原声语音 37→39/64，时间顺序相比静态分帧统计补 1 又丢 1；加噪时两者都是 40/64。命中提示不构成口令。

**[19 语音区间与事件校时](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/README.zh.md)。** 18 dB 合成词的重合度均值提高到 0.804，6 dB 时只能检出 17/48。新组只补拒答时语音从 35→38/64，未知多类误报 7/64。结果限于公开录音及受控插入试验。

**[20 独立人声分支](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/README.zh.md)。** 新组共 224 条原录音。6 dB 合成词时间交叠从 18→30/48，0 dB 仅 6/48。时间窗不足和两路意见不一分别报告，空结果不能证明没人说话。

**[21 声音线索与外观复核](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/README.zh.md)。** 两轮新录音各 224 条，首轮自适应与并集无差别，补充组使用同窗弱证据未过门槛。合成词在 6 dB 下直接补报交叠 33/48，同窗复查 32/48。保留原始与增强的独立结果。

**[22 独立语音活动和定位](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/README.zh.md)。** WebRTC 的 20 ms 语音活动帧，在高噪声中可能长时间触发。原声弱支持可补充线索，但两批结果未达误报要求。另换背景与词的位置，6 dB 下用增强补报后再按收窄候选补缺，时间交并比 ≥0.5 的计数从 30/48 增至 33/48。正式回放保留各自区间，补缺策略只作实验。

**[23 持续噪声与实录反例](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/README.zh.md)。** 6 dB 合成空白的独立活动触发从 48/48 降到 3/48，真实背景与此前语音未见录音中未观察到稳定优势。同样 15 帧及 0.34 弱支持门槛下，五种条件合计配对少一次命中、多两次误报。正式回放只并列可选候选。

**[24 双声源混合](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/STEREO.zh.md)。** 使用已登记的 112 条公开人声录音，两两组合为 56 对。相同双路全部拒绝；理想的瞬时双路混合可分离，反射条件下 8 对变差。实验不等同于单麦克风分离、真人身份识别或转写。

**时间记录。** 每条证据带会话、任务代次、来源种类和标识、来源代次、序号、开始与结束时间、宿主收到时间、处理完成时间、发布时间、有效期和不确定范围。跨设备时先校准时钟；无法换算则标记未知。模型请求发出与结果返回单独记，不能观察的模型内部读取时刻不代填。停止信号到失效与发声到识别的延迟分开报告。

**检查结果。** 每回合保留预期、观测、判断、拒答原因、耗时和是否通过。分别统计正确、误报、漏报、超时和不可用，保留完整分母，按来源报告 P50/P95/P99、CPU、内存和请求次数。延迟改善不能抵消错归。音频短时缓冲与持久技能库分离；验收档案只保留可复算的测试信号、种子及必要日志。

## 5. 已有依据与复查入口

- [架构与已有执行门槛](REALTIME_AUTOMATION_PLAN_62.zh.md) · [Pulse 当前用法](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/README.md) · [工作交接](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-motor-memory/HANDOFF.md)。
- [本地语音入口](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/Studio.cs)负责中文口令、转写和一次播报。[模型规划器](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/planner.js)处理文字和可选图片；[独立感知入口](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/hub.js)提供声音、画面、控件名与面板状态。
- [Duplex 原研究](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-duplex/study/REPORT.zh.md)的 `dual1` 已移植为[可选本地策略](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/duplex.js)，只建议采样周期。原 `/pulse observe` 仍只给变化比例与采集耗时；新 `/pulse listen` 可单独选择通道。
- [主模型创作与修订验收](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/authoring/README.zh.md)可复用为 C3 的方法：冻结底座，再交给主模型一个没有预置解法的任务。
