# Pulse 多模态交互系统｜实施总计划与进度表

**状态基线：第 62 版 · 2026-12-24**　[现场验收](Pulse_现场验收_62.html)　[白皮书](REALTIME_AUTOMATION_PLAN_62.zh.md)　[151 张工作表](Pulse_实施进度总表_62.xlsx)　[自动采样复盘](Pulse_自动采样复盘_62.html)　[模型安装](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/MODELS.zh.md)　[公开版 preview.12](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.12)　[多模态检查](MULTIMODAL_CHECKPOINTS_62.zh.md)

**交付范围：18 项都要实现。** 核心必建 8 项，保证主模型可以按任务组织感知、决策和验证；按需必建 10 项，保证模型需要时能调用、任务不需要时能关闭。按需不等于可以省略。研究模型允许保留为对照；完成一种能力不等于强行部署所有候选权重。

## 先看什么

- 查当前能不能用：看[声音进度](#audio)和[多模态支持](#modal)。已实测仍要看测试范围，受控窗口不等同于用户应用。
- 查模型走到哪一步：看[模型进度](#models)。液态储备池、全参数液态训练与 Duplex 分开记录。
- 查谁负责、什么必须做：看[系统架构](#architecture)和[核心与按需](#scope)。
- 第 124 页逐帧看同貌替换和撤框，第 125 页比较前向线索、叠声和解释路径，第 126 页查旁路相减的收益和损失。
- 第53版新增[跨进程核验复盘](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-hybrid/Pulse_连续核验_53.html)：按场景查看服务重启、旧回执、缓存、序号和来源断开。
- 第54版补充来源撤销后的脱敏终态统计；preview.6 完整回归 358/358。
- 第55版见 [K477–K479](#metrics) 和 [E874–E882](#references)。第 127 页查原因码，128 页对比 27 个条件与处理动作，129 页区分回执与核验结论。
- 第 56 版见 [K480–K486](#metrics)、[E883–E894](#references)。第 130 页看整任务，第 131 页比较控制器中断，第 132 页列出 20 项后续验收。
- 第 57 版见 [K487–K490](#metrics)、[E895–E903](#references)。第 133 页看四种结算条件，第 134 页查逐文档证据，第 135 页核对换号与并发保护。
- 第 58 版见 [K491–K494](#metrics)、[E904–E911](#references)。第 136 页看双退出判定，第 137 页查逐份结果，第 138 页区分别名和同内容副本。
- 第 59 版见 [K495–K500](#metrics)、[E912–E922](#references)。第 139 页看路线，第 140 页看 CPU/CUDA 逐路线回执，第 141 页比较相同采样预算下的命中与漏检。
- 第 60 版见 [K501–K507](#metrics)、[E923–E938](#references)。第 142 页核对两批等预算结果，第 143 页按场景拆分，第 144 页核对 28 次自绘窗口运行。
- 第 61 版见 [K508–K512](#metrics)、[E939–E948](#references)。第 145–147 页核对交接步骤、拒绝条件和退出后的结果。
- 第 62 版见 [K513–K524](#metrics) 和 [E949–E966](#references)。第 148 页逐项核对 20 项工作，第 149 页比较实测依据，第 150 页查看实际长测数据。
- 18 项中 6 项限定实测、4 项已接入、8 项部分实现。第 62 版程序为 preview.12。

**当前最影响判断的十件事**

| 问题 | 现有证据 | 下一步 |
|---|---|---|
| 能把两个工作簿的变化交给同事吗？ | `/pulse handoff` 按编号和实例比较，在本机逐项选取差异并生成一份新 Word 文档。 | 暂限单页三列纯文本；不执行发送。 |
| 调快采样能捕获更多事件吗？ | 冻结后复验固定命中 226 次，两个自动模式为 208、207；CPU 面板为 46、41、40。 | 保持可选，先核对漏掉的事件和实际读取开销。 |
| 排序变了还会写到原来的行吗？ | 按记录键与实例重新匹配，不沿用原行号；4 轮均写入预期记录。 | 换业务结构和控件后重测。 |
| 文件已经保存，两个进程都退出怎么办？ | 两个进程重启后先查原意图和回执，4 份首次确认，4 份补发布后确认，8 份保持未决。 | 补应用崩溃、网络共享及真实业务服务验收。 |
| 值没变就能采用吗？ | 跨轮跳时 8 次都停止，旧版继续采用或比对。 | 原动作归属仍取决于独立应用回执。 |
| 核验超时表示写入失败吗？ | 不表示失败。检查原操作流水，主动停止后列表为空。 | 延迟与失联后的结算仍待测。 |
| 能识别外观相同的替身吗？ | 受信同窗记录路径在 16 个替换或容器变化窗口中均停止。 | 需要应用证据，不能从像素认定身份。 |
| 记录暂时消失时怎么办？ | 先撤框，保持条件不再累计；恢复时重新看证据。 | 目标代次改变就结束本轮。 |
| 方向能证明是谁说“停止”吗？ | 仅侧向停止词被挡住，同方向误停 112/112。 | 不用它代替停止键或鉴别说话人。 |
| 叠声处理可直接使用吗？ | 新增 224 个合成输入，研究候选误停 64 → 22。 | 反射和换位仍有漏停，保留研究状态。 |

**口径。** 已实测＝在注明范围运行过；已接入＝有入口，仍缺目标条件实测；部分实现＝有子功能或未过门槛；仅实验＝原型或离线对照；待实现＝目标链路未建；受条件限制＝缺模型、设备或运行条件。状态反映证据强度，不是完成百分比。

**名称。** “世界加 A”在现有材料中未找到同名产品。此处暂按 World＋Action（动作条件世界模型）单列 N18，同时保留 World 09（N17）和 JEPA / RSSM（N19），不把三个方向合并报进度。

**架构速读。** 用户目标 → 主模型选择来源 → Pulse 核对来源与时间 → 直接判断或调用算法 → 受控交互与回读 → 反馈给主模型。停止信号独立于模型等待。主模型可在需要时编写、修订、保存方法；可复用的是做法，不是上次授权。

<a id="audio"></a>

## 01　声音能力实现进度

按采集、理解、同步与回复查看 16 项听觉能力。A12 要区分模型原生听音与本机转写。

| 编号 | 能力 | 状态 | 入口或方法 | 已实现和已验证 | 下一步与验收边界 | 计划 | 证据 |
|---|---|---|---|---|---|---|---|
| A01 | 麦克风输入 | 已接入 | /pulse listen mic | 授权绑定默认输入端点；20 次错配均在激活前拒绝。 | 用指定实麦验证静音、拔插和重连。 | [R02](#delivery) | [E37](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/clock04.json) |
| A02 | 中文语音转写 | 已实测 | 本地中文语音 | Windows 口令和听写；内存合成“停止”已识别。 | 真人多口音、噪声下统计词错率和首字延迟。 | [R02](#delivery) | [E01](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/README.md) |
| A03 | 插话与停止 | 部分实现 | 双声道与旁声 | 前向独立目标停止 32/32；同方向旁声误停 112/112。 | 整段筛选漏掉重叠目标 32/32，不接实际停止。 | [R08](#delivery) | [E859](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/audio-audit.json) |
| A04 | 系统播放声 | 已接入 | /pulse listen mix | 默认输出端点切换检查已接；20 次错配均拒绝。 | 尚未实采用户系统混音，需独立设备验收。 | [R02](#delivery) | [E37](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/clock04.json) |
| A05 | 指定应用音频 | 已实测 | /pulse listen app | 按进程树和创建时间绑定；两自绘进程同音已测。 | 同进程标签页不可细分；另验子进程和外置音频服务。 | [R02](#delivery) | [E06](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/README.zh.md) |
| A06 | 能量与频谱 | 已实测 | 本地声学特征 | 每 16 ms 提取 7 个频带、能量和峰值，可送入 Duplex。 | 验采样率与增益变化，保证频带稳定且时间单调。 | [R02](#delivery) | [E32](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/acoustics.js) |
| A07 | 声音事件 | 已实测 | sample · event | 能捕获最后 10 ms，首个命中不被后续静音覆盖。 | 低噪 1 小时 0 误触；−66 dBFS 仍漏读，补实录。 | [R03](#delivery) | [E39](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/quiet03.json) |
| A08 | 非语音声音理解 | 部分实现 | 本地词表和逐类拒答 | 初测与补充各 224 条新录音；局部支持线索单独呈现。 | 补充四条件合计少误报 1 次，少检出 8 次，不替换标签。 | [R03](#delivery) | [E216](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/confirmation-results.json) |
| A09 | 音源归属 | 部分实现 | 进程树与多事件拒配 | 进程树只作来源范围；同窗近邻双声 24/24 未强配。 | 同进程的不同标签页与系统混音仍难归因。 | [R02](#delivery) | [E113](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/audio-score.json) |
| A10 | 短期声音记忆 | 已接入 | 本轮 PCM 缓冲 | 单次最长 3 秒，结束清空；不能倒查授权前的声音。 | 验证缓冲溢出、中断清理及跨任务不残留。 | [R02](#delivery) | [E32](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/acoustics.js) |
| A11 | 视听同步 | 部分实现 | 时效上界和竞争事件 | 多路关联报告候选数；24 个过期声音均未当作现场。 | 接入物理双设备，核对时钟漂移。 | [R02](#delivery) | [E113](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/audio-score.json) |
| A12 | 主模型直接听原音 | 受条件限制 | WAV · input_audio | 精确模型路由和撤销已用模拟 SDK 核对；本会话原音路由关闭。 | 用真实兼容模型核验收音、撤销和切换；不支持时退到特征。 | [R08](#delivery) | [E33](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/chat-audio.js) |
| A13 | 韵律与停顿 | 部分实现 | 音高、中位数与停顿 | 24 个合成片段的音高中位数最大误差 1.62 Hz，80 ms 停顿可分辨。 | 需真人标注语料验证韵律，不从音高下情绪结论。 | [R08](#delivery) | [E113](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/audio-score.json) |
| A14 | 空间听觉 | 部分实现 | 双麦方向稳定性 | 56 对公开双源录音，按混合距离和反射分别测分离。 | 同路输入拒绝；真实设备未验。 | [R08](#delivery) | [E287](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/stereo.json) |
| A15 | 语音播报 | 已实测 | /pulse speak 或 voice | 面板实际出声，进程回环测到语音，停止回执通过。 | 补长句、多音色、设备切换与中断延迟。 | [R08](#delivery) | [E06](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/README.zh.md) |
| A16 | 实时双向语音 | 部分实现 | 双麦方向与后置解释 | 12 次模拟管道试验，可选解释路径实际调用 5 → 1。 | 没有连接真实麦克风和模型服务。 | [R08](#delivery) | [E857](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/pipe.json) |

<a id="models"></a>

## 02　模型、算法与研究进度

第 60 版在手选之外增加两个按画面和开销切换的入口。它们复用锁定权重，不另计模型方向；主动选择不代表已验证业务收益。

第 59 版将 N09–N14、N16、N17、N20、N21 的采样路径由“仅实验”调为“已接入”。指开发候选可主动选择并在 Windows 面板上生效，不说明全部研究设想均已完成，也不表示默认启用。

模型名称相似并不等于同一实现。N07 的混合骨干与 N21 的 Hybrid 1.1 是两个实验。跨报告的“代价 ms”通常含漏检罚值，不能当作真实响应时延排名。

| 编号 | 模型或算法 | 状态 | 负责什么 | 已实现和已验证 | 下一步与验收边界 | 计划 | 证据 |
|---|---|---|---|---|---|---|---|
| N01 | 当前会话主模型 | 已实测 | 理解任务、选源、编写和修改扩展 | 36/36 陌生布局符合预期；能读失败记录、重绑与回退。 | 在新应用上完成一次冻结底座后的独立适配。 | [R05](#delivery) | [E04](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/authoring/README.zh.md) |
| N02 | 前缀预读网络 0.2 | 已接入 | 从文本分片预测何时提前读控件 | 8,000 条独立合成流；分区综合代价比原网络低 1.04 / 1.02 ms。 | 慢流多等 0.57 ms；先测实际预读成本。 | [R06](#delivery) | [E133](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/prefix-score.json) |
| N03 | 固定 80 ms 与传统自适应 | 已实测 | 均匀读取、变化量与预算反馈 | /pulse uniform、servo 可用。固定不按前兆调时，但也能采音和读 UIA。 | 保留统一预算的基准及设备不可用时的退路。 | [R01](#delivery) | [E10](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/results/SERVO.zh.md) |
| N04 | 液态储备池 0.3 | 已实测 | 8 维连续时间状态，建议读取间隔 | 试算区域事件，液态 160 ms 预测命中 4/18。 | 仅训练读出，预测不参与线上判定。 | [R01](#delivery) | [E633](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/final-forecast.json) |
| N05 | CT01 全参数液态 | 已接入 | CT01 · 可选液态回放 | 正式回放可选 ct01；分布变化时 128 条轨迹漏 79 个目标。 | 继续检验实际预览到达延迟；不替换现用调度。 | [R06](#delivery) | [E115](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/cadence-score.json) |
| N06 | Loop 02 闭环优化 | 已接入 | Loop02 · 闭环时钟回放 | loop02 已接；同样偏移条件漏 82 个，无前兆漏 11 个。 | 跨窗口和负载复验，保留固定及 CT01 基线。 | [R06](#delivery) | [E115](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/cadence-score.json) |
| N07 | Duplex Dual1 | 已实测 | 44 维声文、画面、历史输入 | 历史帧及时覆盖 78→90/100；新窗读码两批各净少 2/1,024。 | 分开报告覆盖和正确解码；改用新进程检验可迁移性。 | [R01](#delivery) | [E40](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/README.zh.md) |
| N08 | Duplex Dual2 | 已实测 | 双速局部与慢路径 | 常规与迟到代价 54.75 / 70.96，优于 EWMA。 | 固定 13 个时刻的离线合成对照。 | [R06](#delivery) | [E634](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/clocks.json) |
| N09 | LTC / CfC 液态时序 | 已接入 | /pulse model ltc、cfc · 4×4 亮度格 | CPU / CUDA 预览均有逐帧采纳。合成命中 76 / 86（各 168 次）。 | 只在手动选择后运行；旧实验另见原指标。 | [R06](#delivery) | [E915](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cpu.json) |
| N10 | GDN 增量记忆 | 已接入 | /pulse model gdn · 4×4 亮度格 | CPU / CUDA 预览均有逐帧采纳。合成命中 76（各 168 次）。 | 只在手动选择后运行；旧实验另见原指标。 | [R06](#delivery) | [E915](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cpu.json) |
| N11 | GRU / LSTM / Transformer | 已接入 | /pulse model gru、lstm、transformer · 4×4 亮度格 | CPU / CUDA 预览均有逐帧采纳。合成命中 79 / 72 / 83（各 168 次）。 | 只在手动选择后运行；旧实验另见原指标。 | [R06](#delivery) | [E915](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cpu.json) |
| N12 | Sync 04 | 已接入 | /pulse model sync · 4×4 亮度格 | CPU / CUDA 预览均有逐帧采纳。合成命中 96（各 168 次）。 | 当前未在面板接入真实音频和文本。 | [R06](#delivery) | [E915](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cpu.json) |
| N13 | Gate 05 三专家 | 已接入 | /pulse model gate · 4×4 亮度格 | CPU / CUDA 预览均有逐帧采纳。合成命中 97（各 168 次）。 | 只在手动选择后运行；旧实验另见原指标。 | [R06](#delivery) | [E915](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cpu.json) |
| N14 | Value 06 反事实价值 | 已接入 | /pulse model value · 4×4 亮度格 | CPU / CUDA 预览均有逐帧采纳。合成命中 104（各 168 次）。 | 只在手动选择后运行；旧实验另见原指标。 | [R07](#delivery) | [E917](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/paired.json) |
| N15 | Dynamics 07 · PLL＋液态 | 已实测 | 周期与残差预测 | 新增自动找格分支。主试验及时 211/358，指定起始格 203/358。 | 与人工指定优劣未定，分清位置与节奏。 | [R06](#delivery) | [E186](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/README.zh.md) |
| N16 | Vision 08 · ResNet＋LTC＋GDN | 已接入 | /pulse model vision · 48×32 缩略图 | CPU / CUDA 预览均有逐帧采纳。合成命中 79（各 168 次）。 | 只在手动选择后运行；旧实验另见原指标。 | [R04](#delivery) | [E916](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cuda.json) |
| N17 | World 09 · 状态世界模型 | 已接入 | /pulse model world · 48×32 缩略图 | CPU / CUDA 预览均有逐帧采纳。合成命中 86（各 168 次）。 | 仅估计观察时刻，不代表业务动作后果。 | [R07](#delivery) | [E916](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cuda.json) |
| N18 | World＋Action · 动作条件 | 部分实现 | 业务因果与终态 | 16 对观察一致，真实来源不同；累加不能按数值认定。 | 可记录目标满足，不据此训练动作成功。 | [R07](#delivery) | [E742](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/outcome-preview.js) |
| N19 | JEPA / RSSM 路线 | 部分实现 | 隐表征与随机先验多步展开 | 已训练无辅助、图块、隐空间、随机先验四条路线；比较三档预测。 | 只验单种子受控特征，非通用 JEPA/RSSM。 | [R07](#delivery) | [E117](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/forecast-score.json) |
| N20 | Filter 1.0 · 神经卡尔曼 | 已接入 | /pulse model filter · 48×32 缩略图 | CPU / CUDA 预览均有逐帧采纳。合成命中 110（各 168 次）。 | 本轮合成领先；仍需独立实窗与负载对照。 | [R07](#delivery) | [E917](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/paired.json) |
| N21 | Hybrid 1.1 · GRU→EKF | 已接入 | /pulse model hybrid · 48×32 缩略图 | CPU / CUDA 预览均有逐帧采纳。合成命中 99（各 168 次）。 | 相关提示 61/84，无关提示 38/84，保持可选。 | [R06](#delivery) | [E915](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cpu.json) |
| N22 | YAMNet＋本地词表 | 已实测 | 521 类声音候选、小词表与未知类 | 保留原局部与增强检测，另列抑制后活动。 | 独立留出为官方 dev 未用子集。 | [R03](#delivery) | [E261](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/voice.json) |
| N23 | 视觉模型与本地跟踪 | 部分实现 | 滚动、重排和同形替换核对 | 终版位置争用由 49 次降为 0，第三个目标在 52 帧都能跟随。 | 同貌替身 90/90 次误续，不可核实身份。 | [R04](#delivery) | [E609](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/summary.json) |
| N24 | Reflex 反应与抖动基准 | 部分实现 | 输入时效压力重放 | 持续预览匀帧与主动单帧试跑分别测试。 | 未推进到通用游戏控制或玩家对照。 | [R10](#delivery) | [E657](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/paired.json) |

<a id="architecture"></a>

## 03　系统架构与数据流

S01–S05 组织意图与证据；S06–S09 由主模型选择；S10–S11 负责交互、复核和反馈。

| 编号 | 层次 | 负责方 | 输入 | 输出与去向 | 当前边界 | 证据 |
|---|---|---|---|---|---|---|
| S01 | 意图与中断 | 主模型＋本地停止 | 用户目标、改口、停止信号 | 确定任务范围和任务代次；停止优先于模型返回。 | pulse_control；本地命令可独立用。 | [E03](REALTIME_AUTOMATION_PLAN_62.zh.md) |
| S02 | 主模型编排 | 当前会话主模型 | 目标、来源、技能与复核反馈 | 可逐项判断或采用版本固定的只读技能组合。 | 不继承上次授权。 | [E124](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/README.zh.md) |
| S03 | 来源与权限 | Pulse 宿主 | 会话、工作区、数据源和标识 | 产生一次性来源；换目标、过期或停止时撤销。 | 用户开放范围，模型可以缩小范围。 | [E01](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/README.md) |
| S04 | 感知与投影 | 文字／视觉／听觉／结构适配器 | 可见控件、画面、音频与应用结构 | 统一输出带来源、时钟与缺失状态的证据。 | DOM 和应用读取已接入，视觉仍可独立使用。 | [E110](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/host-check.json) |
| S05 | 时间和采样 | 统一时钟＋调度器 | 到达、年龄上界、预算和前兆 | 可选固定、传统、液态、双速和时序对照。 | 新三项限回放；无权重可降级。 | [E121](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/release.json) |
| S06 | 本地感知模型 | 本地引擎与主模型提供的算法 | 当前观测及短期历史 | 提取声音、变化中心、候选位置和短时趋势。 | 算法不直接获准点击或填写。 | [E29](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/timeline.js) |
| S07 | 世界状态与候选动作 | 状态估计与复查 | 已到达的证据、历史、候选动作 | 估计多步走势；证据过期时交还。 | 相位和经验均不进入操作授权。 | [E117](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/forecast-score.json) |
| S08 | 编程和短期记忆 | 隔离执行器 | 已验证子技能与驱动 | 每步重新观察，等待只保留本步短期记忆。 | 整链 2–4 个子步骤，最多 4 次观察。 | [E128](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/quickstart.mjs) |
| S09 | 长期技能与熟练度 | 工作区技能＋独立示范统计 | 已核实的读取序列和场景 | 连续三份新凭据且跨两会话才建议草稿。 | 未自动采用；不同版本的实绩分开记。 | [E127](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/practice.json) |
| S10 | 交互与结果回读 | 宿主与应用适配器 | 操作意图、当前行与独立流水 | 先复读来源，逐笔落意图，再保存重开和查账。 | 不继承旧确认；无流水不得重发。 | [E885](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/handoff-ledger.js) |
| S11 | 反馈与再决策 | 主模型＋面板 | 结果、异常、证据缺口、用户改口 | 文字、视觉标记或语音反馈；需要时返回 S02。 | 播报独立授权；错误和暂停均回报。 | [E01](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/README.md) |

<a id="scope"></a>

## 04　核心与按需能力清单

18 项全部必建。核心必建保证通用机制；按需必建保证能力可调用、可关闭、可回退。只有启用时机不同。

| 编号 | 交付能力 | 建设类别 | 状态 | 当前范围 | 还要实现或验收什么 | 计划 | 证据 |
|---|---|---|---|---|---|---|---|
| B01 | 主模型理解与决策 | 核心必建 | 已实测 | 主模型按目标选取证据、解释和编排。 | 复核新任务、改口及模型切换后的适用范围。 | [R05](#delivery) | [E04](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/authoring/README.zh.md) |
| B02 | 统一感知接口 | 核心必建 | 已实测 | 分列单帧、复查、连续疑似恢复和中断，返回上次选路原因。 | 连续恢复是复查的子集；不代表应用已确认。 | [R05](#delivery) | [E461](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/review-budget.js) |
| B03 | 统一时间轴与来源 | 核心必建 | 部分实现 | 远端时钟包络按授权保留，独立进程 60 次、异常 5 类。 | 异机、断网和多设备校时待验。 | [R02](#delivery) | [E960](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/clock.json) |
| B04 | 动态感知调度 | 核心必建 | 已实测 | 2 个自动模式在自绘窗口实际变速 204、194 次。 | 同 87 个事件，命中 41、40；固定 46。 | [R01](#delivery) | [E929](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/accepted.json) |
| B05 | 多模态关联与复核 | 核心必建 | 部分实现 | 已授权结构和文字连续两读，图标与同名替换 40 例。 | 不提供操作权限，无法确认时放弃。 | [R05](#delivery) | [E956](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/edge.json) |
| B06 | 扩展创作与版本管理 | 核心必建 | 已实测 | 按剩余列歧义选 4 组预试数据生成读取修订，重开再验。 | 只改隔离副本；缺关键区分记录时拒绝生成映射。 | [R05](#delivery) | [E745](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/layout.json) |
| B07 | 状态、取消与恢复 | 核心必建 | 部分实现 | 回执备份仅恢复历史；跨任务额度、停止和崩溃回滚。 | 还需异机接管、真实存储故障和掉电。 | [R09](#delivery) | [E951](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/test/business.test.js) |
| B08 | 交互执行与验证 | 核心必建 | 部分实现 | 原生工作簿 UI 可在发布前取消；提供受信库事务回执适配器。 | 尚需第三方业务方的原生操作号。 | [R09](#delivery) | [E949](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/business.js) |
| B09 | 文字与结构化通道 | 按需必建 | 已接入 | 隔离 Edge 64 次，16 次正常或重排通过、48 次异常交还。 | 不支持无可靠目标键的任意网页。 | [R04](#delivery) | [E238](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/edge.json) |
| B10 | 图像、视频与视觉跟踪 | 按需必建 | 部分实现 | 场景最长 60 秒；实测 720 帧，遮挡后按新片段重建。 | 不能据外观恢复身份；现场长视频需另验。 | [R04](#delivery) | [E957](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/scene.json) |
| B11 | 听觉、语音和对话 | 按需必建 | 部分实现 | 转写事件插话保护，双麦正负时差变化撤回确定性。 | 未验真人多人混响与端到端打断。 | [R08](#delivery) | [E958](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/turn.json) |
| B12 | 连续观察和视觉短期记忆 | 按需必建 | 已实测 | 同窗记录缺失和歧义均中断计时，恢复后重新积累。 | 正式正常窗 4/4；仍须扩大场景族。 | [R05](#delivery) | [E852](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/timing.json) |
| B13 | 本地小模型与预读 | 按需必建 | 已接入 | 13 条手选、两种自动；渲染帧六策略等读数对照。 | 不同样本排序不同，保留默认。 | [R06](#delivery) | [E961](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/page.json) |
| B14 | 固定、液态与 Duplex | 按需必建 | 已实测 | 相同采样预算，双速在两批新时序均低于独立骨干。 | 仿真代价不等同于应用接收时间。 | [R01](#delivery) | [E634](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/clocks.json) |
| B15 | 运动预测与世界模型 | 按需必建 | 部分实现 | 学习受控离散状态路径，24 步结果与预测一致。 | 不等于通用世界模型或业务完成证明。 | [R07](#delivery) | [E955](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/generalization.json) |
| B16 | 肌肉记忆与技能连招 | 按需必建 | 部分实现 | 可用独立验证样例生成建议；阻断旧路后必须重读确认。 | 还缺任意软件迁移和真人纠错。 | [R09](#delivery) | [E954](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/field.js) |
| B17 | 应用驱动与专用算法 | 按需必建 | 已接入 | 工作簿 3–12 列，订单别名、附加列和 Word 输出核验。 | 不支持任意格式和共享卷。 | [R05](#delivery) | [E953](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/delivery.json) |
| B18 | 专项压力与回归测试 | 按需必建 | 已接入 | 按版本复测源码、npm、独立 ZIP，计时试验分开。 | 异机和真实长期运行仍待验。 | [R10](#delivery) | [E965](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/validation.json) |

<a id="modal"></a>

## 05　当前多模态支持程度

从使用者视角看能读什么、能否单独调用，以及什么情况仍需补证据。声音细项沿用 A01–A16。

| 编号 | 输入或输出 | 状态 | 使用方式 | 支持到什么程度 | 主要缺口与下一步 | 计划 | 证据 |
|---|---|---|---|---|---|---|---|
| M01 | 用户文字输入 | 已实测 | 聊天与面板输入 | 输入任务、改口或停止；面板规划按需调用主模型。 | 检查长指令、分片修订及插话后旧意图失效。 | [R05](#delivery) | [E01](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/README.md) |
| M02 | 界面控件文字 | 已实测 | listen text | 读取最多 8 个可见可用控件名，非整屏全文。 | 滚动、虚拟化、缺失、重名和密码框分别验证。 | [R04](#delivery) | [E06](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/README.zh.md) |
| M03 | 屏幕文字 OCR | 已接入 | 文字查找／vision | 按需 Windows OCR，单一短语匹配后在下一帧重查字形。 | 同图重放已改善双文字漏读；未证明通用文字准确率。 | [R04](#delivery) | [E300](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/ocr.json) |
| M04 | 截图与关键帧 | 已实测 | sheet／zoom／crop | 同一帧比对软件位图和 D3D11 读回，含偏移区域。 | 本机受控窗口，仍需复杂渲染验证。 | [R04](#delivery) | [E372](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/offset.json) |
| M05 | 无文字视觉定位 | 已实测 | 画面选区与历史轨迹 | 终版可评位置 1,576/1,630，局部遮挡 17 次都有线索。 | 局部线索不返回位置。 | [R04](#delivery) | [E610](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v101) |
| M06 | 轻量画面变化 | 已实测 | listen view／observe | 单次事件逐条看更新，16 ms 快闪回归通过。view 为 4×4 亮度格。 | 实际没取到的帧无法恢复；补微小目标与跨应用测试。 | [R01](#delivery) | [E34](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/README.zh.md) |
| M07 | 连续画面与视频 | 部分实现 | 连续观察与结构差分 | 校准首组后，固定时限内不会重复补取旧槽。 | 稳定性不等同于跨段身份关联。 | [R04](#delivery) | [E654](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/Studio.cs) |
| M08 | 运动与时序预测 | 部分实现 | 多步相位与时序预测 | 逐帧预测未来 160 或 320 ms 的条件满足事件。 | 比较误报、漏报和概率误差，不代替实测。 | [R07](#delivery) | [E633](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/final-forecast.json) |
| M09 | 麦克风语音 | 已接入 | A01–A03 | 口令、听写和插话路径可用；新声学路径未实录用户麦克风。 | 按真实设备测语音识别与停止，不混用合成成绩。 | [R02](#delivery) | [E02](MULTIMODAL_CHECKPOINTS_62.zh.md) |
| M10 | 系统与应用声音 | 部分实现 | 声音来源与质量标记 | 应用声仅归属进程树，明确缺测、过弱和削波。 | 系统混音实录和真实音源热切换待测。 | [R02](#delivery) | [E113](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/audio-score.json) |
| M11 | 环境与非语音事件 | 部分实现 | 非语音分类与拒答 | 对照原活动和频谱抑制后的局部声学范围。 | 真实背景与合成白噪收益明显不同。 | [R03](#delivery) | [E262](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/voice-matched.json) |
| M12 | 方向与韵律 | 部分实现 | 方向与韵律质量 | 在两路人声混合上加入近同向、反射和同路输入对照。 | 只做模拟，真实声源位置未知。 | [R08](#delivery) | [E287](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/stereo.json) |
| M13 | 原生音频模型 | 受条件限制 | A12 | 当前模型可用文字和声学摘要；直接听 WAV 仍缺真实路由。 | 明确区分“已转写”和“模型直接听过”。 | [R08](#delivery) | [E33](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/chat-audio.js) |
| M14 | 语音输出与打断 | 部分实现 | 方向证据与独立滤波 | 研究相减追加组 224 条，误停 64 → 22，命中保持 57。 | 同方向无改善，不能用于身份或实时命令。 | [R08](#delivery) | [E860](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/sep-extra.json) |
| M15 | UIA 与结构化状态 | 已实测 | 读控件／state／读表 | UIA 是可选增强，适配器必须提供稳定记录标记。 | 无控件应用可直接使用纯视觉。 | [R04](#delivery) | [E283](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/marked.json) |
| M16 | 浏览器 DOM 与应用 API | 已实测 | 结构与业务双读 | 按页面来源与业务实例比对；错版、换页、遮挡阻断。 | 须有稳定标识，不解析任意页面语义。 | [R04](#delivery) | [E790](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/formal.json) |
| M17 | 多模态时间同步 | 部分实现 | 跨来源和跨轮顺序 | 拒绝早于本次请求的采样与跨轮不相容的偏移区间。 | 不证明服务真实性，设备时钟需独立标定。 | [R02](#delivery) | [E877](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/b08-audit.json) |
| M18 | 多模态联合判断 | 部分实现 | 同窗实例与前向声学 | 记录变化可拒绝同貌对象；双麦方向支持仅限片段。 | 普通应用不一定具备同窗记录接口。 | [R05](#delivery) | [E841](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/SOURCES.zh.md) |
| M19 | 通道选择与事件触发 | 已实测 | sample、watch、review | 先看已授权的趋势和位置，再按时间条件在面板提醒。 | 受限句式，不能唤醒后台模型。 | [R05](#delivery) | [E620](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/README.zh.md) |
| M20 | 跨任务记忆与恢复 | 已实测 | 跨轮短期核对 | 切换服务和观测序号重置后不能沿用旧选择。 | 只限会话和试验服务。 | [R09](#delivery) | [E835](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/audit.json) |

<a id="delivery"></a>

## 06　分阶段实施与检查点

P0 先补可信读数，P1 拓展能力与模型，P2 验收长期任务和恢复。优先级表示先后，所有项目均须落实。

| 编号 | 优先级 | 工作包 | 前置关系 | 要交付什么 | 验收条件（计划值） | 保留材料 |
|---|---|---|---|---|---|---|
| R01 | P0 | 响应时效 | 固定模板冷启 | 在同一批历史帧测新进程就绪与首对外观。 | 补真实采集到绘制以及一般纹理、角度和缩放。 | K408–K409 |
| R02 | P0 | 真实音源与时钟 | 声源与时钟 | 60 次同机探测，校时区间失效后需重新授权。 | 异机、断网及实麦校准。 | K520、K522 |
| R03 | P0 | 人声与噪声 | 独立比较 | 抑制持续背景后独立显示候选，不替代原始标签。 | 真实已知类精确率、召回率各 ≥90%，未知误报 ≤5%。 | K152–K154 |
| R04 | P1 | 无控件视觉 | 长时外观候选 | 60 秒 720 帧，4 次长遮挡后重建片段。 | 不同应用和同貌遮挡。 | K519 |
| R05 | P1 | 主模型按需组合 | 有证据的两读筛选 | 标签、角色、键与实例在只读授权内核对。 | 更多语言和实际界面。 | K517 |
| R06 | P1 | 按任务择优 | 等预算实测 | 已复测真实 Edge 渲染帧，未重复为普遍优势。 | 异机和真实运行代价。 | K521 |
| R07 | P1 | 世界模型与动作条件 | 动作条件建议 | 12 份新订单逐步核验 24 次状态预测。 | 未见软件和随机结果。 | K518 |
| R08 | P1 | 原音与双向语音 | 插话与声源变化 | 播报时插话只可中止。方向变化不识别人。 | 真人同向与扬声器回声。 | K520 |
| R09 | P2 | 操作后独立回读 | 本机应用回执 | 落盘和事务提交前后独立核对，未确认不重发。 | 原生业务服务与跨机接管。 | K513–K516 |
| R10 | P2 | 整体验收与发布 | preview.12 | 独立运行环境、回退、同机长测分开记录。 | 新设备及长测终点。 | K523–K524 |

<a id="metrics"></a>

## 07　关键数据与验收口径

先看在有效期内读对多少，再看延迟和资源。合成、离线回放、受控窗口与真人实机不得合并计分。

| 编号 | 指标 | 测试范围 | 当前结果 | 解释与限制 | 下一次怎么验 | 证据 |
|---|---|---|---|---|---|---|
| K01 | 短时信号覆盖 | 原合成轨迹，短于 80 ms | 固定 323/482；Duplex 402/482 | 仅 Duplex 119，仅固定 40，皆漏 40。净多 79 个。 | 同预算实机再测，采到还要读对。 | [E07](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/coverage/README.zh.md) |
| K02 | 等预算总覆盖 | 原合成轨迹，每段 13 次 | 固定 1,315/1,493；Duplex 1,404/1,493 | 全部漏读 178→89；提升 5.96 个百分点。 | 分时长和前兆强弱；不能代替实机结论。 | [E07](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/coverage/README.zh.md) |
| K03 | 短时读码 · 有前兆 | 现版 JS，目标短于 80 ms | 固定 560/1,120；Duplex 680/1,120 | 前兆对齐组与纯视觉前兆组相同。 | 单独消融声音和文字；不把净增都归给声音。 | [E07](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/coverage/README.zh.md) |
| K04 | 短时读码 · 无前兆／错位 | 现版 JS，两个场景各 1,120 | 固定各 560；Duplex 分别 528、548 | 提前或延后读取也可能丢失信息。 | 检查有无必要切回均匀节奏。 | [E07](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/coverage/README.zh.md) |
| K05 | 持续信号与旧窗对照 | 现版 JS ≥80 ms；旧窗回放另计 | JS 固定 3,360/3,360；Duplex 3,216/3,360 | 旧窗口两组均漏 2/116；不能泛化为全面胜出。 | 同时保留固定胜出与双方都漏的例子。 | [E07](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/coverage/README.zh.md) |
| K06 | 应用音源隔离 | 自绘双进程，六类各 20 回合 | 固定与 Duplex 各 120/120 | 验证来源与持续状态。完成依据是控件名＋亮度。 | 不拿此指标证明短时可读性或音频语义准确率。 | [E06](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/README.zh.md) |
| K07 | 停止与失效 | 测试宿主撤销到读取结束 | P95：Duplex 4.38 ms；固定 4.47 ms | 不含人类反应时间或模型网络。 | 本地撤销 P95 ≤50 ms，旧结果误用 0。 | [E06](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/README.zh.md) |
| K08 | 小词表留出分类 | 52 条中排除 2 条重复，计 50 条 | 48/50；警报 4/5，敲击 6/7 | 提示音 12/12、合成语音 4/4、其他 22/22。 | 各已知类精确率和召回率 ≥90%；未知误报 ≤5%。 | [E31](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/profile03.json) |
| K09 | 主模型写代码再修订 | 36 个新布局，显式 JSON | 12 个应答全部正确，24 个正确暂停 | 宿主比较答案；旧版保留、依赖换版后复测。 | 换新任务；核心改动 0，失败证据可读可重放。 | [E04](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/authoring/README.zh.md) |
| K10 | 短期记忆 | 自绘轨迹正常 72，异常 72 | 保留记忆 72/72，清空后 18/72 | 其余异常和停止回合未交付旧结果。 | 换版、换源、停止、重开均不沿用失效记忆。 | [E05](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/streams/README.zh.md) |
| K11 | 世界状态预测 | World 09，遮挡期开启的 103 个分区事件 | GRU 漏检 21.68%；视觉 PLL 35.92% | 仅部分遮挡；全黑相位误差接近随机。 | 全体与分组分别报告；分区不是独立试验。 | [E18](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-world/REPORT.zh.md) |
| K12 | 真实视觉模型交接 | 12 次官方 Flash 图像请求 | 有效坐标 7/12；正例实际接续 5/9 | 3 个风险例未误接；与脚本模拟分开。 | 同时记录格式、选错对象、延迟过期和漏接。 | [E26](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/longwait/README.zh.md) |
| K13 | 普通计时器短时覆盖 | 首批，每策略 832 个短码 | 固定 210，液态 286，Duplex 221 | 液态独占 173，固定独占 97，双方漏 449。 | 消除时钟抖动后再判断策略差异。 | [E34](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/README.zh.md) |
| K14 | 相位加宽后独立复测 | 两种自绘界面，各档 104 个 | 短码固定 215，液态 276，Duplex 232 | 液态净增 61，Duplex 净增 17。 | 不能将普通唤醒的对照直接外推到精确模式。 | [E34](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/README.zh.md) |
| K15 | 精确唤醒短时读回 | 沿用 K14 任务，改变读取唤醒 | 固定 390，液态 408，Duplex 402 | 分别 46.9%、49.0%、48.3%，相对固定区间均跨零。 | 分别报告时钟和策略，不替换默认。 | [E36](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/paired03-score.json) |
| K16 | 面板实际间隔差 | 普通→精准，绝对误差 P50 | 液态 13.687→0.367 ms；Duplex 14.541→0.277 ms | 每模式约 3.2 秒。传统自适应 P95 反向增加。 | 长期重复测多种负载，单列能耗。 | [E35](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/panel01.json) |
| K17 | 过期与音源时钟 | 进程、错配与故障注入 | 目标 20/20；非目标误归 0/20；停止 P95 4.05 ms | 端点错配只测激活前拒绝，不等于实际麦克风采集。 | 用户指定设备后测试重连与来源选择。 | [E37](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/clock04.json) |
| K18 | 新集独立声音分类 | 官方评价集 270 个独立 ID | 旧版 158/270，候选 195/270 | 未知误判降至 2/70；警笛、语音召回下降。 | 保持旧版；增加录音、噪声与子类覆盖。 | [E38](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/sound-score.json) |
| K19 | 合成弱信号下限 | 1 小时低噪和 3 档各 100 声 | −40、−54、−66 dBFS：100、100、0 | 低噪误触 0；非真实房间实录。 | 校准阈值与背景噪声，兼顾误报。 | [E39](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/quiet03.json) |
| K20 | 历史流逐路消融 | Sync 25 批共 100 条 | Dual1 仅图 78，加文 90，加声 86，声文 90 | 在有完成帧的时序上核验及时覆盖，非读码。 | 区分已录提示与当前自然任务。 | [E41](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/sync-score.json) |
| K21 | 声文相对同权重仅图 | 新主批 1,024 个短码 | 433→431；补到 13，反向丢掉 15 | 35 轮改变了时刻，仅 14 轮改变短时结果。 | 计入漏读和过期；不按采样量判断收益。 | [E42](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/main01-score.json) |
| K22 | 提示抖动复验 | 不同说话人和种子，短码 1,024 个 | 464→462；补到 11，丢掉 13 | 95% 区间跨零；仅加声 461，单加文 465。 | 继续测试不同应用的有效提前量。 | [E43](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/repeat01-score.json) |
| K23 | 单次取帧的机会成本 | 主批第 3 轮 · 同一界面 | 从 640 提前到 592 ms，读到码 2，却漏掉码 3。 | 只改一个时刻也会产生得失。 | 新旧帧按目标和有效区间分别回读。 | [E44](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/changes.json) |
| K24 | 液态＋提示预读 | 提示对齐，主批与复验各 256 个短码 | 比液态多 19、23 个；只看文字也一样。 | 两路共同迟到时分别净少 2、8 个。 | 提示一致不保证及时；比较文字单独输入。 | [E40](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/README.zh.md) |
| K25 | 主模型撤回规则 | 新录制流 1,024 个短码，隔离回放 | 486→478，补 19、丢 27。未采用。 | 57 次共同迟到被否决，也否决了 16 次正常提示。 | 按目标身份区分相邻事件，不只记时间。 | [E46](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/guard02-score.json) |
| K26 | 首帧明暗择优 | 同任务 64 对，每种配色 512 个短码 | 原配色比液态多 1，换色后少 16。 | 两个区间都跨零，不能用主题推断最佳策略。 | 按任务证据选择，另测突然切换主题的回退。 | [E47](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/theme01-score.json) |
| K27 | 短时分镜补读 | 12 对自绘窗，各 96 枚短码 | 首测及时 35，新增 46，去重 81；复验 33＋50＝83。 | 事后补回不计即时响应。 | 按业务时限分开报告当前和历史证据。 | [E50](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/paired01-score.json) |
| K28 | 极短信号残余漏读 | 标称 16 ms，每批 24 个 | 首测 2＋12＝14；复验 0＋16＝16。 | 两批分别有 8 和 6 个未留下合格缓存帧。 | 保留不确定；评估事件帧源与局部裁剪。 | [E51](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/paired02-score.json) |
| K29 | 主模型看分镜 | 真实附件 4 张、22 格、132 个位置 | 129 个读对；3 个待机误读成信号。 | 小样本含同位置重复出现，不能外推业务准确率。 | 具体数字与当前状态分开核对，按格放大。 | [E52](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/blind-score.json) |
| K30 | 分镜的额外成本 | 固定 80 ms 预览，同种子复验 | 2 秒片段约 2.04 秒出图；单格中位 6.58 ms。 | 原生 CPU 用时中位 156→664 ms，含测试探针。 | 按需启用，检查负载突变与缩略图失真。 | [E51](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/paired02-score.json) |
| K31 | 原始局部保真 | 24 段 1440×800 自绘窗 | 对应 48 个目标，校验图案保留 48/48。 | 证明同帧可用，不是文字识别率。 | 滚动与低对比度另测。 | [E57](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/series02-score.json) |
| K32 | 小字抽读 | 4 张图、8 个八位数 | 仅总览均未确定；整格和局部均 8/8。 | 相同样本顺序展示，不宣称局部更准确。 | 新字体、汉字与相似编号盲测。 | [E58](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/series01-read.json) |
| K33 | 同窗声音时序 | 固定 ±80 ms 时间窗 | 提前 100 ms 组 8/8 邻近，提前 16 ms 组 7/8。 | 迟到 8/8 不配对，干扰进程 4 段未误归。 | 邻近只作线索，核对对象身份。 | [E55](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/series02-aligned.png) |
| K34 | 局部记忆成本 | 原尺寸 24 段，局部 146 次 | 行带中位 9.67 MiB，裁剪中位 5.66 ms。 | 组合模式帧间隔 25.46 ms，极短闪变仍会漏。 | 检查大面积运动和预算达限回退。 | [E57](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/series02-score.json) |
| K35 | 历史对象的连续运动 | 两批 16 段平移或缩放 | 检查中间帧 16/16 到达末帧，仅展示格 0/16。 | 同一跟踪器，稀疏大位移未单独调参。 | 分开测历史核对和实时执行。 | [E61](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/paired01-move.png) |
| K36 | 失配后的停止 | 两批 40 段可见风险 | 密集检查 40/40 在判定范围内停止，稀疏对照 18/40。 | 仅拼图格 22 段提前退出；两组风险后均无继续接框。 | 跨场景复核停止和重选。 | [E63](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/paired01-score.json) |
| K37 | 像素不足以判定身份 | 同位同形的逻辑替换 8 段 | 8/8 仍返回外观连续；身份均未确认。 | 独立标识不可从相同画面推断。 | 增加业务编号与原位复用回读。 | [E60](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/README.zh.md) |
| K38 | 轨迹复验延迟 | 新种子 32 段，历史查询 | 中位 867 ms，P95 1,594 ms；不含两秒采集。 | 本地历史复核，不作为点击时延。 | 控制工作进程与多尺度计算成本。 | [E64](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/paired02-score.json) |
| K39 | 80 ms 中心误差 | 首批 521 个可比点 | 候选含拒答回退 2.56 px，保持原位 12.26 px。 | 匀速外推 2.54 px，差值区间跨零。 | 仅做历史回放。 | [E68](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v87) |
| K40 | 独立种子复验 | 复验 519 个可比点 | 80 ms 平均 2.36 px，P95 6.62 px。 | 保持 11.89 px，匀速 2.35 px；未过门槛。 | 分别测转向与停走，不只看均值。 | [E69](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v88) |
| K41 | 采样完成前的盲区 | 遮挡与同形竞争 16 段 | 两批各 1 个截止点在遮挡已发生后仍给估计。 | 两次都无法核验；看到断点后停止。 | 区分窗口回执和采集完成。 | [E66](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-state/README.zh.md) |
| K42 | 状态与未来隔离 | 08 旧轨迹模拟延迟 16 ms | 1,216 次完整与截短输入一致；468 次中断后不估计。 | 缺原始完成时间，不计入正式误差。 | 不同延迟、丢包和抖动下复验。 | [E70](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-state/archived-score.json) |
| K43 | 同一快照分支 | 留出 200 组 × 4 条路径 | 复位内部状态与像素一致，2,400 次后帧位置独立核对。 | 仅自绘窗口逻辑时钟。 | 另一个可复位应用与墙钟延时。 | [E77](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/audit.json) |
| K44 | 动作条件末端误差 | 两批每批 400 条，300 ms | 平均 6.13 / 5.85 px，瞬时生效 12.69 / 12.96。 | 单系数对照 6.12 / 5.83，未胜。 | 保留简化基线，按故障拆分结果。 | [E75](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/repeat-score.json) |
| K45 | 候选动作离线排序 | 每批 90 个未拒绝快照 | 最接近目标线的选择 82/90、84/90。 | 含并列，未统计为操作成功率。 | 扩展到未见任务和可复核目标。 | [E74](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/hold-score.json) |
| K46 | 应用拒绝与回执缺失 | 600 次应用内按钮请求 | 60 次拒绝，另有 60 次已生效但回执缺失。 | 拒绝时误差范围覆盖 0/60。 | 建立执行、拒绝、未知状态复核。 | [E77](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/audit.json) |
| K47 | 动作前证据失效 | 遮挡、同形、换编号各 30 | 90/90 不给候选结果。 | 仅前缀测试，未派发操作。 | 测执行前状态变化与返回时超时。 | [E76](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/guard-score.json) |
| K48 | 共享响应时延 | 沿用 240 组拟合、80 组校准 | 动作响应 12 个系数改为一个 65.718 ms 时延。 | 只看初态时误差反而略高。 | 校准与动作语义另计。 | [E79](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/README.zh.md) |
| K49 | 按已知证据更新 | 第 200 ms 估计第 300 ms，两批各 360 次 | 双路 5.63 / 6.68 px，两点外推 8.47 / 8.00。 | 首批 18 次拒答按旧先验计误差。 | 按等待时间比较再观察收益。 | [E82](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v104) |
| K50 | 同规则消融 | 用旧系数更新位置 | 旧系数同规则为 5.96 / 6.28 px，两批互有胜负。 | 事后补充对照，不报告稳定超越。 | 后续继续保留低成本对照。 | [E85](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/matched.json) |
| K51 | 已生效但无回执 | 两批共 240 次此类操作 | 70 次到第 200 ms 仍未看到效果。 | 无回执不能当作明确拒绝。 | 优先复核延迟生效和静默拒绝。 | [E83](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/audit.json) |
| K52 | 时序与冲突 | 2,880 次截点复算 | 全部与只看已到达证据一致；720 错号、214 矛盾均拒答。 | 复用实采数据做的反例，不是新样本。 | 换应用和真实请求标识复核。 | [E84](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/stress.json) |
| K53 | 回执补读 | 两批共 576 次操作 | 按需拿到 280 条，与固定 100 ms 相同，较不复查多 24。 | 296 次仍未决，不能算作失败。 | 验证独立应用的回执标识。 | [E87](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/README.zh.md) |
| K54 | 等候与精度 | 200 ms 后决定是否再看 | 误差 2.78 / 1.66 px，不复查 8.21 / 9.66。 | 固定 100 ms 为 1.84 / 1.62，更准。 | 按错误代价评估是否应多等。 | [E90](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v77) |
| K55 | 追加观察数 | 共 576 个请求、5 种策略 | 按需 348 次，较固定少 228；平均名义等待 49.93 ms。 | 共享采集的回放不等于少抓图。 | 分开评估整窗和逐目标预算。 | [E89](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v76) |
| K56 | 实际按需读取 | 独立 36 对取图试验 | 含首次读取 54 对 72，平均工具调用 239 / 306 ms。 | 仅对主动取样的测试源成立。 | 更多设备与现场采集时钟。 | [E91](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/live-score.json) |
| K57 | 复查中断 | 复用 576 条记录注入异常 | 换目标 348 次、证据冲突 160 次均停止。 | 合成失效不计作新实机样本。 | 复测异步申请、变更与撤销。 | [E92](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/stress.json) |
| K58 | 无通知时的概率误差 | 两批共 2,450 个无通知截点 | 校准后 Brier 0.4265 / 0.4876；当前提示 0.4418 / 0.4921。 | 复验区间跨零，未满足双批门槛。 | 保留无记忆和不调温基线。 | [E98](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/second-score.json) |
| K59 | 相同前缀，通知不同 | 96 对 × 3 个相同截点 | 288 对概率逐项一致；没有从未来读回结果。 | 合成配对只验证信息边界。 | 更多不可区分的现实前缀。 | [E96](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/replay.html) |
| K60 | 未决的独立对账 | 380 ms 未决 526 条 | 500 ms 核实生效 334、未生效 96、未决 96。 | 每条只派发一次；未决不判作失败。 | 补第二个应用与更长等待。 | [E99](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/reconciliation.json) |
| K61 | 证据不一致 | 九类故障各 10 次 | 90 次均保留未决；仅缺通知的 10 次正常对照可核验。 | 故障注入与留出分开计。 | 原生标识、跨进程停止及重启。 | [E100](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/faults.json) |
| K62 | 高置信错误 | 最高概率至少 90% 的 523 个截点 | 首选状态仍有 54 次错误。 | 事后分析；截点并不独立。 | 防止阈值代替独立回执。 | [E101](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/diagnostic.json) |
| K63 | 分应用核实 | 2 批，7,680 次请求 | 早期未决 6,640；核实生效 3,108、未生效 2,566。 | 966 条仍未决，未当负样本。 | 复测延时及缺失分布。 | [E103](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/README.zh.md) |
| K64 | 经验学习误差 | 两批 2,783 / 2,891 条可评分 | 自适应 Brier 为 0.1987 / 0.2227。 | 冻结参考率为 0.2198 / 0.2375。 | 与四分类分数分开解读。 | [E105](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/second-score.json) |
| K65 | 版本隔离和减权 | 每批 20 条完整时间线 | 相对换版清空的两批区间均跨零。 | 减权的校准误差更高。 | 按环境变化类型决定减权时机。 | [E107](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/tables.json) |
| K66 | 错误来源和未来反馈 | 7,680 条独立重放 | 6,640 次错应用和等量提前反馈均被拒绝。 | 3,840 对同号请求，属于模拟应用。 | 复核原生业务键和凭据可用时间。 | [E106](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/isolation.json) |
| K67 | 旧反馈和重复核验 | 两批共 5,035 次更新 | 267 次旧版本到达隔离，6,088 次重复反馈未二次学习。 | 期末另有 552 条尚未送达。 | 跨应用版本切换与撤销回退复核。 | [E106](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/isolation.json) |
| K68 | 结构化来源 | 独立宿主，真实 Edge 与测试 API | 15 组通过，sample / watch / review 共用一次授权。 | 未访问用户业务页面。 | 补独立业务应用、子页面与跨域。 | [E110](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/host-check.json) |
| K69 | 重排、替换与错选 | 受控页面 6 类 × 8 次 | 滚动、重排各 8 次找回。4 类异常共 32 次停下。 | 需项目号和实例一致。 | 测无标识及多窗口场景。 | [E111](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/layout-score.json) |
| K70 | 核验经验与中断恢复 | 独立进程和测试数据库 32 条 | 16 条生效、16 条拒绝；无重复写入。 | 已核实序号可续查，5 类错误不更新。 | 业务回退和跨任务撤销。 | [E112](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/recovery.json) |
| K71 | 声音重叠与时间歧义 | 合成回声、叠声各 24 条 | 叠声 24/24，回声误触发 0/24。双声 24 组均未强配。 | 仅同步参考回放；不能下发命令。 | 实麦、真人与系统混音另验。 | [E113](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/audio-score.json) |
| K72 | 逐类拒答校准 | 320 开发，270 旧留出 | 干净 195→200；叠噪 168→173。 | 未过逐类门槛，不替换线上版本。 | 全新来源独立留出。 | [E114](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/vocabulary.json) |
| K73 | 真实入口与模型降级 | 4 个时钟分别移除权重 | 缺失均退回 80 ms；Dual1、Dual2 各 48 步与训练参考一致。 | 不把离线回放当作实机采样。 | 测时钟开销和真实新窗口。 | [E121](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/release.json) |
| K74 | 多步预测相位误差 | 旧窗口 32 组、640 个截点 | 随机先验 64 / 128 / 256 ms：0.110 / 0.139 / 0.200 周。 | 共享历史，单次训练；同组不是独立任务。 | 更换渲染器与随机种子。 | [E117](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/forecast-score.json) |
| K75 | 发布预算敏感性 | 8 个归档研究目录 | 固定轨迹重算，50 ms 再留 16 ms 时各组覆盖下降。 | 仅预算扣除，不改变原策略。 | 实际闭环采样须重新测量。 | [E118](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/budgets.json) |
| K76 | 历史可复核性 | 第 12–14 版各两批 | 恢复 29、31、19 项冻结依赖，原评分重算一致。 | 使用临时副本，不更新旧成绩。 | 新宿主的能力和旧分数分开看。 | [E120](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/audit-earlier.json) |
| K77 | 同序列复查 | 12 类各 10 条，120 条 | 仅看末帧误放 60；逐步与整链均误放 0。 | 正常 30，正确交还 90，不能当作 120 个任务完成。 | 增加陌生实例、改版和实时打断。 | [E125](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/paired.json) |
| K78 | 判定阶段调用量 | 相同 120 条输入 | 逐步调用 200 次，整链 120 次，减少 40%。 | 整链处理 250 份读数；不含授权和建链。 | 实测端到端耗时与主模型往返。 | [E125](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/paired.json) |
| K79 | 真实受控网页 | 8 类各 6 次 | 通过 12、异常交还 36、误放 0。P50 / P95 为 228 / 242 ms。 | 包含等待，不含首次取身份与模型推理。 | 补跨页面版本、不同渲染方式。 | [E126](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/edge-discovered.json) |
| K80 | 跨会话候选 | 3 个进程及独立样例库 | 5 条有效示范。1 次重复不新增，5 类冲突不累计。 | 符合门槛只建议，不直接采用。 | 引入独立第三方应用记录。 | [E127](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/practice.json) |
| K81 | 恢复及历史一致性 | 第 12 至 15 版 | 旧 49 个文件和 6 批历史评分复核通过。 | 恢复旧版仅在临时目录。 | 每版保留依赖与对应工具版本。 | [E129](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/compatibility.json) |
| K82 | 组合撤销与时效 | 子技能、驱动、组合和手动停止 | 4 类取消均终止第二次等待，超时保存不留成功示范。 | 验证只读复查，不代表写入回滚。 | 多用户持久后端与异常断电。 | [E124](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/README.zh.md) |
| K83 | 互补与反向损失 | 28 个配对对照 | 指定基线被补回、反向丢失及组内独有分开统计。 | 同一任务同一预算才可配对。 | 新来源确认收益分布。 | [E132](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/tradeoffs.json) |
| K84 | 周期修正 | 2 批自绘窗 2,151 个事件 | 优化比旧版低 4.13 / 3.01 ms，且少漏。 | 漏检罚 300 ms；每批 48 组，13 读。 | 实测不同进度几何及现场截止。 | [E135](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/second-clock.json) |
| K85 | 时钟与模型消融 | 只改提前量、方向或两者 | 仅提前到 14 ms 反而更差；两者合用才稳定。 | 事后分析与原比较分列。 | 关闭周期时回退。 | [E144](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/second-ablation.json) |
| K86 | 双速更新 | 每批 512 条新合成时序 | Dual2 每步较轻，任务代价差 +1.33 / −1.03 ms。 | 18 组校准选回原值，区间跨零。 | 事件触发慢分支再计算。 | [E136](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/second-duplex.json) |
| K87 | 新增声音 | 197 条不同源录音 | 现用 114，15 版 146，本版 150。未知误报 4/70。 | 警报及来电类数量不足。 | 补低信噪和独立新来源。 | [E138](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/sound-complete.json) |
| K88 | 语音可达上限 | 50 条新语音，4 套最终输出 | 事后并集上限 27，达到 90% 仍差 18 条。 | 只限制当前四种输出选择。 | 引入时间上下文与语音专用特征。 | [E138](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/sound-complete.json) |
| K89 | 分区预读 | 8,000 条新合成分片流 | 综合代价比原网络低 1.04 / 1.02 ms。 | 慢流空读降 463 次，等待多 0.565 ms。 | 对真实预检成本重新定价。 | [E133](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/prefix-score.json) |
| K90 | 混合时钟上限 | 572 个同目标事件 | 即便追回所有有帧未回执，380 对 408 仍少 28。 | 有补漏能力不表示能覆盖反向损失。 | 优先改选帧及噪声更新。 | [E139](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/sensitivity.json) |
| K91 | 受控连招 | 临时应用 12 类 × 12 | 完成 48，停止 72，拒绝 12，未决 12。 | 96 次实际字段写入，无重复和错对象。 | 在有原生键的独立应用复核。 | [E141](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/prefill.json) |
| K92 | 增量时钟开销 | 三权重、两批共 13,824 次 | 时刻全一致；中位 0.026 ms，P95 0.045 ms。 | 仅计算；复验若增加 0.5 ms 区间跨零。 | 测完整发布而非单步函数。 | [E140](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/runtime.json) |
| K93 | 实时读取 | 24 组 × 四种时钟 | 在 50 ms 内，周期 145/265，固定 113/265。 | 两批分别计分，汇总仅用于描述。 | 在非周期画面测降级与误识。 | [E148](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/README.zh.md) |
| K94 | 周期对固定 | 及时率百分点差 | 首批 +16.41 [0, 32.50]，复验 +8.03 [−2.19, 18.31]。 | 两个区间均未严格高于零。 | 更换源和时序，扩大独立组数。 | [E150](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/second-panel.json) |
| K95 | 等帧复核 | 首批 314、复验 310 读/策略 | 周期 73 / 72，固定 48 / 56。 | 截短尾帧，保留原分母。 | 同预算预分配，不事后截帧。 | [E157](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/cross-check.json) |
| K96 | 建议与回执 | 两种新策略，1,298 条记录 | 最终实现逐帧复算，建议时长和原因一致。 | 测试版回执不等于正式面板显示。 | 验证非周期与板式改变。 | [E159](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/replayed.json) |
| K97 | 事件双速 | 新时序 512 条 × 2 | 相对普通双速补 10 丢 8；复验补 14 丢 16。 | 代价差区间跨零。 | 按目标归属过滤变化。 | [E153](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/second-events.json) |
| K98 | 计算开销 | 同输入 1,024 段，不含抓图 | 慢更新少 38.2%，单步耗时较单速约少 12.6%。 | 单纯隔拍仍更省；不是任务总耗时。 | 按节省的预算测总延迟。 | [E154](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/compute.json) |
| K99 | 语音补检 | 原 197 条五类回顾 | 找回旧四法均漏的 2 条；语音 25→28/50。 | 加噪时未知误报 6→7/70。 | 区分未知与错判为已知。 | [E155](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/retained-voice.json) |
| K100 | 新语音对照 | 新语音和未知各 64 | 含时序原声 39/64，分帧统计也为 39/64。 | 相对统计补 1 丢 1，噪声净增 0。 | 测试独立语音活动时间段。 | [E156](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/fresh-voice.json) |
| K101 | 显式回放 | 单次隔离宿主验证 | 提示默认关闭；开启后原有标签全部相同。 | 只接受显式已有片段，不能转成指令。 | 低信噪、跨设备和新来源。 | [E158](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/host-final.json) |
| K102 | 新版回归 | 122 项插件测试 | 全部通过；两类缺权重回退，旧代次 48 次未越界。 | 独立宿主与自绘窗，不等于当前常驻版本。 | 复核新宿主的注册和设备质量。 | [E164](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/release.json) |
| K103 | 自动择时 | 自绘窗主试验 96 次 | 两批及时目标 80/181、88/194，固定 60、45。 | 目标是有效期内 50 ms 及时命中。 | 扩展非周期和无进度指示的负例。 | [E165](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/README.zh.md) |
| K104 | 旧时钟对照 | 相同额定取帧预算 | 及时率较旧周期高 8.84、21.13 个百分点。 | 两批相对固定、旧周期的差值区间均高于零。 | 保持实际与等帧口径。 | [E167](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/second-panel.json) |
| K105 | 换向与遮挡 | 反向移位、换速暂失各 8 组 | 反向比固定多及时 16 个；暂失后 7/8 组进入跟随。 | 未覆盖所有界面布局。 | 另测多条同步动画。 | [E180](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/cross-check.json) |
| K106 | 第三次确认 | 另 48 次自绘窗口 | 误跟随 37/178→6/185；复验少及时 22 个。 | 未达到非劣门槛，不采用。 | 冲突发生时再核实。 | [E170](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/second-guard.json) |
| K107 | 关联筛选 | 两批各 360 条合成时序 | 迟到、错源、缺失、其它区域四类均无事件调度。 | 短闪各仍有 7 次触发，第二批净少 19 个及时目标。 | 校正已过时间与提示可信度。 | [E172](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/second-hints-score.json) |
| K108 | 补充校时 | 两批各 480 条全新时序 | 校时与归位较固定多 46 / 30 个，较初版多 40 / 15。 | 复验相对初版区间 −0.10 至 +3.23 个百分点。 | 仅回放试算，继续验错位。 | [E175](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/second-align-score.json) |
| K109 | 局部语音 | 新录音 128 条 | 只补旧拒答时原声 35→38/64，未知误报仍 7/64。 | 加噪后 37/64，不提升。 | 独立验证人声与其它声源。 | [E177](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/new-voice.json) |
| K110 | 区间定位 | 24 个合成词 × 2 档语速 | 18 dB 平均重合度 0.390→0.804；空白误报 0/48。 | 6 dB 仅交叠 17/48，漏检计零。 | 补自然口语逐段标注。 | [E178](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/onsets.json) |
| K111 | 最终版核对 | 主试验和补充试验 | 3,415 个实采决定、12,480 个校时决定重现。 | 112 次旧代次拦截；无实际桌面写入。 | 测试长期运行的性能变化。 | [E181](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/replayed.json) |
| K112 | 宿主调用 | 隔离 DSH 和全套回归 | 选格、切换、标签保持和缺画面处理；126 项通过。 | 旧版资料在临时副本核对。 | 待新版宿主加载后确认入口。 | [E185](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/release.json) |
| K113 | 未知反馈区域 | 主试验 128 次自绘窗口 | 自动找格及时 211/358，固定 137/358，原中央 143/358。 | 两批对固定、中央及时率均有改善。 | 独立软件和非周期验证。 | [E186](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/README.zh.md) |
| K114 | 人工指定对照 | 两批 32 组 | 自动比指定起始格多 11 / 少 3 个。 | 差值区间均跨零；人工仅提供初始编号。 | 多对象选取和身份核对。 | [E189](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/second-panel.json) |
| K115 | 偶然同步 | 无关动画 8 组 | 263 次观察中 10 次仍试跟随，及时读到 35/86。 | 固定及时 39/86；不是点击误触。 | 识别无关相位的短时巧合。 | [E188](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/first-panel.json) |
| K116 | 按风险确认 | 合成 480 段，6 类场景 | 对恒定两次减少 117 条干扰跟随，也少及时 48 个。 | 比恒定三次多及时 104 个。 | 按漏读和无关跟随分别计价。 | [E191](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/second-ablation.json) |
| K117 | 换格快退 | 合成 600 段 | 组合候选错格建议 116→0 / 112→55。 | 仅符合模拟门槛。 | 复看真实恢复时间。 | [E194](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/second-transfer.json) |
| K118 | 换格实采 | 独立 20 对、40 次 | 快速断开少 22 条错格建议；及时数少 10 / 多 11 个。 | 两批差值下界均不高于 −3 个百分点。 | 保留原策略，核实多目标干扰。 | [E197](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/second-handoff.json) |
| K119 | 局部噪声增强 | 原声及两类 6 dB 干扰 | 白噪下并集多找回 16 条人声，多误报 3 条。 | 非平稳噪声首批误报 5/56 超过 5%。 | 保留分歧和支持窗不足。 | [E199](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/voice-results.json) |
| K120 | 带噪定位 | 三个信噪比各 48 对 | 6 dB 平均时间重合度 0.230→0.563。 | 0 dB 增强仍有 42/48 没检出。 | 自然语音与重叠声复核。 | [E200](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/onsets.json) |
| K121 | 决定重放 | 实采与独立计分 | 4,391 条决定复现；116 次旧代拒收。 | 另有 336 份独立计分。 | 验证连续长时稳定性。 | [E204](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/replayed.json) |
| K122 | 宿主与回退 | 插件全量回归 | 132 项通过；可查计时失效、确认等待、过期及停止状态。 | 常驻宿主仍需正常重载。 | 检查安装态及实际业务流程。 | [E206](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/release.json) |
| K123 | 外观复核 | 两批 48 段 5,717 帧 | 自动细节：24/24 可继续；24/24 危险片段停。 | 只看采样到的历史格心，不证明业务身份。 | 验证格内偏移、缩放和旋转。 | [E207](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/README.zh.md) |
| K124 | 微差与替换 | 特意构造的低分辨率同图 | 粗图 8 段误停、8 段错接，精细路径两项均 0。 | 设计性压力测试，不代表一般软件。 | 真实图标和虚拟列表。 | [E210](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/second-results.json) |
| K125 | 计算量与时间 | 已知首帧与自动候选 | 已知首帧细比 5,116 次；自动回看 P95 63.39 / 59.94 ms。 | 不包含录制和推理往返，不能当作停机延迟。 | 更大片段的预算与过期。 | [E211](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v67) |
| K126 | 历史建议 | 显式应用接口授权 | 9 条不推荐，16 条推荐 discover；跨会话重开仍有 16 条。 | 连续凭据和同实例版本必需。 | 覆盖真实可信适配器。 | [E219](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/history.json) |
| K127 | 经验与最近一次 | 两批各 48 组 × 48 轮 | 经验比固定低 4.78 / 5.58 ms，却比上次高 6.21 / 6.77 ms。 | 模拟代价，未切换默认。 | 应用历史和现场开销要分开。 | [E220](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/history-score.json) |
| K128 | 短期截尾 | 两批各 96 组 × 64 轮 | 相对原窗口代价少 2.93 / 1.73 ms。 | 相对最近一次较快项仍跨零。 | 保留简法作强基线。 | [E222](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/trimmed-score.json) |
| K129 | 自适应语音 | 176 条开发、224 条首轮留出 | 首轮八个条件与并集没有一条判断不同。 | 不能声称按背景加权有效。 | 保留突发保护作对照。 | [E214](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/voice.json) |
| K130 | 对应时间窗 | 再取 224 条独立录音 | 四条件合计减少 1 次误报，却多漏 8 次人声。 | 每条录音跨条件相关。 | 只返回支持情况。 | [E216](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/confirmation-results.json) |
| K131 | 预期与独立回读 | 临时双库 14 类 × 12 组 | 预期状态 204、核实 144 步、写入 132 次。 | 匹配无需写入；已完成的步骤不随停止回滚。 | 真实应用业务凭据。 | [E223](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/actions.json) |
| K132 | 异常恢复 | 12 组首步提交后退出 | 均先重查回执再继续；12 组缺回执保持未决。 | 外观、身份和期限三类各 12 组第二步未写。 | 模拟接口和生产流程分别验收。 | [E224](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/actions.py) |
| K133 | 完整回归 | 插件 138 个检查 | 全部通过；隔离复核了旧版插件、视觉及语音记录。 | 不能替代最新常驻宿主测试。 | 加载新版后核对入口。 | [E227](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/release.json) |
| K134 | 自由坐标 | 首轮 48 段 | 26/30 可持续片段完整；联合核验 15/18 按时停止。 | 两段同形副本越过边界各一帧。 | 区分采集起止和证据到达。 | [E228](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/README.zh.md) |
| K135 | 姿态精修 | 补充 48 段 | 完整跟住 28/30；应停 18/18 均停。 | 平移和局部遮挡各一次提早中断。 | 扩大遮挡面积与旋转范围。 | [E234](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/fourth-result.json) |
| K136 | 同窗日志 | 原位换实例 | 补充组 6/6 仅靠视觉会错接，联合日志 6/6 停止。 | 同一历史窗口，UIA 独立检查两端。 | 生产适配器须映射真实业务键。 | [E237](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/smoke.json) |
| K137 | 分辨率拆分 | 相同窗口图像 | 精修版在缩图和原图分别完整跟住 58/60、56/60。 | 不同分辨率各有损失，不能声称越大越好。 | 遮挡时的尺度选择。 | [E236](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/ablation.py) |
| K138 | 时间边界 | 候选回收与检测分开 | 补充 18 个危险片段异常帧在事件后 1.71–17.64 ms 到手。 | 历史核对不是实时制动速度。 | 对时与中断开销单列。 | [E235](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/events.json) |
| K139 | 浏览器结构 | 空白页八类条件 | 正常及重排 16 次成功，48 次异常交还，误放 0。 | 真实 Edge，合成 DOM 任务。 | 拒绝没有稳定实例的目标。 | [E238](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/edge.json) |
| K140 | 独立语音活动 | 176 开发、224 留出 | 白噪原局部 30/112，弱支持配对 57/112。 | 误报 2→9/112，不能替代旧判断。 | 降低持续背景声影响。 | [E239](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/voice.json) |
| K141 | 时间定位 | 三档噪声补充 | 6 dB 下增强优先再补缺，使 IoU≥0.5 从 30 增到 33/48。 | 合成词不能解释为真实人声边界。 | 按实录区间扩充验收。 | [E242](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v46) |
| K142 | 历史窗口 | 两批各 120×64 轮 | 动态代价 73.79 / 88.93 ms，均低于旧窗口。 | 相对上一次较快项的区间跨零。 | 保留在试验目录。 | [E244](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/memory.json) |
| K143 | 临时双库 | 12 类 × 12 组 | 188 次字段写入无重复和错对象；12 次未决未重试。 | 正常平移及局部遮挡共 4 次提前终止。 | 真实业务撤销和部分完成。 | [E246](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/operations.json) |
| K144 | 完整回归 | 插件与版本归档 | 143 项测试通过；两份封存视觉逻辑均可复算。 | 本版在隔离宿主运行。 | 常驻入口需正常重载。 | [E251](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/release.json) |
| K145 | 短时跟随 | 两批各 24 段 | 1,593 张输入，返回 1,587 条状态，含 44 次暂停。 | 仅已选窗口，4 秒和 48 帧双上限。 | 更复杂的桌面提供器与负载。 | [E252](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/README.zh.md) |
| K146 | 同窗记录 | 控件运行时实例与记录标记 | 24 段应持续或另起一段、24 段应停止，均达事前标准。 | 不证明真实业务身份。 | 验证非直接子控件和虚拟列表。 | [E256](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v63) |
| K147 | 遮挡重认 | 6 个原始事件 | 6 段均重认；30 个派生反例无错误恢复。 | 停顿期间不补点，缺标记须停。 | 增加纹理变化及更长缺口。 | [E257](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/stress.json) |
| K148 | 现场时间 | 本地采集到结果 | 反馈 P50/95 为 24.36/31.49 ms；异常停止 P95 81.93 ms。 | 不能视为用户按停止键或模型往返耗时。 | 在负载下比较首帧和稳态。 | [E257](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/stress.json) |
| K149 | 变化边界 | 跨刷新结果单列 | 新帧误接 0；在途 7 帧，最晚在变化后 19.68 ms 才到。 | 之前发出的坐标仍可能过时。 | 先读独立业务状态再决定后续操作。 | [E255](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v61) |
| K150 | 多尺度重放 | 同一批输入 | 原图、缩图、首帧选尺均完成 24/24 可续片段。 | 首帧选尺未超过固定缩图速度。 | 比较更多纹理和小控件。 | [E254](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/SCALE.zh.md) |
| K151 | 界面与取消 | 实机 6 个补充窗口 | 丢失首帧、断流、撤销、仅外观失联、重认及换绑分别检验。 | 未做真实用户应用长时间跟踪。 | 补多窗口切换、弱设备。 | [E260](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/smoke.json) |
| K152 | 持续背景 | 224 条新留出 | 6 dB 白噪新旧配对分别命中 78、88，未知误报 5、6。 | 独立候选，未替换原标签。 | 扩充多人、非平稳混合背景。 | [E261](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/voice.json) |
| K153 | 同门槛复核 | 15 帧及 0.34 弱支持 | 五条件累计配对少命中 1 次、多误报 2 次。 | 每条录音跨条件相关。 | 分辨滤波与阈值变化贡献。 | [E262](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/voice-matched.json) |
| K154 | 声音定位 | 6 dB 同底合成 | 独立活动达标从 0 增至 46/48，空白误触由 48 降至 3。 | 18 dB 空白反增 3 次，不能概括所有环境。 | 增加连续多人录音。 | [E263](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v62) |
| K155 | 历史记忆 | 两批各 160 条时间线 | 长短组合比上次较快项低 0.97 / 1.36 ms。 | 较前版动态窗口的两个区间均跨零。 | 分段变化存在反向损失。 | [E265](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/memory.json) |
| K156 | 回归与重放 | 150 项检查 | 旧版摘要及 48 段实时轨迹重放通过。 | 独立测试宿主，常驻未重载。 | 加载时验收本地显示与交互。 | [E270](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/release.json) |
| K157 | 纯视觉跟随 | 两批共 32 段 | 28 段可见变化符合预期，4 段仅身份变更不可辨。 | 目标控件数、跟随用 UIA 查询数、用户输入均为 0。 | 扩大不同绘制引擎和真实应用样本。 | [E271](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/README.zh.md) |
| K158 | 外观重找 | 可见图案重现 | 12 次重现均另起外观候选；恢复中位数 143.40 ms。 | 仅看图不证明业务身份。 | 覆盖换肤、遮挡后转动等变化。 | [E279](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/checks.json) |
| K159 | 错误续接 | 8 段真实遮挡派生 40 个反例 | 假重现、同形副本、反色、超时和空白均未接回。 | 派生条件不能当作新增独立样本。 | 扩大相似纹理与密集干扰。 | [E279](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/checks.json) |
| K160 | 实时状态 | 1,483 次本地反馈 | 采集至结果 P95 19.27 ms，2 个在途位置另列。 | 120 ms 上限，新帧采集开始即撤销旧位置。 | 压力测试和慢窗口。 | [E273](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v78) |
| K161 | 长时预算 | 30 秒 × 2，修订后另两次 | 初测末次采集 28.85 / 28.98 秒，修订后 29.96 / 29.94 秒。 | 上限支持 60 秒，正式长测只到 30 秒。 | 更长序列、低刷新率及忙时。 | [E277](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v80) |
| K162 | 动态尺度 | 同帧算法重放 | 两批动态切换 77 次，固定缩图更快，恢复次数相同。 | 不从单一场景推断全部分辨率得失。 | 比较高频细节和小目标。 | [E280](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/cost.json) |
| K163 | 选区绑定 | 真实应用切换前后 | 框选后换图拒绝启动；手动取消后无位置。 | 预检模拟框选坐标，未操作用户鼠标。 | 验证不同 DPI 下的可见交互。 | [E282](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/final.json) |
| K164 | UIA 增强 | 标记来源回归 | 有标记可重认；无标记显式要求 UIA 时停止。 | 纯视觉无须 UIA。不能将纯视觉当作记录对账。 | 跨应用结构复核。 | [E283](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/marked.json) |
| K165 | 操作回读 | 临时画布 90 组 | 40 次标记，核实 30、未决 10、其余 50 未发出。 | 独立应用状态是测试夹具提供；未接入用户软件。 | 确认授权和真实提交回执。 | [E284](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/actions.json) |
| K166 | 声源分离 | 复用 112 条公开录音，56 对 | 理想双路混合分离有利；反射后 8 对退化。 | 相同双路全部拒绝；不是单麦识别。 | 多路径与真实双麦设备。 | [E287](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/stereo.json) |
| K167 | 回归与复算 | 153 项测试 | 旧版 104 个插件文件、实录及计划材料均已核验。 | 隔离宿主运行，常驻未重载。 | 重载后检查实际入口。 | [E291](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/release.json) |
| K168 | 中文描述定位 | 受限语法 | 颜色、形状、极值和相对位置；不用手工框。 | 非开放语义理解，无法保证小图标可用。 | 扩展尺寸、对比度和多背景。 | [E292](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/README.zh.md) |
| K169 | 多目标实测 | 两批各 12 段 | 20 符合、2 次重复文字漏读、2 个同像素身份不可辨。 | 仅自绘窗口，不等于完整应用覆盖。 | 增加非平面场景。 | [E296](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/results.json) |
| K170 | 独立编号 | 800 条反馈 | 1,328 个位置，84 次暂停，无新帧错误框。 | 另有 1 个跨变化的在途位置。 | 端到端压力与漂移。 | [E296](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/results.json) |
| K171 | OpenCL 启动 | 8 轮新进程 | 默认 84.417 ms，CPU 路径 0.066 ms。 | 12×12 灰度块；设置开销另计。 | 按任务与尺寸选择后端。 | [E298](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/performance.json) |
| K172 | 语言开销 | 303 对样本 | C# 热循环 0.065 μs，CPU OpenCV 1.873 μs。 | 内核快不等于整帧等比提速。 | 优先优化采集和首次等待。 | [E298](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/performance.json) |
| K173 | 现场等待 | 800 次发出状态 | P50 8.96 ms；P95 11.58 ms。间隔中位 80.03 ms。 | 不含模型和人工反应。 | 分别压测启动时间与采样间隔。 | [E296](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/results.json) |
| K174 | 外观复查 | 同窗复查与撤销 | 位置改变只给候选；场景和纹理不符拒绝。 | 60 秒内一次，不交接业务身份。 | 多显示器与跨尺寸验证。 | [E299](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/echo-capture.json) |
| K175 | 重复文字 | 同帧重放 | 3 张双字样图整页漏读，分区后各识别两处。 | 同样字形不能证明记录相同。 | 低对比、其他语言。 | [E300](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/ocr.json) |
| K176 | 终版补测 | 12 组、15 段 | 同色独立遮挡、文字重名、续查等 15 段均符合。 | 部分跨段相关，不扩大初测样本。 | 实机面板与长时覆盖。 | [E301](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/final-capture.json) |
| K177 | 浏览器输入 | 16 组 | 4 组核实、4 组未决、8 组拦截。共 16 个输入事件。 | 仅本地受控画布，操作前后各取证。 | 无额外凭据时不得凭改色确认。 | [E302](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/browser-inputs.json) |
| K178 | 回归与归档 | 158 项回归 | 复核实录 1,496 次反馈，旧版 106 个插件输入。 | 隔离宿主验证，常驻未更新。 | 加载后再验原生显示。 | [E308](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/release.json) |
| K179 | 快速查找入口 | 显式限时请求 | 普通与快速色形分开。默认快速为 30 Hz、4 秒。 | 最多 4 个不同颜色图案，不能确认身份。 | 复验复杂真实布局。 | [E309](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/README.zh.md) |
| K180 | 进程与传输 | 144 帧 × 8 轮 | 预热消除了反复创建工作进程的成本；同帧四种传输输出一致。 | 共享内存每帧仍需写入原始像素。 | 比较大图和跨语言传输。 | [E311](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/transport.json) |
| K181 | 原生视觉算法 | 同图覆盖 | OpenCV 316 个位置；原生初版 303，分区后 317。 | 三段同源小样本，不能推出普遍更准。 | 小尺寸、低饱和度和复杂边缘。 | [E313](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/native.json) |
| K182 | 启动时间 | 每档 6 段 | 普通首回 230.92 ms，快速 30 档 43.23 ms。 | 从已预览状态发出命令，不含打开面板。 | 增加冷启动与忙时测试。 | [E316](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/summary.json) |
| K183 | 真实吞吐 | 正式 24 段 | 快速 30 档 720/720，60 档 1,432/1,440。 | 状态不等于新位置，也不是屏幕绘制帧率。 | 扩大尺寸，检查背压。 | [E316](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/summary.json) |
| K184 | 位置变化 | 真实绘制日志 | 30 档每秒布局变化 22.29 次，60 档 38.33 次。 | 静止、遮挡及实际绘制频率会影响结果。 | 测真实应用的变化速度。 | [E317](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v53) |
| K185 | 动态响应 | 首目标位移约 12 px | 普通 P50 49.46 ms，快速 30 档 26.40 ms，60 档 14.09 ms。 | 候选歧义时等待可达数百毫秒。 | 单独量化遮挡恢复。 | [E316](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/summary.json) |
| K186 | 停止保护 | 10 段反例 | 两档下换页、同形、缺失、取消、断流均符合预期。 | 在途旧画面所产生的位置另计。 | 加入切窗及重绘压力。 | [E318](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/guard-capture.json) |
| K187 | 速率隔离 | 终版 11 段 | 快速路径严格限制取帧槽位；普通预览保持原通道预算。 | 普通 12 只限制处理输入。 | 测长时稳定性和电量。 | [E319](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v52) |
| K188 | 回归与复算 | 163 项通过 | 隔离还原第 25 版 110 个插件输入，保留原始结果。 | 常驻服务未重载。 | 加载后检查实际显示和交互。 | [E324](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/release.json) |
| K189 | 自动调速 | 明确选择 fps=auto | 按位置变化和已发生的取帧负载，在 15、30、60 档间切换。 | 只适用于颜色不同的图案，不改已有固定档。 | 扩展常规视觉入口。 | [E325](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/README.zh.md) |
| K190 | 间歇采样 | 三类间歇画面 × 两批 | 相对固定 60 档少取 46.25%，未漏掉预设的启动与位移事件。 | 固定 30 档仍比自动少取 81 次。 | 增加短闪与无提示突变。 | [E333](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/summary.json) |
| K191 | 运动延迟 | 每档 8 段 | 自动档运动 P95 38.64 ms，固定 60 档 38.49 ms。 | 实际绘制时间独立，事件数不同。 | 增加分辨率和不同移动速度。 | [E333](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/summary.json) |
| K192 | 静止后启动 | 每档 12 次起动 | 自动 P95 67.48 ms，固定 60 档 32.87 ms。 | 自动档首次唤醒更慢。 | 根据目标对首帧的要求选档。 | [E333](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/summary.json) |
| K193 | 图形采集对照 | 720p 至 4K | 完整合成的 4K 窗口：WGC 9.26 ms，完整内容 31.46 ms。 | WGC 设置有额外成本；超屏普通窗口存在失败。 | 跨渲染引擎和硬件复验。 | [E328](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/capture-api.json) |
| K194 | 帧号和时序 | 标签仅用于评分 | 6,153 次反馈均能定位捕获帧，按同帧核对未见错误框。 | 1 个在途位置另列。 | 动态布局与复杂背景。 | [E334](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v35) |
| K195 | 慢窗和取消 | 6 段独立检查 | 忙时限速，缺失、切页、主动撤销和断流停止。 | 不补位置，不恢复授权。 | 真实慢窗与多任务争用。 | [E335](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/guard-capture.json) |
| K196 | 连续稳定性 | 一次 60 秒 | 2,231 次发布、58 次调速；采样句柄为 362–363。 | 不能外推为长时间无泄漏。 | 多轮启动、分钟级压力与回收。 | [E336](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/long-capture.json) |
| K197 | 动作双重回读 | 120 组原生画布标记 | 60 次更新，40 次核实、20 次未决、60 组拦截。 | 测试进程内操作，不等于用户业务系统提交。 | 实机适配器与回执对账。 | [E337](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/actions.json) |
| K198 | 回归与复算 | 166 项测试 | 第 26 版 112 项插件输入在临时副本中还原。 | 正式测试与终版文案补测单列。 | 重载后复核实际面板显示。 | [E343](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/release.json) |
| K199 | 短闪事件源 | 已选窗口只读 | 系统帧通知唤醒单消费者，确认目标后才计数。 | 首帧即有目标不加次数。 | 多类界面与超出可见区复测。 | [E344](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/README.zh.md) |
| K200 | 短闪留存 | 每条路径 150 次 | 帧事件 145、固定 60 为 135、自动为 103。 | 晚到也在历史记录中。 | 监测持续变化背景。 | [E348](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/summary.json) |
| K201 | 及时反馈 | 同一次曝光内发布 | 帧事件 119、固定 60 为 128、自动为 94。 | 33–100 ms 帧事件和固定 60 均及时 90/90。 | 复验更难的相位与短曝光。 | [E348](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/summary.json) |
| K202 | 8 ms 代价 | 每种方式 30 次 | 帧事件记录 27 次、及时仅 4 次；固定 60 及时 12 次。 | 不能把晚到记录视为还可操作。 | 研究直接映射读回的价值。 | [E349](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v51) |
| K203 | 准备与负载 | 各六个 9 秒窗口 | WGC 处理 401 帧、固定 60 处理 3,240 帧。 | 事件源准备约 244 ms，私有内存较高。 | 扩大持续重绘样本。 | [E348](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/summary.json) |
| K204 | 负例与恢复 | 独立实窗 | 静止无误计，换窗、停止、歧义与首帧已存在分别检查。 | 过期和非本窗口帧不接受。 | 资源争用与取消复测。 | [E350](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/guard-capture.json) |
| K205 | 十轮状态 | 各 60 秒 | 同一面板分轮观察并记录内存和句柄。 | 不是一次十分钟许可。 | 更长运行和资源回收分析。 | [E351](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/repeat-capture.json) |
| K206 | 启动取消 | 独立宿主 | 观察开始前撤销时采集会话启动 0 次；读标签冲突被拒。 | 不把空白预览误当成有效图案。 | 复验窗口切换。 | [E353](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/race.json) |
| K207 | 动作依据 | 20 组浏览器事件 | 共 10 次可信点击，延迟回执只读核对、未重复提交。 | 仅使用自身临时画布。 | 业务回执与变更确认。 | [E356](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/actions.json) |
| K208 | 回归与复算 | 插件与前版 | 独立还原第 27 版的 114 个插件输入和历史结果。 | 工作区版本，常驻未重载。 | 加载后核对可见面板。 | [E360](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/release.json) |
| K209 | 旧版分段 | 28 版已报告组 | 旧事件路径读回中位数 7.48 ms，判断约 0.29 ms。 | 出现至反馈的时间与读回单段不同。 | 拆分应用、帧到达与复制等待。 | [E363](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/baseline.json) |
| K210 | 直接读回 | 同批 150 次 | 直接整窗 144 次及时，原帧事件 121 次，固定 60 为 135 次。 | 只针对有置信边界的色形提示。 | 对不同窗口与刷新率复测。 | [E367](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/summary.json) |
| K211 | 短组配对 | 8–16 ms，六个种子 | 直接整窗 54/60，原事件 31/60，固定 60 为 45/60。 | 同一窗口的闪现不独立。 | 更多独立设备和相位。 | [E369](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/paired.json) |
| K212 | 局部取图 | 左侧 70% | 局部及时 140/150，16 ms 组比整窗少 6 次。 | 减少复制量并不保证更快反馈。 | 用范围隔离干扰，避免过窄。 | [E368](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v49) |
| K213 | 读回与尾部 | 分阶段 P50 / P95 | 整窗读回 0.321 ms；端到端中位数 4.39 ms，P95 19.57 ms。 | 固定 60 的 P95 为 18.07 ms。 | 降低等待下一帧的长尾。 | [E367](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/summary.json) |
| K214 | 同帧核验 | 196 张纹理 | 含偏移及非对齐选区，80,059,920 字节一致。 | 同步映射仅做参考；不并入测速。 | 高分辨率、缩放和多显示器。 | [E372](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/offset.json) |
| K215 | 早期判空 | 480 张同像素输入 | 分类一致；稀少同色点可提前停止。 | 候选较多时额外计数会变慢。 | 按画面密度评估初筛成本。 | [E371](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/filter.json) |
| K216 | 就绪与边界 | 修订后 9 窗 | 确认第一张有效帧后才返回成功；触边和多个匹配分开。 | 补测不叠加到首轮分母。 | 核查用户可见面板布局。 | [E373](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v48) |
| K217 | 撤销与恢复 | 独立面板 | 准备中止时未启动采集；正常结束恢复常规预览。 | 无 UIA、模型写入或窗口控制。 | 验证高负载连续取消。 | [E375](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/race.json) |
| K218 | 兼容性与回归 | 180 项通过 | 还原 119 项上版插件输入并复核历史证据。 | 常驻服务未重载。 | 实机部署后验证不同图形设备。 | [E379](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/release.json) |
| K219 | 本地规则与权限 | 声明式定义 | 主模型编写和测试；用户输入精确版本命令后才观察。 | 同名重建不继承原版本。 | 按任务复查权限和范围。 | [E393](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/host-final.json) |
| K220 | 持续重绘 | 32 个窗口 | 两批四尺寸四种配置，512 个目标、128 次干扰。 | 控制组均使用直接纹理读回。 | 增加不同渲染器。 | [E382](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/plan.json) |
| K221 | 整窗帧等待 | 8 个配对种子 | 中位等待 7.59 → 3.92 ms；通知 P95 19.60 → 13.10 ms。 | 4 ms 为请求，不是固定帧率。 | 验证不同设备的调度。 | [E387](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/summary.json) |
| K222 | 短闪及时性 | 每路 64 个短目标 | 8–16 ms 整窗及时 36 → 57，局部 38 → 63。 | 局部有一条来源不完整的通知。 | 按相位和负载复验。 | [E389](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/paired.json) |
| K223 | 应用回执 | 独立进程回读 | 484 次原通知；437 个应用标记，435 次完整确认。 | 后续回执不能修补原帧证据。 | 检查整帧一致性。 | [E396](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/replay.json) |
| K224 | 资源代价 | 各 8 窗，每窗 6 秒 | 短间隔整窗面板 CPU 增加 43.1%，局部增加 31.3%。 | 不含 GPU 和整机能耗。 | 按提醒时效选择来源。 | [E387](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/summary.json) |
| K225 | 高分辨率确认 | 16 个附加窗口 | 短闪单帧确认 39/64；双帧 8/64。 | 双帧不保证清除异常。 | 按任务评估漏失。 | [E392](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/check-results.json) |
| K226 | 变化与消失 | 7 个边界窗口 | 变化阈值触发 14 次；消失仅通知；冲突不计。 | 取消后无新通知，已发送的不追溯撤回。 | 加强基准帧质量判断。 | [E390](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/guard-capture.json) |
| K227 | 规则复用与冷却 | 48 组合 | 主会话合成验证，另测保存、停用、回退及工作区。 | 回放验证条件逻辑，不验证图像分类。 | 扩展跨通道证据。 | [E395](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/examples.json) |
| K228 | 兼容性与回归 | 187 项通过 | 恢复 29 版 120 项输入；保留旧工作簿与速览。 | 当前会话已确认可调用规则回放。 | 继续核对实际应用集成。 | [E399](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/release.json) |
| K229 | 同帧任务 | 384 个目标，192 次干扰 | 三种尺寸，各两批，四种策略。 | 各路 96 个目标与 48 次干扰。 | 有效事件和干扰分别计数。 | [E400](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/PROTOCOL.zh.md) |
| K230 | 干扰通知 | 34 → 6 次 | 单目标与参照＋同帧分别统计。 | 仅计来源能够核实的通知。 | 6 次均为区域外遮挡。 | [E407](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/summary.json) |
| K231 | 通知来源 | 468 条中 6 条未归属 | 368 条有效目标、94 条干扰。 | 有 4 条应用已写标记但来源不清。 | 未归属不补入已确认。 | [E408](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v55) |
| K232 | 单帧与两帧 | 短闪确认 37 → 14 / 48 | 组合单帧确认 38 / 48。 | 时长按计划分组，实际曝光判及时。 | 额外等帧会丢短闪。 | [E407](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/summary.json) |
| K233 | 响应时效 | 组合通知中位数 6.42 ms | 单目标 6.74 ms，组合回读 14.24 ms。 | 面板 CPU 用时增加约 0.7%。 | 不把采集间隔设定当成保证。 | [E407](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/summary.json) |
| K234 | 成对比较 | 确认率差 +1.04 个百分点 | 95% 描述区间 −2.08 至 +4.17。 | 六对窗口，两批较长提示并非都持平。 | 不改默认观察策略。 | [E409](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/paired.json) |
| K235 | 参照区变化 | 合成输入 288 个 | 参照外变化和窄条覆盖均未拒绝。 | 水平平移 2 像素误拒绝 14/32。 | 仅选固定且深浅分明的区域。 | [E413](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/texture.json) |
| K236 | 限时顺序 | 终版 18/18 确认 | 按来源帧时间差判定，30 次反例无提示。 | 整窗触边 8 次均未通知。 | 补测与主测分列。 | [E412](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/check-results.json) |
| K237 | 停用和撤销 | 撤销后新增通知 0 次 | 先前发出的通知可在撤销后完成写入。 | 终版两次均无回读。 | 不自动重发，不视为已确认。 | [E416](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/replay.json) |
| K238 | 规则与回归 | 194 项通过 | 独立宿主重开、换版与回退通过。 | 复算第 30 版 125 项输入。 | 当前会话须先确认已加载新接口。 | [E417](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/tests.json) |
| K239 | 预览学习 | 3 个图案，拒绝 1 处纯色 | 用户框选后明确执行保存。 | 仅保留轮廓、相对位置与比例。 | 编号不能代替选窗授权。 | [E423](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/capture.mjs) |
| K240 | 原位与偏移 | 移动确认 6 → 71 / 72 | 同一示范，固定原位和 ±6 px 搜索。 | 有效目标总确认 30 → 94 / 96。 | 位移以处理图像素计。 | [E427](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v96) |
| K241 | 两处参照 | 干扰通知 24 → 11 → 7 | 仅位移、加一处、加两处参照。 | 6 次遮挡在检查区外，1 次参照失效。 | 没有达到零干扰要求。 | [E428](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v95) |
| K242 | 主测独立核对 | 383 通知，315 次完整确认 | 315 次有效、66 次干扰、2 次来源未明。 | 317 个应用标记，2 个缺少原始证据。 | 不按应用接受替代验证。 | [E436](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/replay.json) |
| K243 | 通知与回读 | 双参照 7.16 / 14.68 ms | 中位通知与回读分别统计。 | 相对固定位置面板 CPU 增加 4.1%。 | 同一机器，窗口绘制成本另计。 | [E427](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v96) |
| K244 | 帧间反例 | 同编号两次读取相差 4.36 ms | 两处参照缺失，首次判断仍通过。 | 后续帧才识别出异常。 | 研究局部证据的同步性。 | [E432](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/witness.json) |
| K245 | 额外等候 | 双帧触发 95/96，干扰 6 次 | 原单帧触发 96 次，干扰 7 次。 | 按原序列回放，不预估新回执。 | 不默认多等一帧。 | [E435](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/sensitivity.json) |
| K246 | 轮廓容差 | 8 种图案、960 个输入 | 半径 6，位移 7 px 仍有 8 个通过。 | 细线遮挡与换色均可能漏检。 | 不能当作硬位移判定。 | [E433](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/samples.json) |
| K247 | 终版复验 | 三尺寸确认 47/48 | 4K 有 1 次首帧不确定，之后未触发。 | 首帧缺少参照、比例失配均拒绝。 | 终版另计，保留原始主测。 | [E431](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/check-results.json) |
| K248 | 示范失效与回归 | 200 项通过 | 独立宿主重开、删除和同名重学。 | 恢复 31 版 128 项输入。 | 实际宿主加载后核对 patterns。 | [E437](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/tests.json) |
| K249 | 旧版真实帧回放 | 两次旧误报均被拦截 | 严格复查等待新画面，随后参照失效。 | 旧 4K 漏报可于第 385 帧触发。 | 只重放状态，不补写回执。 | [E443](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/old-replay-final.json) |
| K250 | 颜色与边缘 | 干扰通知 30 → 17 / 48 | 实窗换色与缺口均未触发。 | 轮廓确认 96，细节确认 94。 | 仅在明确保存细节后启用。 | [E447](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v98) |
| K251 | 跨帧复查 | 干扰通知减少到 6 / 48 | 完整确认 79/96；16 ms 组 7/24。 | 其余三组每路各为 24/24。 | 对极短提示保留单帧选择。 | [E448](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v97) |
| K252 | 触发成本 | 通知中位数 6.40 → 17.14 ms | 颜色和边缘对照严格复查。 | 回读中位数 14.90 → 24.83 ms。 | 不要按最小请求间隔推断实际时延。 | [E447](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v98) |
| K253 | 参照延后变化 | 一次干扰先通过两帧 | 双参照约 11.76 ms 后才失效。 | 区域外变化每路均触发 6 次。 | 继续引入独立结果依据。 | [E448](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v97) |
| K254 | 恢复对照 | 实窗 0 → 23 / 48 | 严格复查与有限恢复各 3 窗。 | 23 个确认事件均只采到一次疑似。 | 连续疑似不放行。 | [E452](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/check-results.json) |
| K255 | 原序列对照 | 全部 96 次中恢复触发 45 次 | 严格复查 0 次，均有 6 条干扰。 | 六窗同一数据重放，非新增回执。 | 与两组实窗独立计数。 | [E453](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v99) |
| K256 | 原生合成对照 | 8 种图案，768 个输入 | 细节组合在本组拒绝全部换色和窄条。 | 仅轮廓的两种干扰各通过 8/8。 | 不保证识别所有颜色或笔画。 | [E450](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/samples.json) |
| K257 | 真实回读与撤销 | 438 通知，349 次完整确认 | 364 条及时、14 条晚到，60 次干扰。 | 已提交标记可能在撤销后才完成。 | 按原始状态和回执核查。 | [E456](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/replay.json) |
| K258 | 回归与旧版 | 209 项通过 | 旧版原 200 项和本轮新增 9 项。 | 恢复 32 版 132 项输入。 | 切换工作区丢弃旧摘要。 | [E457](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/tests.json) |
| K259 | 软预算选择 | 按帧距和证据选择是否等候 | 用前五段来源帧间隔估算。 | 强匹配、两处参照与时效条件齐全才可能单帧。 | 不保证在预算内送达。 | [E461](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/review-budget.js) |
| K260 | 短提示 | 14 ms 确认 24/24 | 固定复查确认 15/24；两批均改善。 | 14 ms 干扰通知为 14/48。 | 仅在能承受干扰时选用。 | [E467](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v37) |
| K261 | 少干扰策略 | 22 ms 干扰 6/48 | 立即提示 18/48；固定复查同为 6/48。 | 22 ms 确认 87/96。 | 本组没有胜过固定复查。 | [E467](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v37) |
| K262 | 来源核对 | 427 条提示，364 次完整确认 | 381 条有效目标通知，44 条干扰，2 条未归属。 | 应用写入 366 个标记。 | 不以不完整标记补成功。 | [E476](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/replay.json) |
| K263 | 连续恢复 | 24 → 45 / 48 | 两次新来源帧复核；最多 4 次连续疑似。 | 两组干扰 3 → 7 / 24。 | 单独比较过渡期与干扰。 | [E472](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/check-results.json) |
| K264 | 长过渡 | 确认 3 / 48 | 计划残缺 50–88 ms，45 次超过疑似次数上限。 | 已清晰也不补发旧候选。 | 不直接扩大恢复时限。 | [E472](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/check-results.json) |
| K265 | 相同源帧对照 | 12 档预算，192 个目标 | 同序列 14 和 22 ms 各触发 27 和 12 次干扰。 | 旧记录没有新等级。 | 回放不能推断应用回执。 | [E473](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v38) |
| K266 | 失效处理 | 停止、停用、删除后不再触发 | 终版三次均保留撤销前已发通知。 | 应用可能已提交，未取得后续回读。 | 分列独立应用状态。 | [E476](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/replay.json) |
| K267 | 跨会话复用 | 独立宿主重开通过 | 新版采用独立规则域；历史不会自动改写。 | 模型只在合成输入上试跑。 | 现场仍需用户点名版本。 | [E474](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/host.json) |
| K268 | 版本核验 | 217 项回归通过 | 第 33 版 134 项输入已还原核对。 | 实际用户宿主未重载。 | 确认 adaptive 说明后再启动。 | [E477](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/tests.json) |
| K269 | 历史选参 | 15 窗、9 个旧种子 | 240 次目标和 120 次干扰，均有原生等级。 | 按尺寸留出；冻结后才采新窗。 | 同一设备，非跨机器验证。 | [E480](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/PROTOCOL.zh.md) |
| K270 | 学习空间 | 255 组设置 | 比较 17 档预算、3 档期限和 5 档疑似上限。 | 使用误报、漏失、等待三个代价。 | CPU 另行实测。 | [E481](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/fit.mjs) |
| K271 | 留出检查 | 少漏 36.76 分 | 各折选出 16、14、40 ms。 | 折内训练不读取被留出尺寸。 | 换尺寸后收益不稳定。 | [E482](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/history.json) |
| K272 | 冻结参数 | 16 / 22 / 22 ms | 少漏、均衡、少扰三种偏好。 | 均衡和少扰与固定 22 ms 共用实录。 | 共 5 种不同设置。 | [E483](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/choices.json) |
| K273 | 新窗代价 | 少漏建议低 3.39 分 | 每百事件 27.45，固定 14 ms 为 30.84。 | 六窗配对区间 −13.92 至 +7.19。 | 三种偏好都没通过胜出条件。 | [E491](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/paired.json) |
| K274 | 回读核实 | 431 / 480 | 521 条实际通知，435 个应用标记。 | 59 条可归属干扰，另 7 条来源不明。 | 没有把来源不明算成功。 | [E490](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v71) |
| K275 | 连续残缺 | 推荐 16 ms：46 / 48 | 常规过渡有 5 次干扰；长过渡只确认 3/48。 | 不把恢复归功于新增学习。 | 每策略每组有 24 次干扰。 | [E494](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v69) |
| K276 | 真实代价 | 90 项独立复算 | 每窗三种代价，独立检查应用和后续像素。 | 按窗口配对，不按帧重复抽样。 | 全窗成本非单次耗时。 | [E492](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/cost-audit.json) |
| K277 | 只读查询 | 三种偏好均可返回 | 未开始与已有观察两种状态均测试。 | 不修改观察、版本、计数或工作区。 | 采用建议仍需预览和点名。 | [E495](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/host-final.json) |
| K278 | 回归与回退 | 220 项通过 | 59 窗逐帧复算。 | 第 34 版 137 个输入可还原。 | 新策略仅供建议。 | [E497](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/tests.json) |
| K279 | 环境时钟 | 42 个历史窗、18 个独立种子 | 开头 13 帧全部核对，首两段时钟不用于估算。 | 经修订后 11、11、11、9 窗分入四档。 | 未使用任务编号和后续结果。 | [E500](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/PROTOCOL.zh.md) |
| K280 | 采用条件 | 12 项均保留 | 候选有 6 项不同于上版，4 项改善不足，2 项改善不够普遍。 | 每个种子只占一份权重。 | 不以测试分数改模型。 | [E503](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/history.json) |
| K281 | 时钟变化 | 7 / 9 变长 | 中途变慢批另外两窗先跳帧。 | 慢速批 9 窗均检测到变短。 | 不能把帧距变化解释为设备降速。 | [E512](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/clocks.json) |
| K282 | 真实任务 | 793 / 864 完整确认 | 三批 54 窗，23,942 帧。 | 925 条通知中 92 条干扰、8 条来源不明。 | 标记 800 次，回读另核。 | [E509](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v45) |
| K283 | 漏失分解 | 71 个目标未确认 | 无来源 1、无对应通知 38、晚到 24、应用未标记 8。 | 无标记后缺回读样本。 | 不直接推断漏报根因。 | [E508](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v43) |
| K284 | 同帧对照 | 上版与有门槛无差异 | 三偏好 × 54 条源序列，触发序号逐条相同。 | 只按拟合平均代价最多低 0.46 分。 | 未估算应用回读。 | [E511](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v44) |
| K285 | 独立压力 | 较慢范围外 3 / 3 保留 | 慢速补测两路各确认 41/48。 | 长过渡两路均为 0/48。 | 不能靠等待参数解决长遮挡。 | [E514](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/check-results.json) |
| K286 | 授权边界 | 撤销后没有新增通知 | 6 次先发消息，撤销后完成处理。 | 主测每窗核对 3 份代价。 | 过期实窗直接终止。 | [E516](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/cost-audit.json) |
| K287 | 接口状态 | 独立宿主已验证 | 只读查询不启动采集，不修改活动规则。 | 情境新域与上版隔离。 | 当前会话未加载新参数。 | [E515](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/host-final.json) |
| K288 | 回归与恢复 | 229 项通过 | 第 35 版 141 个输入已恢复核对。 | 新版本新增 4 项、改动 7 项。 | 保留原有工作区记录。 | [E518](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/tests.json) |
| K289 | 上版漏失复查 | 38 次重建 | 27 次只见一张清晰帧，7 次附近有未归属触发，4 次跳帧。 | 不是 38 次图案识别失败。 | 不补写旧确认。 | [E521](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/audit36.json) |
| K290 | 有序阶段 | 长过渡 0 → 48 / 48 | 按序见到两张前奏、两帧同一终态。 | 第一批只用主终态。 | 同貌替换新增三次干扰。 | [E529](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/paired.json) |
| K291 | 多示范终态 | 双外观 24 → 48 / 48 | 备选终态独立核实 24/24。 | 与顺序单终态比较。 | 外观相似不能当作同一对象。 | [E528](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v86) |
| K292 | 短遮挡恢复 | 1 → 43 / 48 | 第二段空白后须回到该段。 | 关闭或开启 48 ms 遮挡记忆。 | 仅同位、一次空白、时限不续。 | [E529](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/paired.json) |
| K293 | 跨轮位置 | 位置修正后 47 / 48 | 上一轮终态消失后清除旧位置。 | 同轮跳位和多样本冲突仍拒绝。 | 新种子结果不回填主测。 | [E532](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/final-results.json) |
| K294 | 首段两帧 | 双终态 48 / 48 | 加严开头的独立九窗中短遮挡为 46/48。 | 同帧回放消除一条错序提示。 | 单帧开头有额外漏失风险。 | [E534](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/strong-results.json) |
| K295 | 身份边界 | 同位同貌误报 9 / 9 | 主测完整规则另七类干扰未触发。 | 位置和原生细节不证明身份。 | 业务确认仍需独立证据。 | [E528](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v86) |
| K296 | 适用边界 | 只给终态 0 / 48 | 无前奏时旧策略确认 47/48。 | 过长空白再直接给终态未触发。 | 普通出现任务仍用旧策略。 | [E530](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v83) |
| K297 | 授权与重用 | 删除后原版本失效 | 旧编号不能被同名重学替换。 | 撤销后不追加通知。 | 已发消息可能在撤销后提交。 | [E525](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/host.json) |
| K298 | 完整回归 | 237 项通过 | 77 窗独立复算，249 条原生输入重放。 | 第 36 版 145 项输入可还原。 | 当前会话未加载阶段规则。 | [E538](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/tests.json) |
| K299 | 旧误报复测 | 同位同貌 9/9 | 外观序列完整，旧应用逐一拒绝。 | 没有当时实例记录，身份为未知。 | 不能将新证据回填。 | [E541](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/previous-cases.json) |
| K300 | 局部位移 | 移动批确认 46/48 | 同位规则为 0/48。 | 逐步移动不等于同一对象。 | 搜索仍限示范附近。 | [E548](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/verified-summary.json) |
| K301 | 移动中遮挡 | 逐帧 43/48 | 加入实例条件后确认 32/48。 | 过长空白不继续。 | 仅支持前奏中的一次短空白。 | [E547](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v60) |
| K302 | 同位实例替换 | 8 → 0 / 9 | 单项同位换实例，逐帧位移与核对记录对比。 | 四类替换合计 33 → 0 / 36。 | 应用若复用代际仍可误报。 | [E549](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/paired.json) |
| K303 | 真实覆盖取舍 | 134 → 108 / 144 | 可归属干扰通知由 51 降至 0。 | 有记录组确认 108/126，未归属另有 1 条。 | 不能认定真实环境无误报。 | [E548](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/verified-summary.json) |
| K304 | 时间证据 | 2,097 次读取 | 时间未覆盖从早期 810 次降到终版 0 次。 | 109 条历史提示有连续记录。 | 仅 108 条同时完成原始来源与回读核实。 | [E552](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/coverage.json) |
| K305 | 失效分解 | 36 个目标未确认 | 未提供 18、时间等证据未知 9、跳帧 8。 | 另 1 条附近有无法归属提示。 | 不把未知当作发现替换。 | [E551](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/losses.json) |
| K306 | 读源可信边界 | 错误复用 18/24 误报 | 滞后 100 ms 时记录路没有发出提示。 | 来源不披露替换时图案不能补证。 | 普通应用需提供相应适配器。 | [E553](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v58) |
| K307 | 授权与撤销 | 四类撤销后无新增消息 | 停止、停用、删除前奏与注销来源。 | 已发出的标记可能在终止后才完成。 | 当前宿主未装载新版。 | [E555](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/host.json) |
| K308 | 完整回归 | 249 项通过 | 第 37 版 148 个输入可独立还原。 | 原始 9 个旧例和 45 窗实测分镜留档。 | 保持原规则默认。 | [E557](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/tests.json) |
| K309 | 纯视觉并行 | 2–4 个同色同形目标 | 四目标受控窗口正确 480/480。 | 首帧数量不符不分配编号。 | 仅本轮有效，不证明身份。 | [E574](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/guard-capture.json) |
| K310 | 异纹交叉 | 完整路径 666/672 | 最近位置错接 354 次，完整路径 0 次。 | 交叉后 6 个目标均另起候选。 | 每个目标在每帧计一次。 | [E569](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/summary.json) |
| K311 | 短时遮挡 | 3 次全部恢复 | 重新可见到候选反馈中位 44.35 ms。 | 新种子另测 3 次均恢复。 | 超出 460 ms 不再续接。 | [E570](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/paired.json) |
| K312 | 保留未知 | 369 次未给位置 | 其中 360 次为同纹交叉。 | 可评时段错接 0 次。 | 同貌替身需另计。 | [E569](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/summary.json) |
| K313 | 无缝替换 | 同纹三窗全部误续 | 同纹 199/199 个替换时刻沿用旧号。 | 异纹 0/200。 | 纯视觉不确证同一对象。 | [E571](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v102) |
| K314 | 合并保护 | 重叠报框 0/96 | 初测 3 次合并误发布，终版另开窗口。 | 18 次完全缺席均无框。 | 不以消失时的预测代替位置。 | [E572](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/verification.json) |
| K315 | 反馈与显示 | 发送 2,519，接受 2,518 | 内存绘制 2,518 次，P50 为 10.62 ms。 | 1 条反馈被取代。 | 不表示屏幕呈现延迟。 | [E572](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/verification.json) |
| K316 | 丢帧压力 | 连续少 9 帧，21 窗停止 | 原始机会 5,604，保留正确 2,295。 | 断流后失去 2,896 次机会。 | 跳过的 413 次另列。 | [E575](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/loss-check.json) |
| K317 | 液态位置预测 | 独立九窗，只做离线对照 | 约 100 ms：液态平均误差 4.36，匀速 4.68。 | 仅 3/9 窗优于匀速。 | 保留实窗速度预测。 | [E576](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/forecast.json) |
| K318 | 本轮回归 | 260 项全部通过 | 首轮 21 窗与终版 36 窗独立核验。 | 上版 151 项可还原。 | 宿主尚需加载新版。 | [E577](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/tests.json) |
| K319 | 复杂外观示范 | 1–3 视图，工作区复用 | 保存后重开可用。同名重学更换完整编号。 | 视图不进入原提醒示范库。 | 需要重新预览并显式点名。 | [E592](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/host.json) |
| K320 | 单图旋缩 | 明显旋缩 148/148 | 相同区间固定尺寸示范为 0/148。 | 独立复验 144/144。 | 只测局部平面旋转与缩放。 | [E587](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/summary.json) |
| K321 | 第二种外观 | 119/122 | 第二视图出现后，单图 0/122。 | 另批复验 118/121。 | 切换时等第二帧，未报仍在分母。 | [E589](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v39) |
| K322 | 长空白后异位重现 | 主测 3/3，复验 3/3 | 主测空白中位 1.62 秒，重现后 72/75。 | 从首个采样起 97.48 ms，从重绘起 159.30 ms。 | 只确认外观。 | [E590](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/verification.json) |
| K323 | 多位置竞争 | 主测 0/65 给框 | 独立复验的两个不同视图竞争期 0/65。 | 先核对所有位置，再校准。 | 静默不能解释为已认定某个对象。 | [E586](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v40) |
| K324 | 同貌与相似替换 | 相似误续 0/89 | 完全同貌替换 115/115 仍误续。 | 修订后另窗 39/39 误续。 | 真实身份仍需可信外部证据。 | [E595](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/confirmation.json) |
| K325 | 持有反馈与绘制 | 1,230 条反馈，987 次画框 | 原目标定位 872/902，另有 115 次误续替身。 | 宿主发送 P50 为 20.67 ms。 | 隐藏窗口画笔不等于屏幕实显。 | [E590](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/verification.json) |
| K326 | 计算后端选择 | CPU 粗搜 6.00 ms | OpenCL 同步读回中位 34.27 ms。 | 60 张小图、每路 120 次热测。 | 实时保留 CPU，不外推批处理。 | [E593](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/compute.json) |
| K327 | 轻量外观读出 | 相似替身拒绝 21/21 | 已知区域分类 132+46 个目标和 180 个背景。 | 完全同貌拒绝 0/27。 | 只能评价已知裁剪区分类。 | [E594](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/encoder.json) |
| K328 | 终版回归 | 267 项通过 | 重放 2,025 条反馈，另开 11 窗 537 条。 | 第 39 版 154 个组件可还原。 | 当前用户宿主尚未重载。 | [E597](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/tests.json) |
| K329 | 独立对象记忆 | 2–4 个命名对象 | 每组 1–3 个外观，总数不超过 6。 | 工作区原样本按完整版本复用。 | 只存示范，不复用观察权限。 | [E601](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/visual-scene.js) |
| K330 | 位置争用 | 同一位置重复分配 49→0 | 第三个独立目标在 52 帧中均能跟随。 | 无依据关系由 147 降至 0。 | 分开可见的正确位置数不变。 | [E613](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/paired.json) |
| K331 | 可见目标 | 正确 1,576/1,630 | 可评分母内未报 54 次。 | 竞争、替换、局部和全缺席单列。 | 仅验证受控图案。 | [E609](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/summary.json) |
| K332 | 局部遮挡 | 17 次均留下线索 | 右、左、下三种方向，均无旧框。 | 早期变化复验仅 0/16，保留原记录。 | 不由线索推断位置。 | [E610](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v101) |
| K333 | 同帧空间关系 | 正确 595/628 | 终版主测 33 次未报、无可评误判。 | 终版边界另有 1 次阈值误判。 | 不能沿用上一张画面的关系。 | [E612](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/verification.json) |
| K334 | 外观转换 | 原位切换 6 次 | 异位换样复验不记变化，另起候选段。 | 缺席过期后仍能跟随独立目标。 | 不等同业务状态。 | [E611](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v100) |
| K335 | 同貌替身 | 错误沿用 90/90 | 三次替换后的 90 帧关系均另计。 | 几何匹配无法证明同一身份。 | 需可信的独立应用证据。 | [E610](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v101) |
| K336 | 端侧反馈 | 中位 24.08 ms | 内存画笔中位 24.57 ms。 | 主测 1,007 输入，1,002 条反馈。 | 不代表屏幕实显。 | [E612](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/verification.json) |
| K337 | 批量测量 | 125 模板 CPU 15.82 ms | 逐模板同步 85.43 ms，合批 103.24 ms。 | 不替换实时 CPU。 | 仅比较小图粗搜。 | [E614](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/compute.json) |
| K338 | 完整验收 | 273 项插件通过 | 7 项视觉反例、67 窗独立核实。 | 上版 157 个组件已验证还原。 | 当前会话未重载。 | [E617](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/tests.json) |
| K339 | 时间条件编排 | 2–4 个命名对象 | 可试编靠近、远离、区域和有序停留。 | 至多 64 个历史事件。 | 只读规则，未触发写入。 | [E621](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/time-events.js) |
| K340 | 交付主测 | 27 窗，9 类 | 12/12 正确，0 错报。 | 完整中断即清空仅 9/12。 | 独立绘制，先后与画布核对。 | [E625](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/verification-capture.json) |
| K341 | 变化验证 | 18 个额外窗口 | 15/15 正确，0 错报。 | 一见局部便清空只能报 9 条。 | 仅同一自绘场景族。 | [E626](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/challenge-capture.json) |
| K342 | 区域防抖 | 主测边界摆动 3 窗 | 直接阈值 73 次边沿，稳定后 0。 | 消除 37 个无效提醒。 | 小范围临界摆动，不代表所有抖动。 | [E629](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/paired.json) |
| K343 | 实窗时延 | 交付版 2,148 条反馈 | 采集至面板 24.00 / 29.31 ms。 | 满足至提醒 126.54 / 631.33 ms。 | P50 / P95，不是动作回执。 | [E630](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/delivery.json) |
| K344 | 历史错例 | 5 个早期失败窗口 | 改进后同输入纠正 2 个。 | 换段漏一次，同貌替换仍错两次。 | 现场测量和离线重算分开。 | [E628](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/replay.json) |
| K345 | 单帧敏感性 | 逐一删掉 2,148 个样本 | 主测 119 个、变化 165 个变体发生漏报。 | 自然故障率未知；不应跨缺口推算。 | 只读试跑支持 2–48 帧。 | [E631](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/one-drop.json) |
| K346 | 时序干扰 | 864 条相关变体 | 固定每八帧漏一张时，命中 0/96。 | 重复帧 96/96，不重复提醒。 | 逆序和超时单列。 | [E632](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v89) |
| K347 | 液态事件预报 | 160 / 320 ms 两种时距 | 160 ms：液态命中 4/18，误报 11。 | 定常误报 10，概率误差更低。 | 不让预报替代确认。 | [E633](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/final-forecast.json) |
| K348 | 冻结时钟 | 新时序常规与迟到各 256 条 | 双速代价比 EWMA 低 15.59 / 15.90 ms。 | 两批均为仿真；含漏检罚值。 | 在真实来源上测调度收益。 | [E634](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/clocks.json) |
| K349 | 旧路线复核 | 七项同组样本重算 | 三档罚值仅 Vision 通过稳健性筛查。 | 新前兆失配试验无稳定收益。 | 不切换默认。 | [E635](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/sensitivity.json) |
| K350 | N24 诊断 | 32 条合成轨迹 | 704 项逐帧判断与独立试跑相符。 | 52 次变少、20 次改时、0 次变多。 | 纯观察诊断，非动作接入。 | [E637](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/probe.json) |
| K351 | 发布与愿景 | 285 项插件测试通过 | 第 41 版 161 项可还原。 | 受控实测 6/18；真实写入完整通过 0/6。 | 三款竞品按公开资料比较。 | [E639](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/PROGRESS.zh.md) |
| K352 | 双应用任务 | 正式 21 类，每类 6 个种子 | 48 完成、66 拦截、12 未决。 | 72 个字段整体核对；只计符合任务要求的结果。 | 保留临时副本以外的正式写入门槛。 | [E648](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/office-audit.json) |
| K353 | 实际落盘 | Office 120 次保存并重开 | 发布 102 份，3,468 个非目标字段无错写。 | 18 份未发布，锁冲突、旁路变动、发布前停止各 6。 | 另测格式、宏外文档与异步保存。 | [E649](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/audit_office.py) |
| K354 | 记录身份 | 42 个需同时写入的任务 | 两个应用的目标行号 42 次不同。 | 按唯一编号与实例定位，缺失或重复时拦截。 | 增加隐藏行、合并单元格和表外记录。 | [E648](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/office-audit.json) |
| K355 | 中断与改口 | 18 次停止、6 次改口 | 停止后无新增发布，改口只写新目标。 | 两步间停止不撤回已完成的第一步。 | 独立人机交互和迟到命令另测。 | [E650](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/proof.json) |
| K356 | 崩溃恢复 | 18 次独立控制器退出 | 12 次核实后完成，6 次保持未决。 | 重新取得测试许可前禁止派发。 | 旧应用仍在处理时不能自动重试。 | [E650](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/proof.json) |
| K357 | 技能重用 | 独立进程重开 | 126 份正式记录和 48 个布局变体核对一致。 | 18 份正式输入拒绝读值，结果不等于任务完成。 | 继续验证真实新工作簿驱动。 | [E651](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/reuse.json) |
| K358 | 应用开销 | 42 个双更新任务 | 中位 1,027.29 ms，P95 1,186.62 ms。 | 不含预先生成副本和启动 Office。 | 资源另测 12 次，不与主批混合。 | [E652](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/resources.json) |
| K359 | 首组可用读数 | 交付版 36 个成对窗口 | 预热后 P50 83.20，P95 96.26 ms。 | 由准备起算 P95 298.89 ms。 | 两次独立批次中一批 P95 超 100 ms。 | [E655](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/summary.json) |
| K360 | 长间隔 | 两路径各 1,728 次输入 | 超过 120 ms 的帧距 68→0。 | 每窗仍不多于 48 张。 | 持续负载与外部丢帧另验。 | [E656](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/confirm-capture.json) |
| K361 | 画布条件至面板 | 每种方法 30 次有效事件 | P95 568.24→349.68 ms；均无错报。 | P50 125.23→140.84 ms。 | 按窗口配对均差区间跨零，不替换默认。 | [E657](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/paired.json) |
| K362 | 交付与回退 | 插件 289 项、独立账本 73 项 | 11 项审计反例均拒绝，前版 165 项可恢复。 | 工作区版和试验宿主；未重载常驻会话。 | 真实写入仍需独立验收。 | [E661](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/release.json) |
| K363 | 异步任务 | 24 类 × 6 组 | 60 完成，30 停止，18 拒绝。 | 复核 18，未决 18。 | 分开报告处置与完成。 | [E668](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/formal-audit.json) |
| K364 | 真实落盘 | 264 个入队请求 | 234 受理，228 次发布。 | 216 个步骤凭据和终值相符。 | 只有终值不算完成。 | [E669](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/integrity.json) |
| K365 | 停后效果 | 24 次已受理后停止或改口 | 18 次停止后才落盘，另 6 次只有回执迟到。 | 停后落盘延时中位 429.52 ms。 | 旧代次无新增派发。 | [E669](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/integrity.json) |
| K366 | 控制器退出 | 30 次硬退出 | 24 次复核后完成，6 次保留未决。 | 进程退出不解除独立执行者。 | 整机重启、网络服务另测。 | [E668](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/formal-audit.json) |
| K367 | 应用内屏障 | Word 和 Excel 各 12 次 | 撤回、允许旧步生效、控制器退出、换实例各 6 次。 | 区分暂存与目标替换。 | 未作真实用户桌面输入。 | [E670](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/inside.json) |
| K368 | 操作去重 | 48 组重复保护检查 | 同操作重送、另起执行和变更绑定均拦截。 | 只有明确未应用才再授权。 | 不提供通用写入。 | [E665](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/control.py) |
| K369 | 只读回执推演 | 264 份正式请求的事件投影 | 同绑定提交值冲突仍报告提交时刻。 | 收到停止后才落盘与回执迟到分列。 | 输出不能作为真实凭证。 | [E672](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/projection.json) |
| K370 | 分块布局 | 144 份真实读回投影 | 另 96 个布局变体，72 项拒绝。 | 跨进程、工作区和恢复测试通过。 | 未验证任意新应用自动适配。 | [E673](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/layout.json) |
| K371 | 精搜准备 | 1,090 张原图 | 初次精搜模板 7,920→568。 | 首帧模型耗时中位 31.30→19.43 ms。 | 后续帧无持续加速证据。 | [E674](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/parity.json) |
| K372 | 双目标首响 | 两批 36 对 | 预热后两批 P95 85.91 / 85.59 ms。 | 含准备合计 P95 291.38 ms。 | 不代表冷启动达标。 | [E675](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/summary.json) |
| K373 | 中文打断 | 固定参考声校准 | 停止 24/24，其他误停 0/60。 | 输入破坏后仅 12/24，误停 5/60。 | 不是物理双工试验，不接实时控制。 | [E679](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/drift.json) |
| K374 | 回归与版本 | 296 项插件、73 项账本 | 四份原件复原，前 166 项已核对。 | 新版本 168 项。 | 当前常驻宿主未重载。 | [E682](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/release.json) |
| K375 | 独立重开 | 28 类 × 4 个输入 | 112 项任务，三进程退出 116 轮。 | 56 完成、32 复核、12 未决、12 停止。 | 严格分列停止和任务完成。 | [E690](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/formal-audit.json) |
| K376 | 库存提交 | 312 个真实测试库事务 | 业务号与确认步骤对应，旁路 560 行无误改。 | 外部漂移由试验注入，另计。 | 只验证自建本机服务。 | [E686](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/service.mjs) |
| K377 | 事务中断 | 首步和复检各 4 次 | 8 次回滚后均查询到原受理记录。 | 不凭未提交的数量确认完成。 | 增加断电、存储故障和服务不可达。 | [E690](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/formal-audit.json) |
| K378 | 恢复位置 | 116 个重开轮次 | 旧临时许可全部失效，108 次旧请求被拒。 | 另 8 轮在发出前退出，没有旧包。 | 外部签发仍待验收。 | [E687](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/host.mjs) |
| K379 | 接管时延 | 正式 112 个任务的首次重开 | P50 239.88 ms，P95 259.81 ms。 | 独立查询 P50 3.28 ms、P95 6.10 ms。 | 不含系统启动与后续操作。 | [E690](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/formal-audit.json) |
| K380 | 新旧主争用 | 12 组旧宿主在线 | 每次 2 个候选，仅 1 个取得下一代次。 | 36 次旧主、败方、过期请求均受阻。 | 应用确认后才算完成换主。 | [E693](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/races.json) |
| K381 | 交接空档 | 12 组补验 | 8 条在空档内投递，8 条仍获受理。 | 服务换主后 12 条旧包均被拒绝。 | 旧动作的效果需重新报告。 | [E694](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/gap.json) |
| K382 | 输入推断 | 112 份正式快照、120 项变体 | 四条完工样例无法区分流转和完成列。 | 一条中间状态可解除歧义。 | 新增变体 96 项按冲突拒绝。 | [E695](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/layout.json) |
| K383 | 首次响应 | 24 对新进程画布 | 原版 P95 301.08 ms，候选 285.74 ms。 | 复验均差区间跨零；两路均无预热。 | 保持原节奏，继续优先降低启动成本。 | [E702](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/evidence.json) |
| K384 | 完整提醒 | 18 对含有效事件的窗口 | 两路均 24/24；候选仅 7 对更快。 | 提醒 P95 从 279.11 增至 335.83 ms。 | 不将候选用于默认路径。 | [E702](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/evidence.json) |
| K385 | 语音插话 | 两批共 448 条合成输入 | 分段重估命中 126/128，误停 0/320。 | 416 个不同波形；分段最长缓存 128 ms。 | 实麦和多人打断仍需验证。 | [E701](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/audio-1.json) |
| K386 | 恢复诊断 | 45 项冲突与撤销组合 | 无真实业务访问或重发授权。 | 仅核对输入内部一致性。 | 外部应用事实仍需独立核实。 | [E692](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/takeover-preview.js) |
| K387 | 版本兼容 | 303 项插件与 73 项账本回归 | 24 份变造审计记录均被拒绝。 | 复原上一版 168 个组件并核对归档。 | 本版仅工作区与独立宿主。 | [E705](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/release.json) |
| K388 | 真实回环 | 36 类 × 4 个输入 | 76 完成，20 复核，44 未决，4 停止。 | 804 次业务写入，8 次免检跳步。 | 真实公网和跨机服务仍待验证。 | [E713](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/formal-audit.json) |
| K389 | 发送与接受 | 836 次客户端发送 | 40 断开、4 份响应截断、4 超时。 | 需结合服务独立记录判断。 | 不能因连接关闭推断未送达。 | [E712](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v66) |
| K390 | 重查失效 | 1,016 次业务核对 | 20 次无回复，16 次版本或请求号不符。 | 无效读数不允许推进检查点。 | 服务查询与命令重新发送分列。 | [E726](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/evidence.json) |
| K391 | 多次重连 | 八步中第 2、5、7 步分别中断 | 四项都按原业务号恢复并完成。 | 32 次实际写入，12 轮重连。 | 未覆盖长时间真实服务断连。 | [E713](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/formal-audit.json) |
| K392 | 换主时刻 | 12 次旧宿主在线补测 | 服务换主后 8 次旧包被拒。 | 申请没送达时 4 次旧主持有权仍有效。 | 以服务条件登记为准。 | [E716](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/handover.json) |
| K393 | 保留期限 | 60 / 180 服务逻辑秒 | 16 次过期均保留未决。 | 最高已处理步号另存，不可恢复全部细节。 | 不从当前值推断完整结果。 | [E710](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/service.mjs) |
| K394 | 实际清理 | 六个独立 HTTP 服务 | 1.2 秒和 2.8 秒两个真实期限。 | 过期后重启并重投，原业务仍各一笔。 | 依赖持久步骤上限。 | [E717](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/wall.json) |
| K395 | 常驻诊断 | 12 条显式合成输入 | networkProbe 本会话可调用。 | 所有结果均无写入或重发权限。 | 未接通真实业务状态。 | [E719](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/probe.json) |
| K396 | 选择开发样例 | 十列变换、七条记录 | 按歧义选 3 条，顺序查看 7 条。 | 144 份正式快照和 120 个变体验证。 | 既有开发数据和字段含义由任务提供。 | [E720](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/layout.json) |
| K397 | 冷启动对照 | 24 对不预热试验 | 原路径 P95 296.28 ms，候选 296.22 ms。 | 平均配对差区间跨零。 | 保留原解释器配置。 | [E726](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/evidence.json) |
| K398 | 短处理块 | 64 ms 估计，448 次合成输入 | 128/128 停止命中、0/320 误停。 | 压力组仅 11/48 命中，误停 8/120。 | 不接真实语音控制。 | [E725](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/contrast-0.json) |
| K399 | 交付与回退 | 308 项插件、73 项账本回归 | 32 种变造记录均被审计拒绝。 | 上版 170 个插件组件可恢复。 | 不继承临时授权。 | [E729](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/release.json) |
| K400 | 无回执副本 | 32 类×4 个正式输入 | 36 直接满足，12 采纳后满足。 | 28 复核、12 未决、28 冲突、12 停止。 | 仅合成记录，另 32 项预试。 | [E740](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/formal-audit.json) |
| K401 | 内容与归属 | 四类成对过程，每类 4 对 | 16 对读数一致而来源不同。 | 旧值也可能是外部恢复的结果。 | 文件与应用读同一内容，不能证明写入来源。 | [E753](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/evidence.json) |
| K402 | 保存与查询 | 164 次单步意图，380 次专门重读 | 宿主保存 148 次；外部保存 44 次。 | 80 次缺完整回复，原步骤重发 0。 | 核实应用业务字段，不证明仅保存一次的业务语义。 | [E739](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v92) |
| K403 | 重开与交还 | 决策进程重开 88 次 | 未决阻断 88 次，旧选择拒绝 8/8。 | 4 次重新核对再提示，12 次采用现状。 | 仅演练；每个后续修改另需新确认。 | [E737](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/host.mjs) |
| K404 | 累加归属 | 累加与外部同额变化 | 12 项均保留复核。 | 包括 4 次明确尝试采纳。 | 即使调用正常返回，计数也不是事件流水。 | [E740](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/formal-audit.json) |
| K405 | 条件任务图 | 七种实际目标，另做 1–12 节点模拟 | 72 张图共 468 节点；373 赋值、54 核对、41 跳过。 | 11 个未决阻断，12 种无效图被拒。 | 图试验在内存进行，未并入 Office。 | [E744](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/graphs.json) |
| K406 | 按失败补读 | 两组列名，共 12 个别名 | 选择 4 组快照，顺序需 10 组。 | 少了实例与编号证据时保留 4 处歧义。 | 给定成对导出和候选字段。 | [E746](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/layout.mjs) |
| K407 | 跨应用修订 | 终局变体 256 份 | 248 读对，8 项身份冲突拒绝。 | 另 96 个变体，16 读对，80 拒绝。 | 只读修订；未自动适配未知业务语义。 | [E745](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/layout.json) |
| K408 | 双帧冷启动 | 主测 24 对，无驻留进程 | 首对正确 P95 227.71 → 83.14 ms。 | C# 23/24 对在 100 ms 内报出。 | 从进程创建起，不计取帧、合成和绘制。 | [E749](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v93) |
| K409 | 身份压力 | 额外 12 对；两路共用画面 | 同貌替换单窗 36/36 帧都误续。 | 两路对 1,727 帧的判分类别一致。 | 不是跨场景等效或身份认证。 | [E753](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/evidence.json) |
| K410 | 固定长回声 | 两批合并，64 ms 块 | 扩窗后命中 3/32 → 29/32。 | 误停 20/80 → 0/80。 | 参考声已知，未统计真人和采集延迟。 | [E753](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/evidence.json) |
| K411 | 旁路口令 | 另一合成声说停止 | 扩窗 64 ms 误停 31/80。 | 其中无近端 16/16 都误停。 | 低回声不等于分清说话人。 | [E753](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/evidence.json) |
| K412 | 声场综合 | 560 条混音 × 三条路径 | 扩窗 64 ms 仅检出 58/160，误停 47/400。 | 整段滤波 P95 38.76 → 110.71 ms。 | 离线整段计时，不用于实时动作。 | [E753](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/evidence.json) |
| K413 | 诊断和审计 | 隔离宿主 20 种只读诊断 | 正式 6 种基础变造与 24 种补充变造被拒。 | 不返回写入或重发权限。 | 常驻宿主未展示新入口。 | [E754](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/proof.py) |
| K414 | 发布与回退 | 318 项插件，73 项账本测试 | 在隔离副本恢复两份旧文件。 | 核对前版 172 个插件文件。 | 不改变用户文档、旧版成品或运行配置。 | [E758](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/release.json) |
| K415 | 白皮书交付状态 | 核心 8 项，按需 10 项 | 6 项限定实测、4 项已接入、8 项部分实现。 | 核心 4 项仍为部分实现。 | 不把状态比例换算为完成率。 | [E759](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/README.zh.md) |
| K416 | 只读源码审阅 | 四个独立诊断函数 | 17 个文件，1 项锁定依赖，27 项测试通过。 | 不含设备、权重或截图。 | 源码权属和许可证待确认。 | [E765](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/clean-core.json) |
| K417 | 完整插件内部包 | 从新目录解压 | 228 个文件，4 项锁定依赖，318 项测试通过。 | 安装脚本禁用，离线恢复缓存。 | 未在不同机器安装。 | [E766](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/clean-plugin.json) |
| K418 | 实际分发清单 | 原 npm 预览 276 个文件 | 内部候选实际 npm 文件 226 个，核心 15 个。 | 工作区结果目录 53 份仅保留 1 份自绘事件。 | 不直接发布开发目录。 | [E763](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/archives.json) |
| K419 | 独立宿主 | 从解压后源码注册 | 20 组只读诊断与原答复一致。 | 未修改现用配置。 | 不等于常驻插件已更新。 | [E768](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/mounted.json) |
| K420 | 模型分发核对 | 三个 f32 和一个 npz | 已追溯到训练或导出程序。 | 语料按样本核对；文本模型也需复核。 | 内部审阅，未授予公开许可。 | [E769](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/plugin/MODEL_SOURCES.md) |
| K421 | 接管后晚写 | 三条路线各 48 组 | 每路 20 项在接管前完成，28 次尝试晚写。 | 无条件更新晚写 28 次全部生效。 | 真实本机 SQLite，非跨设备。 | [E776](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/late-audit.json) |
| K422 | 内容版本保护 | 28 次迟到尝试 | 16 次被拦，另 12 次旧写仍生效。 | 只核对内容，持有者变化可能不可见。 | 不能只检查版本未变化。 | [E775](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v74) |
| K423 | 持有代次保护 | 28 次迟到尝试 | 同一事务核对版本、原值与持有者，28 次被拒。 | 没有覆盖外部更改。 | 要求实际写入端提供并执行条件更新。 | [E773](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/writer.py) |
| K424 | 改动后恢复 | 12 份最终仍为 Ready 的记录 | 8 份可见版本变化，4 份因无版本交还。 | 仅比较现值会放过全部 12 份。 | 不把合成选择当作真实确认。 | [E774](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/judge.mjs) |
| K425 | 交还选择 | 60 个模拟提示 | 旧选择重复使用全部失效，仅 8 个建立新基准。 | 没有执行后续动作。 | 未验真人误确认和撤回。 | [E776](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/late-audit.json) |
| K426 | 独立审计 | 144 组配对轨迹 | 拒绝 48 份变造。 | 追踪内容、版本、持有代次和实际受影响行数。 | 本地重放不能证明外部服务行为。 | [E777](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/late_audit.py) |
| K427 | 公开预览 | GitHub 发布 | 已开放源码查阅和预览版直接下载。 | 下载后对比 ZIP 与 SHA-256，匹配。 | 个人非商用免费，商业另签。 | [E781](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/public.json) |
| K428 | 应用核验入口 | /pulse verify | 网页只能证实现值，真实来源另查业务流水。 | 仅用户命令触发核验，模型不能代选。 | 接入须注册合适的受信来源。 | [E783](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/VERIFY.zh.md) |
| K429 | 证据时效 | 最早样本 350 ms，单次时钟区间 80 ms | 8 项证据过期和 4 项偏移冲突被拦。 | 时间上限覆盖后续查询等待。 | 同机时钟注入，物理跨机另验。 | [E784](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/sense/verification.js) |
| K430 | 跨来源身份 | 隔离 Edge、应用记录和流水 | 120 项中 8 项确认生效，其余 112 项无误报。 | 行重排可核对，替换、遮挡、重复不通过。 | 不保证纯视觉识别同貌替身。 | [E790](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/formal.json) |
| K431 | 用户选择 | 20 份提示 | 8 次采用现状，4 次再核对基准。 | 30 秒单次选择，60 秒内可再比一次。 | 仅内存摘要，不能发出动作许可。 | [E794](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/audit.json) |
| K432 | 接管与撤销 | 4 次核验中接管、4 次中止 | 均未报告写入成功。 | 另 4 次跨会话选择被拒。 | 不能撤销第三方在途操作。 | [E790](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/formal.json) |
| K433 | 无流水的文档 | Excel 和 Word 各 18 项 | 未确认任何原操作，也未给出采纳入口。 | 真实读取应用 59 次、请求文件读回 29 次。 | 实验专用适配器未随插件发布。 | [E792](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/office-records.json) |
| K434 | 独立读取时效 | 36 个应用任务 | 10 次超时效，Word 9 次、Excel 1 次。 | 每次显式丢弃旧证据。 | 需降低读回成本，不能靠放宽门槛。 | [E794](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/audit.json) |
| K435 | 插件回归 | 全新目录解压，无需安装依赖 | 326 项测试通过，另有 20 组诊断与 6 项命令核验。 | 未更改常驻配置，主分支与附件源码相符。 | 未验证所有声明的 Windows 环境。 | [E796](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/verified.json) |
| K436 | 独立审计 | 2 类各 4 份变造 | 8 份变造全部被拒。 | 保留真实记录与失败边界。 | 实验不代表所有商业系统。 | [E793](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/audit.py) |
| K437 | 程序授权 | 同一个公开程序 | 个人非商业免费；企业内部及接单先授权。 | 没有独立的企业功能包。 | 研究商用和再分发分别书面约定。 | [E802](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/COMMERCIAL.md) |
| K438 | 研究分支 | 15 个项目目录，7,025 项清点 | 4,570 份研究条目直接纳入 Git。 | 2,444 份从 27 卷复原。 | 11 项列上游或再生成方式。 | [E801](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/archive.json) |
| K439 | 模型与来源 | 685 份参数和检查点 | 628 种不同文件摘要，含重复和失败候选。 | 四份运行参数匿名单独下载验证。 | 不宣称 685 种模型；上游许可独立。 | [E803](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/RESEARCH.md) |
| K440 | 合成模型复算 | 两套模型参数 | 逐项相符，重放 4,000 条分片流和 288 条时序。 | 自绘夹具 180 次安全停止。 | 不含实际网络或人工等待。 | [E805](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/synthetic.json) |
| K441 | 本地只读窗口 | 不放宽 350 ms 时效 | 打开一次、两次现场读取、独立查询与关闭核实。 | 缺失关闭依据或版本不符即拒绝。 | 属于可选适配器接口。 | [E807](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/sense/verification.js) |
| K442 | 初测时效 | Word 双读 24 对 | 重复打开过期 18，单次打开过期 3。 | 保留复核结论，不把超时记作未执行。 | Excel 此组逐格读的均差区间跨零。 | [E810](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v57) |
| K443 | Word 整表复验 | 另 24 个同输入三路对照 | P95 从 379.86 降至 200.76 ms。 | 证据过期 16 → 0。 | 仅自生成普通表，不含真实客户。 | [E813](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v56) |
| K444 | Excel 整表复验 | 另 24 个同输入三路对照 | P95 从 261.96 降至 142.00 ms。 | 两路均无过期。 | 整表值读取须拒绝公式。 | [E813](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v56) |
| K445 | 同值归属 | 两组正式 360 次核验 | 没有确认无凭据写入；没有提供补发。 | 58 份变造记录均被独立拒绝。 | 应用与文件仍共享内容来源。 | [E815](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/audit.json) |
| K446 | 交付版回归 | 第 50 版程序 | 解压后 333 项通过。 | 另核对 20 项只读诊断、6 项宿主命令。 | 实际跨机器安装和升级另测。 | [E816](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/verified.json) |
| K447 | 公开访问 | 双分支和配套附件 | 主程序 ZIP、校验文件、源码归档均匿名通过。 | 研究分支 4,581 个 Git 对象和 27 个分卷核对。 | 不把资料公开等同于自由商用。 | [E819](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/release.json) |
| K448 | Pulse 名称 | Windows 和中英文显示 | 安装包、插件标题和使用文档统一为 Pulse。 | 原许可及历史下载路径保留。 | 不按商业与个人用途拆分程序。 | [E822](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/verified.json) |
| K449 | 请求绑定 | 三次响应分别核对 | 每次应用读数及中间回执对应自己的查询。 | 来源代次一致，允许序号跳跃。 | 要求上游真实提供，禁止客户端补造。 | [E826](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/sense/verification.js) |
| K450 | 双路径实测 | 28 类 × 4 个输入 × 2 条路径 | 首批 224 次核验，复验另 224 次。 | 同机独立进程、HTTP 和 SQLite。 | 时钟跳变为注入，非双设备。 | [E834](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/formal.json) |
| K451 | 顺序反例 | 每批每路 36 个顺序异常 | 新路径两批分别拒绝 36/36。 | 兼容模式不提供新增检查。 | 并非所有顺序异常都对应业务误判。 | [E837](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/strict-audit.json) |
| K452 | 接管后旧响应 | 每批每路 8 个旧状态 | 兼容路径各批误认 8 次，顺序核验均为 0。 | 新持有者 8，旧读数 7。 | 仅为夹具判定，无执行或重发。 | [E836](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/strict.json) |
| K453 | 重开与采纳 | 每批 17 个服务进程 | 实际切换 16 次。选项期间代次变化或序号重置被阻断。 | 每路 12 个已用选择均无法复用。 | 受控选择，不视为真人操作批准。 | [E835](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/audit.json) |
| K454 | 正常响应 | 每批每路 16 项 | 正常、固定偏移、短时扰动、合法跳号均通过。 | 顺序路径 P95 分别为 45.40、45.09 ms。 | 样本少且尾部更慢，不宣称提速。 | [E837](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/strict-audit.json) |
| K455 | 预试与审计 | 首次 56 项、另验 56 项 | 2 项拒绝理由混淆，修订复验通过。 | 48 份变造被独立拒绝。 | 预试不并入正式业务结果。 | [E835](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/audit.json) |
| K456 | 显式要求 | 来源名后加 ordered | 不支持时，在读取记录与查流水前停止。 | 恢复与采用时保留原要求。 | 未声明的普通命令沿用兼容检查。 | [E825](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/VERIFY.zh.md) |
| K457 | 解压核验 | 0.3.0-preview.4 | 345 个回归、20 组诊断和 8 项命令通过。 | 未登录重下 ZIP 与标签源码。 | 其他机器、长期恢复和设备实测仍待验。 | [E821](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/public.json) |
| K458 | 外观与同窗记录 | 12 类各 4 窗 | 1,460 帧，同帧定位器报 1,396 个双框，记录核对后 908。 | 1,440 份反馈实际绘制。 | 没有框不等同于原始定位错误。 | [E851](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/vision-audit.json) |
| K459 | 替换与撤销 | 四种替换或容器变化各 4 窗 | 16 次均终止，首次旧对象替换帧 0/16 误续。 | 4 个额外纯外观窗口续报替身 144 帧。 | 两路运行时长不同，不作同分母比较。 | [E847](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/formal-capture.json) |
| K460 | 真实提醒 | 4 个正常窗和 44 个异常窗 | 正常 4/4，异常组未产生提醒。 | 逐帧同输入重算，外观 20、记录 4。 | 减少含主动放弃，不全部称为误报。 | [E851](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/vision-audit.json) |
| K461 | 同窗时效 | 1,440 份绘制含空框 | 采集到画框 P95 为 25.483 ms。 | 16 次替换后停止判定 P95 为 45.95 ms。 | 自绘面板位图，不代表屏幕实际刷新。 | [E852](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/timing.json) |
| K462 | 歧义与失效 | 完整证据不足须撤框 | 歧义 144 帧，过期及版本倒退 288 帧。 | 记录缺失与遮挡不累计停留。 | 来源换窗或撤销不得自动恢复。 | [E843](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/live-follow.js) |
| K463 | 历史同貌替换 | 旧窗口共 48 帧 | 复现替换后 36 帧继续给框和一次提醒。 | 从画布构造模拟记录后不再继续。 | 仅历史模拟，独立于 48 窗正式测试。 | [E850](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/verdicts-legacy.json) |
| K464 | 双麦前向判断 | 两批 672 条合成混音 | 正前方独立停止 32/32；仅侧方 0/112 误停。 | 同方向干扰仍误停 112/112。 | 方向不识别说话人，不接设备停止。 | [E859](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/audio-audit.json) |
| K465 | 重叠口令 | 目标和旁声同时发出 | 整段前向限制使应停词从 32/32 降至 0/32。 | 双说混合拒绝，不能替代本地停止。 | 分母是 32 条目标词，非真实使用频率。 | [E859](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/audio-audit.json) |
| K466 | 声道相减复验 | 另 224 条输入，四种声场 | 停止命中均为 57/64；误停 64/160 → 22/160。 | 同向干扰仍为 18/40。 | 研究方案，未上线。 | [E860](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/sep-extra.json) |
| K467 | 实际解释路径 | 临时程序模拟 PCM 输入 12 条 | 原解释器调用 5 次，前向限制后 1 次。 | 包序中断两路均拒绝。 | 未使用真实设备或外部模型。 | [E857](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/pipe.json) |
| K468 | 异常审计 | 60 份视觉与 72 份语音变造记录 | 132 份均拒绝。 | 另有 2 条超长请求验证拒绝。 | 完整音频离线计分，无截短代替。 | [E862](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/verify.py) |
| K469 | 版本验收 | 0.3.0-preview.5 | 357 项回归、13 项宿主检查及 20 组历史诊断均通过。 | 匿名对比安装包及标签源码。 | 异机安装、升级与长期稳定性另验。 | [E863](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.56/pulse-ui-lab/source-continuity/verified.json) |
| K470 | 独立进程场景 | 4 个种子 × 56 类 | 224 条记录、17 个服务进程、mismatches=0。 | ordered 与兼容路径各 112 条。 | 不验证外部服务真实性。 | [E867](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/strict.json) |
| K471 | 重启与旧回执 | 16 次重启、48 条异常回执 | ordered 全部拒绝旧选择、缓存、重复序号和旧 challenge。 | 兼容路径不提供顺序保证。 | 不能把现值升级为旧操作成功。 | [E868](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/continuity-audit.json) |
| K472 | 中断与撤销 | 24 条断开、停止或撤销 | 全部停止核验，不发布过期结果。 | 原操作不会自动重发。 | 真实跨设备断连另验。 | [E869](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.57/pulse-ui-lab/continuity-check/README.zh.md) |
| K473 | 第53版审计 | 30 项单元 + 224 条进程 | 单元核验 30/30，独立进程 224/224。 | 只覆盖受控适配器。 | 发布包和匿名下载另验。 | [E870](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.57/pulse-ui-lab/continuity-check/release-notes.zh.md) |
| K474 | 脱敏终态统计 | 来源撤销、窗口切换、正常结束 | 终态摘要保留结束原因、帧数、跳过数和同窗计数。 | 新观察会清除旧摘要，60 秒后过期。 | 不保留目标、来源或应用记录。 | [E871](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/README.zh.md) |
| K475 | preview.6 回归 | 358 项主包测试、13 项宿主检查 | 358/358 通过，独立宿主挂载成功。 | 仅自建测试源。 | 真实应用安装和长时运行另验。 | [E872](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/verified.json) |
| K476 | B07 终态边界 | 2 个工作区、记录计数和敏感字段回归 | 来源撤销与工作区改变均只返回脱敏摘要。 | 不恢复旧位置或选择。 | 需真实应用交接验收。 | [E873](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/README.zh.md) |
| K477 | 采用与基准的时钟连续性 | 两条路径 × 4 次跳时，另 4 次小偏移 | 旧版 8 次继续，新版 8 次首读中断；1 ms 对照 4/4 完成。 | 只有同机时钟注入，序号正常递增。 | 真实双机漂移与网络抖动。 | [E880](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/REPORT-v0.59.zh.md) |
| K478 | 原因、阶段与中断恢复 | 每版 4 × 27 条；另验 18 种变造 | 新版 28 次完成核验、80 次中断，76 次有诊断、4 次停止清空。 | 中断不表示业务失败；变造全部拒绝。 | 延迟流水、真实断连和在途交接。 | [E877](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/b08-audit.json) |
| K479 | preview.8 发行验收 | 解压程序与隔离 DSH 宿主 | 主包 370/370（含专项 42 项）；16 项宿主检查、20 次调用。 | 匿名比对安装包、摘要和 210 份源码。 | 异机安装、升级和长期使用。 | [E879](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/verified.json) |
| K480 | 整任务实测 | 4 次独立启动，每轮 3 份文档 | 24 次保存重开；2,136 次非目标格检查未发现偏差。 | 行序不同，工作表结构固定。 | 增加第二套布局和异机版本。 | [E886](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/flow-dev/runs.json) |
| K481 | 改口与身份 | 每轮 4 个异常场景，另有一次改口 | 16 次异常均无写入；4 次改口后旧任务停止。 | 已写入的正确项不会撤销。 | 真实人工改口和在途请求。 | [E887](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/flow-dev/audit.json) |
| K482 | Office 控制进程中断 | 完成写入后强制终止控制器 4 次 | 4 次无回执保留未决、回执恢复后只查不重发。 | 见证由夹具登记。 | 存盘后尚未记账的崩溃。 | [E884](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/flow/README.md) |
| K483 | SQLite 对账 | 2 步 × 4 个退出点 | 4 次查账恢复，4 次保留未决，恢复阶段无新授权或重发。 | 独立服务使用合成记录。 | 原生业务流水、跨机持有权。 | [E888](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/handoff-dev/validation.json) |
| K484 | 视觉与指令 | 10 种条件 × 4 个相位 | 40 组仅 4 个稳定条件加明确确认通过，36 组阻断。 | 无语音设备或音频输入。 | 真人同步对话与接管。 | [E889](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/flow-dev/replay.json) |
| K485 | 预测与模型 | 上一阶段 240 个留出配对；13 条离线路线 | 预测命中 21,148 → 22,266；读取 146,304 → 132,434。 | 合成网格；模型只测可运行和预算。 | 相同算力下实窗任务对照。 | [E893](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/staged-dev/validation.json) |
| K486 | 本地候选验收 | 开发树、离线隔离目录各跑一次 | 各 413/413 通过，含 80 项专项；可回退到原预览源码。 | 首次候选失败已另记。 | 独立机器宿主安装。 | [E892](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/flow-dev/validation.json) |
| K487 | 保存与回执断点 | Excel、Word 各 8 个新文件 | 16 次落盘后强退；重开时均无回执。 | 4 行 × 5 列数据，两套布局。 | 补应用进程崩溃与服务重启。 | [E896](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/save-gap-dev/runs.json) |
| K488 | 结算与持有权 | 4 种条件各 4 次 | 8 次经查原回执结算，8 次保持未决。 | 新值相同不能证明操作归属。 | 接入真实业务方可查流水。 | [E897](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/save-gap-dev/audit.json) |
| K489 | 换号与重发 | 16 次换号，另有三组模拟对照 | 换号阻断 16/16；实际恢复重发 0，恢复授权 0。 | 文档稳定标识和本机 SQLite 必须一致。 | 跨主机和文件别名验证。 | [E898](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/save-gap-dev/comparison.json) |
| K490 | 完整性与回归 | 304 次非目标格检查，24 组变造 | 未发现错格；变造全拒绝。源码及解包候选各 422/422，含 89 项联测。 | 试验服务存活，未测试断电。 | 异机安装、人工确认和长时运行。 | [E901](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/save-gap-dev/validation.json) |
| K491 | 双进程恢复 | 2 应用 × 2 布局 × 4 条件 | 16 对进程均退出并重启；初查确认 4 份，最终 8 份。 | 首查和末查分母相同。 | 应用本身异常退出。 | [E906](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/dual-recovery-dev/runs.json) |
| K492 | 服务侧延迟结算 | 4 份未发布，4 份已发布 | 已持久化且未换代的 8 份均确认，无重发。 | 测试服务校验结果摘要。 | 原生业务流水与授权。 | [E905](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/file-witness.js) |
| K493 | 文件身份与接管 | 硬链接、改名与等内容副本各 16 份 | 12 份找到原身份，4 份未认领；16 个新副本均被拒绝。 | 匹配身份仍须核实持有代次。 | 网络盘、文件系统对象复用。 | [E907](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/dual-recovery-dev/audit.json) |
| K494 | 异常记录与回归 | 304 个旁路数据格、32 个审计变造 | 0 个非目标格变化；变造均拒绝，整树及解包候选各 433 项通过。 | 11 项新增单测包含在 100 项联测中。 | 干净设备安装和长期运行。 | [E909](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/dual-recovery-dev/validation.json) |
| K495 | 实时采样入口 | 10 个方向、13 个选项 | 首次预览加载；CPU 和 CUDA 面板每条路线均有实际采纳。 | 选用后仅调预览节拍。 | 更多设备和窗口类型。 | [E912](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/runtime/catalog.json) |
| K496 | 前缀与一致性 | 13 条路线 × 2 设备 | 冻结输入逐步复现；后半段扰动未影响已选前缀。 | 固定 64 刻，另有缺省零通道输入。 | 真实传感抖动与未见布局。 | [E914](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/parity-cpu.json) |
| K497 | 面板真实采纳 | 13 条路线 × 2 设备 | CPU 448 / 575；CUDA 609 / 773；按应用确认逐帧计数。 | 时长不同，不用总数作硬件排名。 | 等时长多机对照。 | [E918](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/audit.json) |
| K498 | 固定预算 | 48 组，各 13 个观察点 | 固定命中 89/168；Filter 110、Value 104、Gate 97。 | 5 条路线优于固定、8 条较低；非真实业务成绩。 | 未见任务中测净收益。 | [E917](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/paired.json) |
| K499 | 加载、切窗与退路 | 损坏包、缺组件、超时及关闭 | 单个进程和单个在途帧；最多等待 40 ms，空闲 60 秒卸载。 | 工作集 1,536 MiB 软限；CUDA 保留缓存 256 MiB。 | 长时资源和切换压力。 | [E921](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/MODELS.zh.md) |
| K500 | 整体验收 | Windows x64 preview.9 本地候选 | 真实宿主默认入口、切换、损坏拒绝与回退；开发树和解包回归。 | 不是已公开安装包；各回归覆盖相同用例。 | 干净机器安装与长期验收。 | [E919](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/validation.json) |
| K501 | 可选自动采样 | 4×4 亮度格或显式 48×32 彩色输入 | 亮度格可选固定、Sync、Value；缩略图可再选 Filter。 | 每帧一条调度路径，默认关闭。 | 复核各任务的输入成本和适用性。 | [E923](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/runtime/automatic.py) |
| K502 | 修复后重跑 | 96 组，每策略 1,248 读 | 固定 184、亮度格 219、缩略图 194，共 367 个事件。 | 已在试跑接触，不能用作独立复验。 | 与下一批分开报告。 | [E926](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/paired.json) |
| K503 | 冻结后复验 | 另 96 组，374 个事件 | 固定 226、亮度格 208、缩略图 207；后两者少 18、19。 | 两种自动模式相对固定的区间均含零。 | 保持显式选用，复核事件相位影响。 | [E927](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/confirm.json) |
| K504 | 面板实际命中 | CPU 4 个种子，三路共同 87 个事件 | 固定、亮度格、缩略图依次命中 46、41、40；变速 0、204、194 次。 | 等时不同帧数；CUDA 每模式仅 1 例。 | 等负载对照、异机与真实任务。 | [E929](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/accepted.json) |
| K505 | 计入漏检的代价 | 每漏一次计 300 ms | 候选 CPU 平均 158.815、174.394、176.852 ms。 | 仅看命中时延会忽略未检出的事件。 | 分别报命中、首次检测时延和代价。 | [E930](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/audit.json) |
| K506 | 降级和清理 | 决策分支、停用与普通计时 | 策略 20 步、非法输入 3 份；高精度不可用时 34 帧均获回执。 | 计时缺失为测试注入。 | 补真实旧系统及长期资源曲线。 | [E932](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/auto-sampler/timer-check.mjs) |
| K507 | 候选包验收 | Windows x64 preview.10 | 源码、npm 候选、完整 ZIP 各 452 项通过；自动模式、停用与回退可用。 | 同一套用例重复运行，未改常驻宿主。 | 干净设备安装及长时运行。 | [E931](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/validation.json) |
| K508 | 交接窗口 | 新旧两份文本工作簿，编号与实例匹配 | 4 行两项变化，勾选 1 项；Word 核对所选行的 4 个字段。 | 输入文件不变；不替用户判断业务是否通过。 | 拓展工作簿结构和用户场景。 | [E944](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/local-handoff-61/office.json) |
| K509 | 来源异常 | 8 类不适用输入 | 拒绝公式、合并、隐藏、重复、换实例、增删、数字与空值。 | 不自动改写或填充问题单元格。 | 对复杂格式提供可预见的迁移方式。 | [E940](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/native/SheetReview.cs) |
| K510 | 保存前后退出 | 真实进程分别在移动前、后退出 | 前者无目标，后者缺完成回执，均未重发。 | 非断电试验，无远端业务事务。 | 补存储故障与异机核对。 | [E944](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/local-handoff-61/office.json) |
| K511 | 原件核验 | 同机改名、复制及无记录 | 原件改名仍可核验，同内容新文件与缺记录不确认。 | 本机回执不能充当第三方签收。 | 对接应用操作流水与共享卷。 | [E942](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/native/Delivery.cs) |
| K512 | 预览包验收 | Windows preview.11 | 源码、npm 解包、Windows 完整包各 455 项。五个工具、组件和真实交接命令。 | 同一套测试重复运行；本机独立目录。 | 跨机安装和长期稳定性。 | [E948](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/local-handoff-61/validation.json) |
| K513 | 原生交易边界 | SQLite 每步票据、重开及回读 | 应用进程提交前退出后，状态与回执一起回滚；重复结算不多写。 | 同机受控业务应用。 | 第三方操作号与业务方履约。 | [E951](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/test/business.test.js) |
| K514 | 重试预算 | 持久计数与单调性 | 120 秒 64 次；单一实例版本 2 次，间隔 ≥250 ms。 | 按工作区存摘要，独立工作区不争用。 | 异机对照和服务时间回拨。 | [E950](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/handoff-ledger.js) |
| K515 | 交接与回执 | 五列订单与历史管理 | 附加列变化拦截，回执导出、删除与只读恢复；保护未决记录。 | 同一 Windows 用户与同一文件对象。 | 跨账户和存储介质变化。 | [E953](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/delivery.json) |
| K516 | 保存中取消 | 在最终移动前后触发 Esc | 前后各 12 次，发布前无目标，发布后核验原件。 | 测试程序触发界面事件。 | 真人长会话操作。 | [E953](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/delivery.json) |
| K517 | 语义定位 | Edge 相同图标与两读约束 | 40 个案例；Pulse 和 Playwright 均 40 个判断正确。 | 只是定位，不进行点击或竞品整任务排名。 | 扩展语言与实际软件。 | [E956](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/edge.json) |
| K518 | 受控多步后果 | 训练 8 步、验证 4 步、12 个新任务 | 24 次预期状态与实际相同，6 个任务更换路径。 | 离散状态；脚本提供人工复核替身。 | 随机后果、未见应用与真实人工判断。 | [E955](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/generalization.json) |
| K519 | 长遮挡跟踪 | 60 秒 / 720 帧 | 检出 1164/1180，缺席 216、争用 44 均无错误候选框。 | 合成图标序列，遮挡后新段。 | 长视频和同貌交叉。 | [E957](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/scene.json) |
| K520 | 语音中断 | 转写和已授权双麦方向 | 13 个转写分支通过；方向切换不给身份结论。 | 不等于真人全双工。 | 同步实麦、混响和打断延迟。 | [E958](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/turn.json) |
| K521 | 页面渲染对照 | 8 组队列、每路 104 次读取 | 固定、Sync、Value、Filter、亮度格、缩略图：19、21、21、18、23、17 / 32。 | 真实渲染回放，非生产吞吐。 | 多设备与真实任务。 | [E961](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/page.json) |
| K522 | 计时边界 | 同机独立进程 60 次 | 跳时、回拨、延迟、失联、代次重连均拒绝。 | 协议测试不代表异机。 | 异机漂移与掉线。 | [E960](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/clock.json) |
| K523 | 安装与迁移 | preview.11 到 preview.12 | 三套 469 项通过；完整包 1211 个文件，含 54 项模型组件。 | 同一机器，独立目录。 | 干净物理设备首次安装。 | [E965](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/validation.json) |
| K524 | 连续模型运行 | 实际 CPU 基线 45 分钟时点 | 累计 33779 帧，峰值 491 MiB，重启 0。 | 不是 8 / 24 / 72 小时终点。 | 继续收集每个实际时间点。 | [E966](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/soak-snapshot.json) |

<a id="references"></a>

## 08　实现与证据索引

证据列展示研发工作区相对路径，链接指向研究资料、对应程序标签或发行附件。完整工作区可离线查本地文件，精简报告包通过固定公开链接追溯早期材料。

| 编号 | 资料 | 相对路径 | 核对内容 |
|---|---|---|---|
| E01 | 插件用法与命令 | [../dsh-pulse-github/README.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/README.md) | 当前入口、可选组件、输出范围 |
| E02 | 多模态专项检查表 | [MULTIMODAL_CHECKPOINTS_62.zh.md](MULTIMODAL_CHECKPOINTS_62.zh.md) | A01–A16 与 C0–C4 验收条件 |
| E03 | 自动化白皮书 | [REALTIME_AUTOMATION_PLAN_62.zh.md](REALTIME_AUTOMATION_PLAN_62.zh.md) | 模块边界、执行和恢复门槛 |
| E04 | 主模型编写扩展 | [../pulse-ui-lab/authoring/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/authoring/README.zh.md) | 首次创作、失败修订、36 个留出布局 |
| E05 | 连续观察与短期记忆 | [../pulse-ui-lab/streams/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/streams/README.zh.md) | 自绘窗 144 回合与记忆清空对照 |
| E06 | 声音与图文联测 | [../pulse-ui-lab/multimodal/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/README.zh.md) | 进程同音、时序、声音分类和播报 |
| E07 | 瞬时读取配对复核 | [../pulse-ui-lab/multimodal/coverage/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/coverage/README.zh.md) | 同预算下的独占命中、错位与漏读 |
| E08 | Duplex 研究 | [../pulse-duplex/study/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-duplex/study/REPORT.zh.md) | 44 维、对照骨干、双分支与消融 |
| E09 | 预读网络 0.2 | [../dsh-pulse/results/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/results/REPORT.zh.md) | 前缀预取与规则基线 |
| E10 | 伺服与液态储备池 0.3 | [../dsh-pulse/results/SERVO.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/results/SERVO.zh.md) | 位置回授、液态周期与预算 |
| E11 | 连续时间 CT01 | [../pulse-servo-fit/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-servo-fit/REPORT.zh.md) | 全参数液态与定常网络 |
| E12 | 闭环训练 Loop 02 | [../pulse-loop-opt/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-loop-opt/REPORT.zh.md) | 闭环优化及固定节奏比较 |
| E13 | Sync 04 | [../pulse-sync/REPORT.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-sync/REPORT.md) | 真实分片和预录语音时序 |
| E14 | Gate 05 | [../pulse-gate/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-gate/REPORT.zh.md) | 三专家门控及失效条件 |
| E15 | Value 06 | [../pulse-value/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-value/REPORT.zh.md) | 有限反事实与价值估计 |
| E16 | Dynamics 07 | [../pulse-dynamics/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-dynamics/REPORT.zh.md) | 锁相环、时钟漂移与液态残差 |
| E17 | Vision 08 | [../pulse-vision/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-vision/REPORT.zh.md) | 整帧相位与模板双路径 |
| E18 | World 09 | [../pulse-world/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-world/REPORT.zh.md) | 遮挡、未来表征、整屏丢失边界 |
| E19 | Filter 1.0 | [../pulse-filter/REPORT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-filter/REPORT.zh.md) | 神经卡尔曼、黑屏和丢帧 |
| E20 | Hybrid 1.1 冻结交接 | [HANDOFF.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-hybrid/HANDOFF.md) | 576 次测量及未完成的复核 |
| E21 | 程序性记忆 0.1–0.5 | [../pulse-motor-memory/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-motor-memory/README.zh.md) | 技能、连招、示范、账本与故障注入 |
| E22 | 当前工作交接 | [../pulse-motor-memory/HANDOFF.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-motor-memory/HANDOFF.md) | 在用功能与隔离原型的界线 |
| E23 | 纯视觉面板 | [../dsh-pulse/results/CANVAS.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/results/CANVAS.zh.md) | 目标初选、跟踪、干扰撤框 |
| E24 | 结构化表格 | [../dsh-pulse/results/GRID.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/results/GRID.zh.md) | 标准 UIA 表格只读核对 |
| E25 | 窗口帧时钟 | [../pulse-ui-lab/frameclock/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frameclock/README.zh.md) | WGC 事件与 PrintWindow 对照 |
| E26 | 实际视觉模型交接 | [../pulse-ui-lab/longwait/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/longwait/README.zh.md) | 真实 Flash 与脚本回包分开计分 |
| E27 | 视觉在线复核 | [../pulse-ui-lab/online/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/online/README.zh.md) | 在途替换、偏离和无框时间 |
| E28 | Reflex 0.5 | [../pulse-reflex/v0.5/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-reflex/v0.5/README.zh.md) | 时序与抖动压力测试，独立基准 |
| E29 | 时间轴实现 | [../dsh-pulse/authoring/sense/timeline.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/timeline.js) | 时效、配对与运动外推 |
| E30 | 当前 Duplex 推理 | [../dsh-pulse/authoring/sense/duplex.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/duplex.js) | 模型前向、预算与重置 |
| E31 | 独立声音留出明细 | [../pulse-ui-lab/multimodal/profile03.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/multimodal/profile03.json) | 预测标签、混淆计数和重复项排除 |
| E32 | 声学特征实现 | [../dsh-pulse/authoring/sense/acoustics.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/acoustics.js) | 声谱、短期缓冲、基频和方向 |
| E33 | 音频模型适配器 | [../dsh-pulse/authoring/sense/chat-audio.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/chat-audio.js) | WAV 请求、路由与提供方适配 |
| E34 | P0 联合验收 | [../pulse-ui-lab/p0/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/README.zh.md) | 读取、时钟、真实声音留出、复现与回退 |
| E35 | 精确唤醒实测 | [../pulse-ui-lab/p0/panel01.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/panel01.json) | 四种正式面板策略的请求与实际周期 |
| E36 | 三路等预算读码 | [../pulse-ui-lab/p0/paired03-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/paired03-score.json) | 16–128 ms 读码、双方独占、置信区间 |
| E37 | 音源时钟故障注入 | [../pulse-ui-lab/p0/clock04.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/clock04.json) | 逐类异常、应用同音、停止和端点错配 |
| E38 | 独立声音盲测 | [../pulse-ui-lab/p0/sound-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/sound-score.json) | 四类各 50 条、其他 70 条，叠噪单列 |
| E39 | 安静误触与短哔声 | [../pulse-ui-lab/p0/quiet03.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/p0/quiet03.json) | 一小时合成低噪与 300 个提示音测试 |
| E40 | 声文前兆配对验收 | [../pulse-ui-lab/precursors/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/README.zh.md) | 四批边界、提示增益、失败反例和复算 |
| E41 | 历史流消融 | [../pulse-ui-lab/precursors/sync-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/sync-score.json) | 25 并发组、100 路时序覆盖与配对差 |
| E42 | 同屏主批 | [../pulse-ui-lab/precursors/main01-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/main01-score.json) | 每路 13 帧，八策略的读对、过期与漏失 |
| E43 | 独立复验 | [../pulse-ui-lab/precursors/repeat01-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/repeat01-score.json) | 另换说话人、种子和提示抖动 |
| E44 | 补读与漏读 | [../pulse-ui-lab/precursors/changes.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/changes.json) | 同一时刻前移后得到与失去的原始读数 |
| E45 | 主模型临时扩展 | [../pulse-ui-lab/precursors/guest.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/guest.json) | 失败输入、修订函数与六条只读试跑 |
| E46 | 回退规则复测 | [../pulse-ui-lab/precursors/guard02-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/guard02-score.json) | 新采集的证据撤回与双向损失 |
| E47 | 跨主题迁移 | [../pulse-ui-lab/precursors/theme01-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/precursors/theme01-score.json) | 同任务对调背景，检查首帧选择是否稳定 |
| E48 | 视觉短期记忆验收 | [../pulse-ui-lab/storyboard/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/README.zh.md) | 入口、补回率、误读、成本与回退 |
| E49 | 实际分镜样张 | [../pulse-ui-lab/storyboard/example01.png](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/example01.png) | 首次交付六格，核对时间与格号 |
| E50 | 分镜首批时长分层 | [../pulse-ui-lab/storyboard/paired01-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/paired01-score.json) | 12 对实机切换，计分与原始时刻 |
| E51 | 最终版本复验 | [../pulse-ui-lab/storyboard/paired02-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/paired02-score.json) | 复测采集、延迟和附加 CPU 用时 |
| E52 | 主模型四图读数 | [../pulse-ui-lab/storyboard/blind-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/blind-score.json) | 22 格 132 个位置，逐项核对待机误读 |
| E53 | 分镜发布清单 | [../pulse-ui-lab/storyboard/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/storyboard/release.json) | 06 只读工具与原生模块哈希 |
| E54 | 原尺寸局部与声画复验 | [../pulse-ui-lab/story-detail/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/README.zh.md) | 两秒历史格、原图边界、静默与错位 |
| E55 | 正式样图 | [../pulse-ui-lab/story-detail/series02-aligned.png](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/series02-aligned.png) | S1、S2 与各帧相对时刻 |
| E56 | 北区历史局部 | [../pulse-ui-lab/story-detail/series02-aligned-1.png](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/series02-aligned-1.png) | 同一格的原像素与小字编号 |
| E57 | 声画分组与成本 | [../pulse-ui-lab/story-detail/series02-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/series02-score.json) | 八条件共 32 段、覆盖和开销 |
| E58 | 八位数读图对照 | [../pulse-ui-lab/story-detail/series01-read.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/series01-read.json) | 总览、放大和局部各自的读数 |
| E59 | 分镜能力清单 07 | [../pulse-ui-lab/story-detail/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-detail/release.json) | 07 发布版本的运行文件哈希 |
| E60 | 跨格对象记忆 | [../pulse-ui-lab/story-track/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/README.zh.md) | 按格选择、停跟与重新选择的边界 |
| E61 | 连续运动示例 | [../pulse-ui-lab/story-track/paired01-move.png](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/paired01-move.png) | 历史样本从起点到末格的实测标注 |
| E62 | 遮挡和停止 | [../pulse-ui-lab/story-track/paired01-occlusion.png](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/paired01-occlusion.png) | 实际断点在两个拼图格之间 |
| E63 | 轨迹首批复核 | [../pulse-ui-lab/story-track/paired01-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/paired01-score.json) | 8 类，比较密集与稀疏回看 |
| E64 | 新种子复验 | [../pulse-ui-lab/story-track/paired02-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/paired02-score.json) | 独立采集的逐对象时钟与结果 |
| E65 | 轨迹发布清单 08 | [../pulse-ui-lab/story-track/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-track/release.json) | 插件与本地跟踪器依赖的版本摘要 |
| E66 | 历史对象状态与短期预测 | [../pulse-ui-lab/story-state/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-state/README.zh.md) | 用法、配对误差、拒答与回退 |
| E67 | 运动与折返反例 | [../pulse-ui-lab/story-state/motion-review.png](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-state/motion-review.png) | 同一截止时刻的估计和后帧位置 |
| E68 | 状态首批核验 | [../pulse-ui-lab/story-state/batch01-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v87) | 32 段，三个时域，风险与拒答分别列出 |
| E69 | 新种子状态复验 | [../pulse-ui-lab/story-state/batch02-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v88) | 独立外环像素与匀速、保持基线 |
| E70 | 旧轨迹前缀一致性 | [../pulse-ui-lab/story-state/archived-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-state/archived-score.json) | 08 的 64 段仅作模拟延时复核 |
| E71 | 状态查询发布清单 09 | [../pulse-ui-lab/story-state/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/story-state/release.json) | 已验证的运行文件摘要 |
| E72 | 从同一快照分支 | [../pulse-ui-lab/world-action/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/README.zh.md) | 对照条件、独立时钟、回执和失败样本 |
| E73 | 正常分支与拒绝反例 | [../pulse-ui-lab/world-action/branches.png](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/branches.png) | 实际窗口局部叠加预测位置 |
| E74 | 动作条件首批盲测 | [../pulse-ui-lab/world-action/hold-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/hold-score.json) | 新布局 100 组四候选及配对区间 |
| E75 | 新节拍分支复验 | [../pulse-ui-lab/world-action/repeat-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/repeat-score.json) | 独立 100 组、简化模型和目标距离 |
| E76 | 输入失效拒答 | [../pulse-ui-lab/world-action/guard-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/guard-score.json) | 90 组未显示、相似物和换编号 |
| E77 | 位置与回执独立核验 | [../pulse-ui-lab/world-action/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/audit.json) | 完整分母，拒绝与已生效未回执分列 |
| E78 | 训练与评估冻结清单 | [../pulse-ui-lab/world-action/seal.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-action/seal.json) | 留出采集前固定的 29 项摘要 |
| E79 | 共享响应时延 | [../pulse-ui-lab/world-simple/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/README.zh.md) | 拟合、核验、完整分母及边界 |
| E80 | 离线交互回放 | [../pulse-ui-lab/world-simple/replay.html](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/replay.html) | 六组看证据再核对结果的样例 |
| E81 | 墙钟首批 | [../pulse-ui-lab/world-simple/first-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v103) | 120 组，按计划的配对比较 |
| E82 | 新布局复验 | [../pulse-ui-lab/world-simple/second-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v104) | 120 组，不同节拍与缓动 |
| E83 | 回执与图形审计 | [../pulse-ui-lab/world-simple/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/audit.json) | 两批 720 次操作、2,880 个后帧位置 |
| E84 | 延迟及冲突重放 | [../pulse-ui-lab/world-simple/stress.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/stress.json) | 未来隔离、错号、冲突与静默 |
| E85 | 旧系数同规则复核 | [../pulse-ui-lab/world-simple/matched.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/matched.json) | 事后对照，区分简化和观测收益 |
| E86 | 简化模型冻结清单 | [../pulse-ui-lab/world-simple/seal.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/world-simple/seal.json) | 盲测前 30 项摘要 |
| E87 | 按需复查与未决交接 | [../pulse-ui-lab/review-loop/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/README.zh.md) | 正式入口、使用、实测、回退 |
| E88 | 五种策略交互回放 | [../pulse-ui-lab/review-loop/replay.html](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/replay.html) | 576 次实测请求和全部策略对照 |
| E89 | 首批复查对照 | [../pulse-ui-lab/review-loop/first-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v76) | 96 组，288 次操作请求 |
| E90 | 新布局复验 | [../pulse-ui-lab/review-loop/second-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v77) | 独立种子与迟生效回执 |
| E91 | 物理读取与延迟 | [../pulse-ui-lab/review-loop/live-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/live-score.json) | 另 36 对实际取图，独立计时 |
| E92 | 冲突与失效重放 | [../pulse-ui-lab/review-loop/stress.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/stress.json) | 错误请求、冲突和缺测 |
| E93 | 通用回执检查样例 | [../pulse-ui-lab/review-loop/receipt.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/receipt.json) | 复查未决与拒绝，不依赖测试窗 |
| E94 | 复查工具发布清单 | [../pulse-ui-lab/review-loop/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/review-loop/release.json) | 现有运行模块和通用复查入口的版本 |
| E95 | 四状态与独立核实 | [../pulse-ui-lab/outcome-memory/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/README.zh.md) | 观察与账本的边界、结论及复核命令 |
| E96 | 同前缀交互对照 | [../pulse-ui-lab/outcome-memory/replay.html](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/replay.html) | 96 组、768 条请求、四次观察 |
| E97 | 状态概率首批 | [../pulse-ui-lab/outcome-memory/first-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/first-score.json) | 1,227 个无通知截点及配对区间 |
| E98 | 改变布局与缺失率复验 | [../pulse-ui-lab/outcome-memory/second-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/second-score.json) | 1,223 个无通知截点及校准退化 |
| E99 | 对账与身份注入 | [../pulse-ui-lab/outcome-memory/reconciliation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/reconciliation.json) | 概率不改变核实结论，错号不接续 |
| E100 | 独立数据库故障核查 | [../pulse-ui-lab/outcome-memory/faults.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/faults.json) | 九类异常与无通知正常对照 |
| E101 | 概率校准与高置信反例 | [../pulse-ui-lab/outcome-memory/diagnostic.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/diagnostic.json) | 补充分析，不能用阈值确认成功 |
| E102 | 多假设实验冻结清单 | [../pulse-ui-lab/outcome-memory/seal.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/outcome-memory/seal.json) | 31 项输入与程序摘要，解码补充见 E95 |
| E103 | 核验经验按时更新 | [../pulse-ui-lab/experience-check/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/README.zh.md) | 两种应用、旧反馈和退化边界 |
| E104 | 经验学习首批 | [../pulse-ui-lab/experience-check/first-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/first-score.json) | 2,783 条可评分请求；分阶段误差 |
| E105 | 改变反馈和缺失率 | [../pulse-ui-lab/experience-check/second-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/second-score.json) | 2,891 条可评分请求；五种方案 |
| E106 | 隔离与重复提交测试 | [../pulse-ui-lab/experience-check/isolation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/isolation.json) | 错源、延迟、旧版本和去重 |
| E107 | 按应用汇总数据 | [../pulse-ui-lab/experience-check/tables.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/tables.json) | 结果对账、概率对照、应用明细 |
| E108 | 经验学习冻结清单 | [../pulse-ui-lab/experience-check/seal.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/experience-check/seal.json) | 数据分区、运行模块和计分摘要 |
| E109 | 浏览器与应用来源复核 | [../pulse-ui-lab/field-integration/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/README.zh.md) | 实际用法、接口、实验范围、旧版兼容及回退 |
| E110 | 真实宿主与受控浏览器 | [../pulse-ui-lab/field-integration/host-check.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/host-check.json) | 15 组 DOM 与应用接口正反例 |
| E111 | 滚动与重排复查 | [../pulse-ui-lab/field-integration/layout-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/layout-score.json) | 16 次找回原目标、32 次异常停止 |
| E112 | 重启与对账经验 | [../pulse-ui-lab/field-integration/recovery.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/recovery.json) | 独立库核对、拒绝错误、漂移停用与版本隔离 |
| E113 | 合成音频实测 | [../pulse-ui-lab/field-integration/audio-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/audio-score.json) | 参考消回声、方向、音高和时间竞争 |
| E114 | 按类别拒答实验 | [../pulse-ui-lab/field-integration/vocabulary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/vocabulary.json) | 原录音与加噪特征，旧门槛对照 |
| E115 | 全参数液态与闭环时钟 | [../pulse-ui-lab/field-integration/cadence-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/cadence-score.json) | 三种场景共 384 条新轨迹 |
| E116 | 多速率时序复算 | [../pulse-ui-lab/field-integration/duplex-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/duplex-score.json) | 十四种方法在配对迟到条件下比较 |
| E117 | 多步滚动预测 | [../pulse-ui-lab/field-integration/forecast-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/forecast-score.json) | 同一历史在 64、128、256 ms 的相位误差 |
| E118 | 末端处理余量 | [../pulse-ui-lab/field-integration/budgets.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/budgets.json) | 固定已验证轨迹上的 50 ms 覆盖敏感性 |
| E119 | 时序案例重放 | [../pulse-ui-lab/field-integration/audit-N24.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/audit-N24.json) | 1,500 条轨迹；失效截止与重捕获 |
| E120 | 历史封存复算 | [../pulse-ui-lab/field-integration/audit-earlier.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/audit-earlier.json) | 第 12 至 14 版的三份清单与两批成绩 |
| E121 | 正式模块摘要与回退 | [../pulse-ui-lab/field-integration/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/release.json) | 49 个模块与权重、四条缺权重回退 |
| E122 | 可移植对象复查样例 | [../pulse-ui-lab/field-integration/follow-example.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/follow-example.json) | 可用 pulse_skill probe 复核的合成数据 |
| E123 | 旧实验隔离校验入口 | [../pulse-ui-lab/field-integration/archive.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/field-integration/archive.py) | 只在临时副本中运行旧程序与评分器 |
| E124 | 只读技能链：使用与复核 | [../pulse-ui-lab/skill-chains/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/README.zh.md) | 实测范围、运行入口、存储与回退 |
| E125 | 同输入三种核对方法 | [../pulse-ui-lab/skill-chains/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/paired.json) | 120 组；首步判据、误放、交还和工具调用分列 |
| E126 | 真实 Edge 逐项复查 | [../pulse-ui-lab/skill-chains/edge-discovered.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/edge-discovered.json) | 真实浏览器受控页；先采样识别对象，再授权 |
| E127 | 跨进程示范与练习 | [../pulse-ui-lab/skill-chains/practice.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/practice.json) | 独立 SQLite 核对、会话隔离、重启与重复示范 |
| E128 | 可执行两步样例 | [../pulse-ui-lab/skill-chains/quickstart.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/quickstart.mjs) | 仅在临时独立宿主创建和测试组合 |
| E129 | 历史兼容与回退验证 | [../pulse-ui-lab/skill-chains/compatibility.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/compatibility.json) | 还原旧宿主并复算 12–15 版资料 |
| E130 | 插件和实验版本 | [../pulse-ui-lab/skill-chains/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/skill-chains/release.json) | 新模块、历史变更与实验文件原始字节摘要 |
| E131 | 候选保留与替换判据 | [../pulse-ui-lab/candidate-review/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/README.zh.md) | 28 项决策、适用边界、受控连招与复核入口 |
| E132 | 同一事件的补回与反向损失 | [../pulse-ui-lab/candidate-review/tradeoffs.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/tradeoffs.json) | 22 个历史配对比较；独有、损失和分组 |
| E133 | 前缀分区复验 | [../pulse-ui-lab/candidate-review/prefix-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/prefix-score.json) | 2 × 4,000 合成分片流；等待与无效读分列 |
| E134 | 周期修正首批 | [../pulse-ui-lab/candidate-review/first-clock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/first-clock.json) | 48 组自绘窗口；每路 13 个取样时刻 |
| E135 | 周期修正独立复验 | [../pulse-ui-lab/candidate-review/second-clock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/second-clock.json) | 改速度范围和脉冲宽度，48 组 |
| E136 | 双速候选复验 | [../pulse-ui-lab/candidate-review/second-duplex.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/second-duplex.json) | 三种子、第二批 512 条独立时序 |
| E137 | 旧录音配对与判据 | [../pulse-ui-lab/candidate-review/sound-old.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/sound-old.json) | 旧 270 条只作诊断，分组校准选择来自开发区 |
| E138 | 新增 197 条录音 | [../pulse-ui-lab/candidate-review/sound-complete.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/sound-complete.json) | 独立源，干净与 12 dB 成对，含两条原始短读补测 |
| E139 | 处理余量与上限 | [../pulse-ui-lab/candidate-review/sensitivity.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/sensitivity.json) | 增量延迟、盈亏平衡、主比较和混合命中上限 |
| E140 | 窗口时钟增量版 | [../pulse-ui-lab/candidate-review/runtime.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/runtime.json) | 13,824 次决策与训练框架一致，单步耗时分列 |
| E141 | 受控表单双库回读 | [../pulse-ui-lab/candidate-review/prefill.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/prefill.json) | 12 类 × 12 次；独立动作回执与变更计数 |
| E142 | 实验方案和新数据范围 | [../pulse-ui-lab/candidate-review/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/PROTOCOL.zh.md) | 冻结前选取范围、观察预算、评价与保护规则 |
| E143 | 双速候选首批 | [../pulse-ui-lab/candidate-review/first-duplex.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/first-duplex.json) | 常规和低提示组的预算比较 |
| E144 | 定时和修正方向消融 | [../pulse-ui-lab/candidate-review/second-ablation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/second-ablation.json) | 独立逐帧重算与未来信息隔离 |
| E145 | 增量时钟参考实现 | [../pulse-ui-lab/candidate-review/periodic.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/periodic.mjs) | 仅适用于受控周期画面，返回下次观察建议 |
| E146 | 预填与停止试验程序 | [../pulse-ui-lab/candidate-review/prefill.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/prefill.py) | 仅操作一次性临时库，不接受外部目标 |
| E147 | 本轮实验交付清单 | [../pulse-ui-lab/candidate-review/manifest.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/candidate-review/manifest.json) | 代码、检查点和结果文件的摘要 |
| E148 | 实时试验报告 | [../pulse-ui-lab/live-advisors/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/README.zh.md) | 策略入口、真实窗口、双速强弱、声音局限与复核步骤 |
| E149 | 首批实采 | [../pulse-ui-lab/live-advisors/first-panel.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/first-panel.json) | 12 组 × 四种时钟，128 个同计划信号 |
| E150 | 变速与短灯复验 | [../pulse-ui-lab/live-advisors/second-panel.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/second-panel.json) | 12 组 × 四种时钟，137 个同计划信号 |
| E151 | 测量范围与门槛 | [../pulse-ui-lab/live-advisors/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/PROTOCOL.zh.md) | 测试前固定真实发布口径、预算和独立语料范围 |
| E152 | 双速事件首批 | [../pulse-ui-lab/live-advisors/first-events.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/first-events.json) | 四类时序共 512 条，与单速和普通双速分别比较 |
| E153 | 双速迟到复验 | [../pulse-ui-lab/live-advisors/second-events.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/second-events.json) | 第二批 512 条；较高负载与声文迟到 |
| E154 | 同一输入的计算开销 | [../pulse-ui-lab/live-advisors/compute.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/compute.json) | 1,024 段交替计时、各策略 12,288 次前向 |
| E155 | 语音补检回顾 | [../pulse-ui-lab/live-advisors/retained-voice.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/retained-voice.json) | 原 197 条五类，补测原四法共漏的语音及噪声误报 |
| E156 | 语音独立新组 | [../pulse-ui-lab/live-advisors/fresh-voice.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/fresh-voice.json) | 另取 64 条语音和 64 条未知；比较四种读出 |
| E157 | 真实执行分组核对 | [../pulse-ui-lab/live-advisors/cross-check.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/cross-check.json) | 192 份取帧与等帧结果、650 次声学输入复算 |
| E158 | 隔离宿主与命令 | [../pulse-ui-lab/live-advisors/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/host-final.json) | 精确切换、提前更新、标签保持和显式语音提示 |
| E159 | 最终版逐次决定 | [../pulse-ui-lab/live-advisors/replayed.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/replayed.json) | 1,298 次与现场一致，两类缺权重回退及 48 个旧代次拦截 |
| E160 | 双速拟合锁 | [../pulse-ui-lab/live-advisors/event-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/event-lock.json) | 4 条门槛候选，只在开发组选择一次 |
| E161 | 语音校准锁 | [../pulse-ui-lab/live-advisors/voice-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/voice-lock.json) | 320 条源录音，五折选择，各分支门槛及来源摘要 |
| E162 | 面板封存清单 | [../pulse-ui-lab/live-advisors/panel-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/panel-lock.json) | 测试前锁定 20 个文件，原文案由快照复原 |
| E163 | 旧版隔离复算 | [../pulse-ui-lab/live-advisors/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/legacy.json) | 还原旧插件，重新核验 12–17 版历史资料 |
| E164 | 插件与交付清单 | [../pulse-ui-lab/live-advisors/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-advisors/release.json) | 本轮正式模块、上一版摘要、研究结果和检查命令 |
| E165 | 现场对照与优化结论 | [../pulse-ui-lab/auto-observe/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/README.zh.md) | 运行范围、三组收益、失败条件与复算步骤 |
| E166 | 新窗口首批 | [../pulse-ui-lab/auto-observe/first-panel.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/first-panel.json) | 改色、换向、跳速和无关动画 16 组 |
| E167 | 新窗口复验 | [../pulse-ui-lab/auto-observe/second-panel.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/second-panel.json) | 另 16 组，改变节拍和脉冲宽度 |
| E168 | 现场与声学约定 | [../pulse-ui-lab/auto-observe/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/PROTOCOL.zh.md) | 原定入选、权限与计分条件 |
| E169 | 增加确认首批 | [../pulse-ui-lab/auto-observe/first-guard.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/first-guard.json) | 三次局部反馈与两次对照，额外 12 组 |
| E170 | 增加确认复验 | [../pulse-ui-lab/auto-observe/second-guard.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/second-guard.json) | 误跟随与及时损失分别核算 |
| E171 | 初版事件判断 | [../pulse-ui-lab/auto-observe/first-hints-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/first-hints-score.json) | 六类各 60 条，同预算择时 |
| E172 | 初版复验反例 | [../pulse-ui-lab/auto-observe/second-hints-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/second-hints-score.json) | 提示提前量和处理开销变化 |
| E173 | 事件校时补充约定 | [../pulse-ui-lab/auto-observe/ALIGNMENT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/ALIGNMENT.zh.md) | 校正已过的时间，随后回到原节拍 |
| E174 | 校时独立首批 | [../pulse-ui-lab/auto-observe/first-align-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/first-align-score.json) | 对照固定、事件、初版和两项单独改动 |
| E175 | 校时独立复验 | [../pulse-ui-lab/auto-observe/second-align-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/second-align-score.json) | 相对初版区间仍跨零 |
| E176 | 局部语音回顾 | [../pulse-ui-lab/auto-observe/fresh-voice.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/fresh-voice.json) | 沿用上一版 128 条录音，二类和多类误报分列 |
| E177 | 新录音留出 | [../pulse-ui-lab/auto-observe/new-voice.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/new-voice.json) | 去除旧来源与重复波形后新样本 |
| E178 | 合成词区间 | [../pulse-ui-lab/auto-observe/onsets.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/onsets.json) | 48 个词与速率组合，两档噪声，同背景空白 |
| E179 | 语音参数选择 | [../pulse-ui-lab/auto-observe/voice-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/voice-lock.json) | 开发录音 320 条；固定局部窗参数与输入 |
| E180 | 独立时间核对 | [../pulse-ui-lab/auto-observe/cross-check.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/cross-check.json) | 原始抓图起点、灯亮时段与发布时刻复算 |
| E181 | 当前插件重放 | [../pulse-ui-lab/auto-observe/replayed.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/replayed.json) | 实际建议、校时试算与切换后的拦截 |
| E182 | 命令与宿主 | [../pulse-ui-lab/auto-observe/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/host-final.json) | 显式区域、语音开关、缺提示与无画面校验 |
| E183 | 历史版本复核 | [../pulse-ui-lab/auto-observe/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/legacy.json) | 保留上版快照，独立复验 12–18 版 |
| E184 | 三次确认保护约定 | [../pulse-ui-lab/auto-observe/PROTECTION.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/PROTECTION.zh.md) | 额外守卫的非劣门槛和触发计数定义 |
| E185 | 插件与实验清单 | [../pulse-ui-lab/auto-observe/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/auto-observe/release.json) | 模块摘要、上版回退点和验收文件 |
| E186 | 本轮报告和使用边界 | [../pulse-ui-lab/feedback-loop/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/README.zh.md) | 自动找格、动态确认、降噪与换位取舍 |
| E187 | 原始方案 | [../pulse-ui-lab/feedback-loop/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/PROTOCOL.zh.md) | 事前比较集合、窗口预算及噪声门槛 |
| E188 | 找格主试验首批 | [../pulse-ui-lab/feedback-loop/first-panel.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/first-panel.json) | 16 组 4 路，逐组对齐 |
| E189 | 找格主试验复验 | [../pulse-ui-lab/feedback-loop/second-panel.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/second-panel.json) | 改变位置、节拍和脉宽，16 组 |
| E190 | 确认次数首批 | [../pulse-ui-lab/feedback-loop/first-ablation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/first-ablation.json) | 240 段 6 类，比较两次、三次及反馈版 |
| E191 | 确认次数复验 | [../pulse-ui-lab/feedback-loop/second-ablation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/second-ablation.json) | 额外负载与变化背景 |
| E192 | 换位附加约定 | [../pulse-ui-lab/feedback-loop/MOVE.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/MOVE.zh.md) | 清除旧反馈和重新进入的比较条件 |
| E193 | 换位分支首批 | [../pulse-ui-lab/feedback-loop/first-transfer.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/first-transfer.json) | 300 条新时序；记录换位后首次返回 |
| E194 | 换位分支复验 | [../pulse-ui-lab/feedback-loop/second-transfer.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/second-transfer.json) | 保留旧底色及额外干扰 |
| E195 | 额外窗口条件 | [../pulse-ui-lab/feedback-loop/TRANSFER.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/TRANSFER.zh.md) | 针对位置改变的 20 组独立实测 |
| E196 | 真实换位首批 | [../pulse-ui-lab/feedback-loop/first-handoff.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/first-handoff.json) | 开局成功与再次进入的不同分母 |
| E197 | 真实换位复验 | [../pulse-ui-lab/feedback-loop/second-handoff.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/second-handoff.json) | 另 10 对；检查及时率与错格建议 |
| E198 | 人声增强选择 | [../pulse-ui-lab/feedback-loop/voice-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/voice-lock.json) | 176 条开发样本，固定阈值与连续窗数 |
| E199 | 独立人声复核 | [../pulse-ui-lab/feedback-loop/voice-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/voice-results.json) | 2 批各 112 条新录音，原声与两种 6 dB 干扰 |
| E200 | 区域定位与同背景空白 | [../pulse-ui-lab/feedback-loop/onsets.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/onsets.json) | 48 个词和语速组合，3 种信噪比 |
| E201 | 时间与位置核对 | [../pulse-ui-lab/feedback-loop/cross-check.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v54) | 336 份实际及截短复算；含逐帧可视结果 |
| E202 | 隔离宿主验证 | [../pulse-ui-lab/feedback-loop/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/host-final.json) | 计时器、首帧、失效和拒答反馈 |
| E203 | 实际语音正例 | [../pulse-ui-lab/feedback-loop/voice-host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/voice-host.json) | 复放 3 帧，验证原有标签及新增区间 |
| E204 | 建议一致性 | [../pulse-ui-lab/feedback-loop/replayed.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/replayed.json) | 4,391 个决定，116 次旧代拒收 |
| E205 | 历史兼容 | [../pulse-ui-lab/feedback-loop/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/legacy.json) | 核对第 19 版及其早期归档 |
| E206 | 插件与实测摘要 | [../pulse-ui-lab/feedback-loop/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/feedback-loop/release.json) | 新增和修订模块、旧版快照、检查命令 |
| E207 | 本版实测报告 | [../pulse-ui-lab/object-feedback/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/README.zh.md) | 细节复核、选路反例、历史建议与独立事务 |
| E208 | 原始验收范围 | [../pulse-ui-lab/object-feedback/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/PROTOCOL.zh.md) | 6 类场景、语料分区、经验和预填验证 |
| E209 | 首批外观对照 | [../pulse-ui-lab/object-feedback/first-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/first-results.json) | 24 段 2,899 帧；粗图和两个细节入口 |
| E210 | 第二批外观对照 | [../pulse-ui-lab/object-feedback/second-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/second-results.json) | 改变点位、亮度、纹理和周期，2,818 帧 |
| E211 | 分镜与细比开销 | [../pulse-ui-lab/object-feedback/evidence.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v67) | 同一原帧的局部、停止与取完时刻 |
| E212 | 预览版本冻结 | [../pulse-ui-lab/object-feedback/capture-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/capture-lock.json) | 17 个测量相关输入的摘要 |
| E213 | 最终窗口命令 | [../pulse-ui-lab/object-feedback/smoke.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/smoke.json) | 独立新窗口重做 list、sheet、compare 与撤销 |
| E214 | 声学首轮 | [../pulse-ui-lab/object-feedback/voice.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/voice.json) | 176 条开发，224 条新录音四条件比较 |
| E215 | 声学补充约定 | [../pulse-ui-lab/object-feedback/CONFIRMATION.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/CONFIRMATION.zh.md) | 单独留出复核同窗弱支持 |
| E216 | 新声源补充组 | [../pulse-ui-lab/object-feedback/confirmation-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/confirmation-results.json) | 另 224 条录音，比并集的收益和损失 |
| E217 | 合成语音活动 | [../pulse-ui-lab/object-feedback/onsets.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v68) | 48 条合成素材、三种信噪比及同底空白 |
| E218 | 声音正例输出 | [../pulse-ui-lab/object-feedback/voice-host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/voice-host.json) | 独立宿主核对局部原声支持，不覆盖标签 |
| E219 | 授权与建议记录 | [../pulse-ui-lab/object-feedback/history.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/history.json) | 跨会话重取、作用域分区与 96 条时间线 |
| E220 | 策略首次对照 | [../pulse-ui-lab/object-feedback/history-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/history-score.json) | 只读过去的成对观察，按完整历史比较 |
| E221 | 短期窗口约定 | [../pulse-ui-lab/object-feedback/HISTORY.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/HISTORY.zh.md) | 代价下降和最近一次对照同时检验 |
| E222 | 异常值处理复验 | [../pulse-ui-lab/object-feedback/trimmed-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/trimmed-score.json) | 每批 96 条独立时间线，近期截尾与原窗口对照 |
| E223 | 受控操作回读 | [../pulse-ui-lab/object-feedback/actions.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/actions.json) | 14 类 × 12 组，两份独立数据库和预期状态核对 |
| E224 | 模拟动作宿主 | [../pulse-ui-lab/object-feedback/actions.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/actions.py) | 临时表单专用，缺回执、错误目标、崩溃和中断 |
| E225 | 最终命令测试 | [../pulse-ui-lab/object-feedback/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/host-final.json) | 未预览重试、权限、时效、状态与语音保护 |
| E226 | 综合兼容检查 | [../pulse-ui-lab/object-feedback/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/legacy.json) | 版本隔离、旧版快照和历史复算 |
| E227 | 插件与冻结数据 | [../pulse-ui-lab/object-feedback/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/object-feedback/release.json) | 本轮变更、上版摘要、存档和回归测试 |
| E228 | 连续跟踪实测 | [../pulse-ui-lab/continuous-evidence/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/README.zh.md) | 连续坐标、同窗凭据和本轮未过门槛项 |
| E229 | 原始验收协议 | [../pulse-ui-lab/continuous-evidence/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/PROTOCOL.zh.md) | 分区与三类证据边界 |
| E230 | 初测第一批 | [../pulse-ui-lab/continuous-evidence/first-result.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/first-result.json) | 24 段，自绘采样与业务记录 |
| E231 | 初测第二批 | [../pulse-ui-lab/continuous-evidence/second-result.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/second-result.json) | 24 段，较大旋转与遮挡 |
| E232 | 补充验收约定 | [../pulse-ui-lab/continuous-evidence/SUPPLEMENT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/SUPPLEMENT.zh.md) | 原模板姿态精修、一帧边界保留 |
| E233 | 补充第一批 | [../pulse-ui-lab/continuous-evidence/third-result.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/third-result.json) | 新的角度、图案和遮挡方向 |
| E234 | 补充第二批 | [../pulse-ui-lab/continuous-evidence/fourth-result.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/fourth-result.json) | 复验 24 段，保留损失 |
| E235 | 逐段中断时间 | [../pulse-ui-lab/continuous-evidence/events.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/events.json) | 区分候选消失与实际证据到达 |
| E236 | 同分辨率对照 | [../pulse-ui-lab/continuous-evidence/ablation.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/ablation.py) | 四批实测上独立切换分辨率和运动算法 |
| E237 | 最终同窗复测 | [../pulse-ui-lab/continuous-evidence/smoke.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/smoke.json) | 三段真实缩放、同形副本和同像素实例替换 |
| E238 | 网页实例和重排 | [../pulse-ui-lab/continuous-evidence/edge.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/edge.json) | 64 次隔离 Edge 结构核验 |
| E239 | 独立人声活动 | [../pulse-ui-lab/continuous-evidence/voice.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/voice.json) | 224 条新录音，四个声音条件 |
| E240 | 初次定位试验 | [../pulse-ui-lab/continuous-evidence/onsets.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v47) | 合成信号与同底空白各 144 种条件 |
| E241 | 声音定位补测约定 | [../pulse-ui-lab/continuous-evidence/LOCALIZATION.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/LOCALIZATION.zh.md) | 交集修边和独立对照 |
| E242 | 声音区间复验 | [../pulse-ui-lab/continuous-evidence/localized.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v46) | 补充三档信噪比的定位误差与区间得失 |
| E243 | 实际声音回放 | [../pulse-ui-lab/continuous-evidence/local-host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/local-host.json) | 核对 VAD 活动、能量收窄和旧标签 |
| E244 | 历史自适应 | [../pulse-ui-lab/continuous-evidence/memory.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/memory.json) | 新时间线与按上次选择的配对区间 |
| E245 | 历史窗口冻结 | [../pulse-ui-lab/continuous-evidence/memory-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/memory-lock.json) | 开发试验与各候选代价 |
| E246 | 两步事务复查 | [../pulse-ui-lab/continuous-evidence/operations.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/operations.json) | 144 组双库测试、重复写入与误停 |
| E247 | 应用回读实现 | [../pulse-ui-lab/continuous-evidence/operations.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/operations.py) | 权限、结构、状态与终值分别核实 |
| E248 | 宿主命令回执 | [../pulse-ui-lab/continuous-evidence/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/host.json) | 未开窗、无选中对象、无设备与早停 |
| E249 | 插件回归 | [../pulse-ui-lab/continuous-evidence/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/tests.json) | 143 项自动化测试 |
| E250 | 历史版本兼容 | [../pulse-ui-lab/continuous-evidence/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/legacy.json) | 还原 89 项前版插件内容和旧版验收 |
| E251 | 实验清单 | [../pulse-ui-lab/continuous-evidence/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuous-evidence/release.json) | 第 22 版插件与实测输入、各批快照摘要 |
| E252 | 实时观察与遮挡恢复 | [../pulse-ui-lab/live-continuity/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/README.zh.md) | 八类窗口、两种实时模式、在途帧与失联反例 |
| E253 | 本轮验收协议 | [../pulse-ui-lab/live-continuity/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/PROTOCOL.zh.md) | 固定观察预算、音频分区和历史比较条件 |
| E254 | 正式采集补记 | [../pulse-ui-lab/live-continuity/SCALE.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/SCALE.zh.md) | 三种尺寸和风险结果的时序判据 |
| E255 | 首批实时反馈 | [../pulse-ui-lab/live-continuity/first-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v61) | 24 段，795 条反馈，5 个在途位置 |
| E256 | 复验实时反馈 | [../pulse-ui-lab/live-continuity/second-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v63) | 24 段，792 条反馈，2 个在途位置 |
| E257 | 重认与边界核验 | [../pulse-ui-lab/live-continuity/stress.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/stress.json) | 6 段原始遮挡与 30 项派生反例，实际时限 |
| E258 | 精确到帧的采集输入 | [../pulse-ui-lab/live-continuity/live-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/live-lock.json) | 复现用原生端与工作区接口摘要 |
| E259 | 同窗读数耗时 | [../pulse-ui-lab/live-continuity/pump-check.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/pump-check.json) | 同一窗口逐次比较消息循环阻塞与恢复 |
| E260 | 最终实时入口 | [../pulse-ui-lab/live-continuity/smoke.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/smoke.json) | 真实窗口六种状态，含无帧、断流和运行中撤销 |
| E261 | 独立新声音输入 | [../pulse-ui-lab/live-continuity/voice.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/voice.json) | 224 条独立新录音、五种背景、旧配对与新配对 |
| E262 | 同参数消融 | [../pulse-ui-lab/live-continuity/voice-matched.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/voice-matched.json) | 固定 VAD 阈值、弱支持和连续帧数，只切换背景处理 |
| E263 | 已知词段与空白 | [../pulse-ui-lab/live-continuity/localized.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v62) | 48 个词速组合及同底无词比较，三档信噪比 |
| E264 | 实际回放接口 | [../pulse-ui-lab/live-continuity/local-host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/local-host.json) | 原活动和抑噪支路，保留原始结果 |
| E265 | 长短期窗口模拟 | [../pulse-ui-lab/live-continuity/memory.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/memory.json) | 25,600 轮，整条模拟时间线配对重采样 |
| E266 | 长短组合选择 | [../pulse-ui-lab/live-continuity/memory-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/memory-lock.json) | 开发选择的折扣和变化门槛 |
| E267 | 最终命令与声音约束 | [../pulse-ui-lab/live-continuity/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/host-final.json) | 未选窗、非法区域、无额外授权和短录音的处理 |
| E268 | 插件全量回归 | [../pulse-ui-lab/live-continuity/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/tests.json) | 150 项通过，含换窗、过期、撤销和空流 |
| E269 | 历史档案检查 | [../pulse-ui-lab/live-continuity/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/legacy.json) | 上一版插件、历史分镜和评分复算 |
| E270 | 本版交付摘要 | [../pulse-ui-lab/live-continuity/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/live-continuity/release.json) | 正式插件文件、回退及验收输入 |
| E271 | 纯视觉入口与实测 | [../pulse-ui-lab/screen-first/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/README.zh.md) | 无控件条件、时效、误差与候选限制 |
| E272 | 事前约定 | [../pulse-ui-lab/screen-first/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/PROTOCOL.zh.md) | 明确区分可见变化与不可辨替换 |
| E273 | 首批窗口 | [../pulse-ui-lab/screen-first/first-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v78) | 纯绘制 16 段，14 可评分、2 不可辨 |
| E274 | 第二批窗口 | [../pulse-ui-lab/screen-first/second-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v81) | 位置、幅度、遮挡与不同纹理 |
| E275 | 初版预算 | [../pulse-ui-lab/screen-first/long-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v79) | 30 秒初测两次均因提前耗尽帧预算未达标 |
| E276 | 时长修订 | [../pulse-ui-lab/screen-first/PACE.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/PACE.zh.md) | 补充新种子与独立时间窗判据 |
| E277 | 长时复验 | [../pulse-ui-lab/screen-first/paced-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v80) | 30 秒新样本和重复遮挡 |
| E278 | 短时复验 | [../pulse-ui-lab/screen-first/short-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/short-results.json) | 修订后八类补充窗口 |
| E279 | 反例与时序 | [../pulse-ui-lab/screen-first/checks.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/checks.json) | 同源干扰、延迟、误接与在途结果 |
| E280 | 多尺度开销 | [../pulse-ui-lab/screen-first/cost.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/cost.json) | 同帧轮换测量，保留固定缩图优势 |
| E281 | 无控件入口 | [../pulse-ui-lab/screen-first/smoke.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/smoke.json) | 严格、重新查找、撤销及缺 UIA 条件 |
| E282 | 最终指引与候选状态 | [../pulse-ui-lab/screen-first/final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/final.json) | 拖框后换图、取消文案和后续候选 |
| E283 | 可选 UIA 检查 | [../pulse-ui-lab/screen-first/marked.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/marked.json) | 有标记窗口的复查与身份异常中断 |
| E284 | 独立临时画布 | [../pulse-ui-lab/screen-first/actions.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/actions.json) | 九类受控动作与视觉结果对账 |
| E285 | 动作载体 | [../pulse-ui-lab/screen-first/TestCanvas.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/TestCanvas.cs) | 仅修改自身内存状态，不具备外部输入能力 |
| E286 | 双声混合约定 | [../pulse-ui-lab/screen-first/STEREO.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/STEREO.zh.md) | 登记录音重新配对，非新增独立素材 |
| E287 | 声源分离复验 | [../pulse-ui-lab/screen-first/stereo.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/stereo.json) | 56 对人声的四类模拟，拒绝与退化另列 |
| E288 | 实际宿主入口 | [../pulse-ui-lab/screen-first/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/host-final.json) | 无目标、失效选区和模型只读权限 |
| E289 | 完整回归 | [../pulse-ui-lab/screen-first/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/tests.json) | 153 项通过，另测换图与在途状态 |
| E290 | 旧版兼容 | [../pulse-ui-lab/screen-first/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/legacy.json) | 104 项第 23 版插件输入和原始证据复核 |
| E291 | 本轮归档 | [../pulse-ui-lab/screen-first/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/screen-first/release.json) | 插件、证据与版本还原输入 |
| E292 | 多目标使用与取舍 | [../pulse-ui-lab/visual-discovery/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/README.zh.md) | 中文描述、编号、回查与速度边界 |
| E293 | 观察验收条件 | [../pulse-ui-lab/visual-discovery/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/PROTOCOL.zh.md) | 先定编号与失败口径 |
| E294 | 首批实录 | [../pulse-ui-lab/visual-discovery/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/first-capture.json) | 无子控件，12 段 |
| E295 | 第二批实录 | [../pulse-ui-lab/visual-discovery/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/second-capture.json) | 尺寸与布局均改变 |
| E296 | 时延与定位评分 | [../pulse-ui-lab/visual-discovery/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/results.json) | 四组输入分列含失联、在途和不可辨 |
| E297 | 速度对照约定 | [../pulse-ui-lab/visual-discovery/PERF.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/PERF.zh.md) | 区分内核调用、整帧与现场反馈 |
| E298 | 实现开销对照 | [../pulse-ui-lab/visual-discovery/performance.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/performance.json) | 八轮新进程，逐块对比 C#、OpenCV 和 NumPy |
| E299 | 跨片段复查 | [../pulse-ui-lab/visual-discovery/echo-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/echo-capture.json) | 换位、换页、换纹理和撤销 |
| E300 | 字形匹配对照 | [../pulse-ui-lab/visual-discovery/ocr.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/ocr.json) | 在同一批采样上比较整页与分区查找 |
| E301 | 终版新窗补测 | [../pulse-ui-lab/visual-discovery/final-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/final-capture.json) | 12 组，共 15 段 |
| E302 | 隔离浏览器回执 | [../pulse-ui-lab/visual-discovery/browser-inputs.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/browser-inputs.json) | 核对点击、键盘与滚轮事件和标记 |
| E303 | 受控输入试验 | [../pulse-ui-lab/visual-discovery/inputs.html](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/inputs.html) | 无子控件画布，状态只保存在页面内 |
| E304 | 宿主只读入口 | [../pulse-ui-lab/visual-discovery/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/host.json) | 真实注册与权限边界 |
| E305 | 回放与实机核对 | [../pulse-ui-lab/visual-discovery/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/replay.json) | 46 段记录的逐框重放 |
| E306 | 插件回归 | [../pulse-ui-lab/visual-discovery/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/tests.json) | 158 项测试，含候选统计和异步撤销 |
| E307 | 旧版证据重放 | [../pulse-ui-lab/visual-discovery/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/legacy.json) | 独立还原第 24 版 106 个插件输入 |
| E308 | 本轮发布清单 | [../pulse-ui-lab/visual-discovery/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-discovery/release.json) | 输入、插件与退版本证据 |
| E309 | 快速色形观察与性能 | [../pulse-ui-lab/fast-preview/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/README.zh.md) | 何时使用和实测范围 |
| E310 | 验收约定与采集限制 | [../pulse-ui-lab/fast-preview/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/PROTOCOL.zh.md) | 先规定门槛、反例与曝光边界 |
| E311 | 传输和进程开销 | [../pulse-ui-lab/fast-preview/transport.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/transport.json) | 同一批 144 帧与 8 次进程准备 |
| E312 | 原生算法初测 | [../pulse-ui-lab/fast-preview/reference.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/reference.json) | 首次签名方案的覆盖损失 |
| E313 | 原生算法修订 | [../pulse-ui-lab/fast-preview/native.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/native.json) | 同图重放与初版对照 |
| E314 | 时间与吞吐首批 | [../pulse-ui-lab/fast-preview/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/first-capture.json) | 三种场景、四个入口 |
| E315 | 时间与吞吐复验 | [../pulse-ui-lab/fast-preview/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/second-capture.json) | 布局、尺寸、时序变化 |
| E316 | 四档完整分段 | [../pulse-ui-lab/fast-preview/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/summary.json) | 预览就绪后首次响应与有效吞吐 |
| E317 | 独立绘制与逐帧评分 | [../pulse-ui-lab/fast-preview/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v53) | 目标状态、误差、时延和缺口 |
| E318 | 停止与异常 | [../pulse-ui-lab/fast-preview/guard-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/guard-capture.json) | 窗口变化、歧义、缺失、延迟及取消 |
| E319 | 终版补测 | [../pulse-ui-lab/fast-preview/finish-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v52) | 11 段确认取帧上限与通道隔离 |
| E320 | 宿主接口验收 | [../pulse-ui-lab/fast-preview/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/host.json) | 快速和普通面板提示与授权回收 |
| E321 | 实录复算 | [../pulse-ui-lab/fast-preview/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/replay.json) | 还原计时与位置，按归档代码复算 |
| E322 | 回归检查 | [../pulse-ui-lab/fast-preview/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/tests.json) | 生产与普通模式兼容 |
| E323 | 上版恢复核对 | [../pulse-ui-lab/fast-preview/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/legacy.json) | 临时副本复算第 25 版 |
| E324 | 插件及证据清单 | [../pulse-ui-lab/fast-preview/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fast-preview/release.json) | 发布版本、原始与修订数据 |
| E325 | 调速入口与测量结果 | [../pulse-ui-lab/adaptive-preview/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/README.zh.md) | 用法、限制、验证与回退 |
| E326 | 预登记条件 | [../pulse-ui-lab/adaptive-preview/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/PROTOCOL.zh.md) | 自动档与两个固定档位的对照口径 |
| E327 | 同帧复核补充 | [../pulse-ui-lab/adaptive-preview/PACING.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/PACING.zh.md) | 使用原图角标序号消除计时错配 |
| E328 | 图形接口对比 | [../pulse-ui-lab/adaptive-preview/capture-api.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/capture-api.json) | 四种像素尺寸、两类绘制和三条接口路径 |
| E329 | 原生取图程序 | [../pulse-ui-lab/adaptive-preview/capture-api.cpp](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/capture-api.cpp) | 只创建本进程窗口的采集项目 |
| E330 | 预试异常 | [../pulse-ui-lab/adaptive-preview/pre-score.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/pre-score.json) | 保留早期重绘和时间错位反例 |
| E331 | 首批实测 | [../pulse-ui-lab/adaptive-preview/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/first-capture.json) | 三档四种运动时序 |
| E332 | 第二批实测 | [../pulse-ui-lab/adaptive-preview/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/second-capture.json) | 独立布局与顺序 |
| E333 | 调速达标与比较 | [../pulse-ui-lab/adaptive-preview/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/summary.json) | 帧数、等待、位置质量与资源 |
| E334 | 实录与绘制时间 | [../pulse-ui-lab/adaptive-preview/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v35) | 反馈、独立图像序号、时段统计与在途结果 |
| E335 | 负载和停止 | [../pulse-ui-lab/adaptive-preview/guard-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/guard-capture.json) | 限速、换场景、缺失、撤销与断流 |
| E336 | 一分钟连续观察 | [../pulse-ui-lab/adaptive-preview/long-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/long-capture.json) | 单一请求及资源抽样 |
| E337 | 隔离原生标记 | [../pulse-ui-lab/adaptive-preview/actions.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/actions.json) | 12 类共 120 组；双回读与重复请求 |
| E338 | 画布内操作范围 | [../pulse-ui-lab/adaptive-preview/MarkTrial.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/MarkTrial.cs) | 限制为临时状态，不接受外部目标 |
| E339 | 终版提示 | [../pulse-ui-lab/adaptive-preview/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/host-final.json) | 调度说明、限速建议、预算与实际频率 |
| E340 | 复算与终版补测 | [../pulse-ui-lab/adaptive-preview/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/replay.json) | 图像采集、帧序和编号状态重新核验 |
| E341 | 插件完整测试 | [../pulse-ui-lab/adaptive-preview/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/tests.json) | 自动与既有模式共同回归 |
| E342 | 上版独立恢复 | [../pulse-ui-lab/adaptive-preview/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/legacy.json) | 第 26 版 112 项输入和原始时序核对 |
| E343 | 本版发布清单 | [../pulse-ui-lab/adaptive-preview/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-preview/release.json) | 源码、采集输入及证据摘要 |
| E344 | 短闪入口与验收 | [../pulse-ui-lab/event-wake/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/README.zh.md) | 事件源、轮询、成本与使用限制 |
| E345 | 正式采样约定 | [../pulse-ui-lab/event-wake/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/PROTOCOL.zh.md) | 按实际起止评分，先分清有记录和及时 |
| E346 | 首批窗口 | [../pulse-ui-lab/event-wake/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/first-capture.json) | 三种路径各三窗 |
| E347 | 独立复验 | [../pulse-ui-lab/event-wake/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/second-capture.json) | 调整启动相位、大小和布局 |
| E348 | 出现与晚到 | [../pulse-ui-lab/event-wake/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/summary.json) | 按计划与实际时长分别统计 |
| E349 | 逐事件记录 | [../pulse-ui-lab/event-wake/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v51) | 帧序、冲突、消失、资源和窗口计时 |
| E350 | 五种反例 | [../pulse-ui-lab/event-wake/guard-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/guard-capture.json) | 静止、重绘、同形、撤销和换窗 |
| E351 | 同进程十轮 | [../pulse-ui-lab/event-wake/repeat-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/repeat-capture.json) | 每轮单独请求一分钟并释放 |
| E352 | 终版补测 | [../pulse-ui-lab/event-wake/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/check-results.json) | 新时间边界与发布计数 |
| E353 | 启动互斥 | [../pulse-ui-lab/event-wake/race.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/race.json) | 撤销前准备、冲突状态和恢复 |
| E354 | 宿主反馈 | [../pulse-ui-lab/event-wake/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/host.json) | 模型只读、分镜冲突和时间预算 |
| E355 | 二次读取条件 | [../pulse-ui-lab/event-wake/ACTION.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/ACTION.zh.md) | 独立浏览器，短闪无执行权 |
| E356 | 真实画布回读 | [../pulse-ui-lab/event-wake/actions.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/actions.json) | 双布局、过期、移位与延迟回执 |
| E357 | 独立复算 | [../pulse-ui-lab/event-wake/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/replay.json) | 两版代码快照及逐事件回执 |
| E358 | 插件回归 | [../pulse-ui-lab/event-wake/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/tests.json) | 既有能力、识别、取消和时钟 |
| E359 | 上版还原 | [../pulse-ui-lab/event-wake/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/legacy.json) | 独立副本恢复第 27 版 |
| E360 | 本版清单 | [../pulse-ui-lab/event-wake/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/event-wake/release.json) | 原始数据、插件和恢复依据 |
| E361 | 直接读回与局部观察 | [../pulse-ui-lab/direct-readback/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/README.zh.md) | 结论、入口、局限与回退 |
| E362 | 四路比较预登记 | [../pulse-ui-lab/direct-readback/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/PROTOCOL.zh.md) | 首轮、复验及反例规则 |
| E363 | 上轮延迟拆分 | [../pulse-ui-lab/direct-readback/baseline.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/baseline.json) | 按 28 版原始时刻重算 |
| E364 | 同纹理对照 | [../pulse-ui-lab/direct-readback/pair-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/pair-capture.json) | 整窗和局部两种范围逐字节比对 |
| E365 | 第一批配对窗口 | [../pulse-ui-lab/direct-readback/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/first-capture.json) | 第一批三组，各四个实窗 |
| E366 | 换相位再测 | [../pulse-ui-lab/direct-readback/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/second-capture.json) | 第二批三组，各四个实窗 |
| E367 | 600 次实际绘制统计 | [../pulse-ui-lab/direct-readback/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/summary.json) | 记录、及时、尾部与负担 |
| E368 | 窗口逐次曝光 | [../pulse-ui-lab/direct-readback/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v49) | 真实持续时间、读回与本地判断 |
| E369 | 按窗口配对重采样 | [../pulse-ui-lab/direct-readback/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/paired.json) | 六个独立种子，五千次重采样 |
| E370 | 窗口和选区反例 | [../pulse-ui-lab/direct-readback/guard-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/guard-capture.json) | 静止、同形、触边、撤销和改名 |
| E371 | 同像素分类复核 | [../pulse-ui-lab/direct-readback/filter.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/filter.json) | 新旧检测器、480 组分类与耗时 |
| E372 | 偏移和行距 | [../pulse-ui-lab/direct-readback/offset.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/offset.json) | 小范围拒绝及非零偏移的逐字节核验 |
| E373 | 终版九窗复测 | [../pulse-ui-lab/direct-readback/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v48) | 首帧就绪、各路径和区域边界 |
| E374 | 查询命令约束 | [../pulse-ui-lab/direct-readback/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/host.json) | 只读、区域说明和失败提示 |
| E375 | 准备中止与恢复 | [../pulse-ui-lab/direct-readback/race.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/race.json) | 启动前停止与正常恢复 |
| E376 | 全量复算 | [../pulse-ui-lab/direct-readback/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/replay.json) | 分版锁定、跨种子追溯与时序检查 |
| E377 | 插件回归 | [../pulse-ui-lab/direct-readback/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/tests.json) | 180 项测试及用时 |
| E378 | 旧版还原 | [../pulse-ui-lab/direct-readback/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/legacy.json) | 119 项旧输入及第 28 版复算 |
| E379 | 发布清单 | [../pulse-ui-lab/direct-readback/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/direct-readback/release.json) | 插件、测量和对照源码摘要 |
| E380 | 本地反应与持续重绘 | [../pulse-ui-lab/reaction-window/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/README.zh.md) | 使用、收益、失效点和回退 |
| E381 | 主测约定 | [../pulse-ui-lab/reaction-window/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/PROTOCOL.zh.md) | 连续移动、尺寸、范围、判据 |
| E382 | 窗口计划 | [../pulse-ui-lab/reaction-window/plan.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/plan.json) | 两批种子与四种取图顺序 |
| E383 | 首帧预试 | [../pulse-ui-lab/reaction-window/pilot-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/pilot-capture.json) | 保留两个 4K 预试失败 |
| E384 | 大窗复验 | [../pulse-ui-lab/reaction-window/pilotLarge-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/pilotLarge-capture.json) | 完整提交后复验首帧 |
| E385 | 第一批实窗 | [../pulse-ui-lab/reaction-window/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/first-capture.json) | 16 窗、256 次提示 |
| E386 | 第二批实窗 | [../pulse-ui-lab/reaction-window/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/second-capture.json) | 同计划换相位、256 次提示 |
| E387 | 持续重绘汇总 | [../pulse-ui-lab/reaction-window/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/summary.json) | 取帧、通知、应用收到、确认与成本 |
| E388 | 逐次通知和回读 | [../pulse-ui-lab/reaction-window/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v72) | 独立时间、归属、标记和像素证据 |
| E389 | 八组配对复算 | [../pulse-ui-lab/reaction-window/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/paired.json) | 按种子配对，5,000 次重采样 |
| E390 | 规则与撤销 | [../pulse-ui-lab/reaction-window/guard-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/guard-capture.json) | 7 窗：变化、消失、重名、取消等 |
| E391 | 二次确认约定 | [../pulse-ui-lab/reaction-window/CONFIRM.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/CONFIRM.zh.md) | 单帧与双帧另测 |
| E392 | 高分辨率追加对照 | [../pulse-ui-lab/reaction-window/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/check-results.json) | 16 窗、单帧双帧各 128 次 |
| E393 | 规则持久化与换版 | [../pulse-ui-lab/reaction-window/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/host-final.json) | 独立宿主、工作区隔离、回退 |
| E394 | 主会话规则试跑 | [../pulse-ui-lab/reaction-window/probe.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/probe.json) | 仅合成帧，不激活观察 |
| E395 | 本地条件回放 | [../pulse-ui-lab/reaction-window/examples.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/examples.json) | 48 种规则组合的预计算结果 |
| E396 | 独立复算 | [../pulse-ui-lab/reaction-window/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/replay.json) | 55 个窗口的采集、通知与回执 |
| E397 | 插件回归 | [../pulse-ui-lab/reaction-window/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/tests.json) | 187 项测试结果 |
| E398 | 还原第 29 版 | [../pulse-ui-lab/reaction-window/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/legacy.json) | 120 项插件输入与历史数据 |
| E399 | 本版清单 | [../pulse-ui-lab/reaction-window/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/reaction-window/release.json) | 插件、原始测试与复盘来源 |
| E400 | 试验前约定 | [../pulse-ui-lab/frame-integrity/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/PROTOCOL.zh.md) | 测试条件与推荐门槛 |
| E401 | 旧版来源复核 | [../pulse-ui-lab/frame-integrity/baseline.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/baseline.json) | 旧版标记差额与归属记录 |
| E402 | 组合规则定义 | [../dsh-pulse/authoring/reaction.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/reaction.js) | 同帧、触边、跳帧与限时顺序 |
| E403 | 局部纹理参照 | [../dsh-pulse/native/TextureGuard.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/TextureGuard.cs) | 采样、基准、明暗容差和拒绝 |
| E404 | 自有测试窗口 | [../dsh-pulse/test/IntegrityTrial.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/IntegrityTrial.cs) | 独立状态与像素回执 |
| E405 | 第一批实测 | [../pulse-ui-lab/frame-integrity/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/first-capture.json) | 三种分辨率与四路观察 |
| E406 | 第二批实测 | [../pulse-ui-lab/frame-integrity/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/second-capture.json) | 第二相位，轮换顺序 |
| E407 | 四路独立汇总 | [../pulse-ui-lab/frame-integrity/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/summary.json) | 主测时效、确认和异常 |
| E408 | 逐次实测 | [../pulse-ui-lab/frame-integrity/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v55) | 原目标、干扰、回执及未归属 |
| E409 | 成对区间 | [../pulse-ui-lab/frame-integrity/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/paired.json) | 六对窗口重采样 5,000 次 |
| E410 | 七窗边界 | [../pulse-ui-lab/frame-integrity/guard-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/guard-capture.json) | 撤销、顺序与基准失败 |
| E411 | 终版补测条件 | [../pulse-ui-lab/frame-integrity/CHECK.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/CHECK.zh.md) | 修订后另测，不回填 |
| E412 | 终版复验 | [../pulse-ui-lab/frame-integrity/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/check-results.json) | 九窗含触边、撤销、顺序与拒绝 |
| E413 | 纹理误拒绝 | [../pulse-ui-lab/frame-integrity/texture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/texture.json) | 九类普通合成图共 288 个样本 |
| E414 | 独立宿主复用 | [../pulse-ui-lab/frame-integrity/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/host.json) | 预览、旧命令、隔离与回退 |
| E415 | 规则试跑 | [../pulse-ui-lab/frame-integrity/examples.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/examples.json) | 十种输入，80 组组合结果 |
| E416 | 独立重放 | [../pulse-ui-lab/frame-integrity/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/replay.json) | 40 窗逐帧核对与回执 |
| E417 | 插件完整回归 | [../pulse-ui-lab/frame-integrity/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/tests.json) | 194 项通过 |
| E418 | 上版兼容复查 | [../pulse-ui-lab/frame-integrity/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/legacy.json) | 还原 125 项历史输入 |
| E419 | 本轮发布清单 | [../pulse-ui-lab/frame-integrity/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/frame-integrity/release.json) | 终版组件、旧版摘要与证据索引 |
| E420 | 计划与门槛 | [../pulse-ui-lab/visual-exemplar/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/PROTOCOL.zh.md) | 位移、误触、时间和成本的预登记 |
| E421 | 原生图案提取 | [../dsh-pulse/native/Exemplar.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/Exemplar.cs) | 明暗轮廓、邻域搜索和参照检查 |
| E422 | 示范持久化 | [../dsh-pulse/authoring/patterns.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/patterns.js) | 工作区样本与校验 |
| E423 | 学习复用流程 | [../pulse-ui-lab/visual-exemplar/capture.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/capture.mjs) | 在独立宿主框选并重新加载 |
| E424 | 自有测试窗口 | [../dsh-pulse/test/ExampleTrial.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/ExampleTrial.cs) | 绘制、编码和独立回执 |
| E425 | 主测第一批 | [../pulse-ui-lab/visual-exemplar/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/first-capture.json) | 四路、三尺寸，首个相位 |
| E426 | 主测第二批 | [../pulse-ui-lab/visual-exemplar/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/second-capture.json) | 同一套样本，第二相位 |
| E427 | 示范汇总 | [../pulse-ui-lab/visual-exemplar/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v96) | 有效、位移、成本、未归属 |
| E428 | 逐事件记录 | [../pulse-ui-lab/visual-exemplar/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v95) | 384 个目标与 192 个干扰 |
| E429 | 六对窗口 | [../pulse-ui-lab/visual-exemplar/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/paired.json) | 同计划重采样 5000 次 |
| E430 | 六窗边界 | [../pulse-ui-lab/visual-exemplar/guard-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/guard-capture.json) | 参照、比例、撤销与禁用 |
| E431 | 终版九窗 | [../pulse-ui-lab/visual-exemplar/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/check-results.json) | 重新学习后实测与撤销时间 |
| E432 | 异常前后帧 | [../pulse-ui-lab/visual-exemplar/witness.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/witness.json) | 1440p 干扰及 4K 未触发前后 |
| E433 | 原生合成图 | [../pulse-ui-lab/visual-exemplar/samples.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/samples.json) | 8 种图案、5 种半径、共 960 个输入 |
| E434 | 独立宿主 | [../pulse-ui-lab/visual-exemplar/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/host.json) | 换工作区、删除、旧键和重学 |
| E435 | 多帧取舍 | [../pulse-ui-lab/visual-exemplar/sensitivity.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/sensitivity.json) | 真实帧序列的单至四帧回放 |
| E436 | 独立复算 | [../pulse-ui-lab/visual-exemplar/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/replay.json) | 39 个窗口的时序与应用回读 |
| E437 | 插件回归 | [../pulse-ui-lab/visual-exemplar/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/tests.json) | 200 项通过 |
| E438 | 还原旧版 | [../pulse-ui-lab/visual-exemplar/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/legacy.json) | 恢复第 31 版与 128 个插件输入 |
| E439 | 当前发布清单 | [../pulse-ui-lab/visual-exemplar/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-exemplar/release.json) | 代码、前版摘要和实测档案 |
| E440 | 预登记与边界 | [../pulse-ui-lab/visual-recovery/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/PROTOCOL.zh.md) | 四路主测与跨帧复查的门槛 |
| E441 | 原生色差与边缘 | [../dsh-pulse/native/Exemplar.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/Exemplar.cs) | 亮部色差和逐行逐列交界计数 |
| E442 | 有限恢复状态机 | [../dsh-pulse/authoring/reaction.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/reaction.js) | 跨源帧判断和疑似恢复时限 |
| E443 | 旧例重放 | [../pulse-ui-lab/visual-recovery/old-replay-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/old-replay-final.json) | 验证两条误触与 4K 首帧疑似 |
| E444 | 实窗绘制与真值 | [../dsh-pulse/test/RecoveryTrial.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/RecoveryTrial.cs) | 标记、短暂干扰、残缺过渡和回执 |
| E445 | 相位一 | [../pulse-ui-lab/visual-recovery/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/first-capture.json) | 第一批 12 窗 |
| E446 | 相位二 | [../pulse-ui-lab/visual-recovery/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/second-capture.json) | 第二批 12 窗 |
| E447 | 主测汇总 | [../pulse-ui-lab/visual-recovery/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v98) | 确认、干扰、尾部与开销 |
| E448 | 逐次核验 | [../pulse-ui-lab/visual-recovery/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v97) | 两批采样和六个边界窗口 |
| E449 | 配对区间 | [../pulse-ui-lab/visual-recovery/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/paired.json) | 六对窗口重采样 5,000 次 |
| E450 | 细节输入 | [../pulse-ui-lab/visual-recovery/samples.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/samples.json) | 四路原生响应与 768 个合成输入 |
| E451 | 复验约定 | [../pulse-ui-lab/visual-recovery/CHECK.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/CHECK.zh.md) | 残缺首帧的对照计划 |
| E452 | 终版核验 | [../pulse-ui-lab/visual-recovery/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/check-results.json) | 独立 14 窗的应用回读与撤销 |
| E453 | 原序列回放 | [../pulse-ui-lab/visual-recovery/timing.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v99) | 六个残缺过渡窗口的同输入比较 |
| E454 | 宿主重开 | [../pulse-ui-lab/visual-recovery/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/host.json) | 旧版兼容、隔离、删除与授权 |
| E455 | 时限与保护 | [../dsh-pulse/test/visual-recovery.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/visual-recovery.test.js) | 中断、跨工作区和无效更改 |
| E456 | 独立复算 | [../pulse-ui-lab/visual-recovery/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/replay.json) | 44 窗单独重建触发与回读 |
| E457 | 完整回归 | [../pulse-ui-lab/visual-recovery/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/tests.json) | 新旧规则与观察路径 |
| E458 | 还原 32 版 | [../pulse-ui-lab/visual-recovery/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/legacy.json) | 检查 132 项插件输入和证据 |
| E459 | 发布清单 | [../pulse-ui-lab/visual-recovery/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-recovery/release.json) | 组件、上版摘要与本版归档 |
| E460 | 验收约定 | [../pulse-ui-lab/adaptive-review/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/PROTOCOL.zh.md) | 冻结的预算、反例和判分条件 |
| E461 | 预算策略 | [../dsh-pulse/authoring/review-budget.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/review-budget.js) | 使用已有帧距、软预算与候选时限 |
| E462 | 原生等级 | [../dsh-pulse/native/Exemplar.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/Exemplar.cs) | 强匹配和残缺连续性 |
| E463 | 工作区版本 | [../dsh-pulse/authoring/rules.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/rules.js) | 规则隔离与无效升级预检 |
| E464 | 自绘窗口真值 | [../dsh-pulse/test/BudgetTrial.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/BudgetTrial.cs) | 观察窗口、状态与独立标记 |
| E465 | 第一批实录 | [../pulse-ui-lab/adaptive-review/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/first-capture.json) | 三种尺寸、四路对照 |
| E466 | 第二批实录 | [../pulse-ui-lab/adaptive-review/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/second-capture.json) | 变换相位和运行次序 |
| E467 | 策略汇总 | [../pulse-ui-lab/adaptive-review/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v37) | 各路时延、开销、干扰、分段确认 |
| E468 | 逐事件评分 | [../pulse-ui-lab/adaptive-review/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v36) | 24 窗主测与 6 窗独立边界 |
| E469 | 配对重采样 | [../pulse-ui-lab/adaptive-review/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/paired.json) | 同种子窗口对照，5,000 次重采样 |
| E470 | 上版实录重放 | [../pulse-ui-lab/adaptive-review/retro.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/retro.json) | 无法核实轮廓强度，仅估计时序上限 |
| E471 | 补测方案 | [../pulse-ui-lab/adaptive-review/CHECK.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/CHECK.zh.md) | 常规过渡、长过渡及取消条件 |
| E472 | 终版 17 窗 | [../pulse-ui-lab/adaptive-review/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/check-results.json) | 独立运行后的实际回读 |
| E473 | 同序列回放 | [../pulse-ui-lab/adaptive-review/timing.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v38) | 十二档预算和五档疑似上限 |
| E474 | 宿主重开 | [../pulse-ui-lab/adaptive-review/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/host.json) | 保存、复用、跨工作区与删除 |
| E475 | 预算专项回归 | [../dsh-pulse/test/budget-window.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/budget-window.test.js) | 时限、不可恢复输入和存储兼容 |
| E476 | 独立复算 | [../pulse-ui-lab/adaptive-review/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/replay.json) | 逐帧重建 47 窗通知与应用回读 |
| E477 | 完整插件回归 | [../pulse-ui-lab/adaptive-review/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/tests.json) | 原有 209 项及新增 8 项 |
| E478 | 旧版还原 | [../pulse-ui-lab/adaptive-review/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/legacy.json) | 复核第 33 版 134 个输入 |
| E479 | 本版归档 | [../pulse-ui-lab/adaptive-review/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/adaptive-review/release.json) | 插件清单、旧版摘要及实测证据 |
| E480 | 代价和胜出约定 | [../pulse-ui-lab/policy-learning/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/PROTOCOL.zh.md) | 历史、候选、留出与新实验判定条件 |
| E481 | 历史选择脚本 | [../pulse-ui-lab/policy-learning/fit.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/fit.mjs) | 从 15 个历史窗口枚举 255 组配置 |
| E482 | 分折代价 | [../pulse-ui-lab/policy-learning/history.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/history.json) | 候选分数、按尺寸留出和对照 |
| E483 | 冻结推荐 | [../pulse-ui-lab/policy-learning/choices.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/choices.json) | 锁定方案和共用规则映射 |
| E484 | 插件参数 | [../dsh-pulse/authoring/policy-fit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/policy-fit.json) | 三种偏好选择和验证信息 |
| E485 | 只读推荐 | [../dsh-pulse/authoring/policy-choice.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/policy-choice.js) | 不访问样本、观察或授权 |
| E486 | 学习独立复查 | [../pulse-ui-lab/policy-learning/validate-fit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/validate-fit.py) | 逐折重新选择和数值核对 |
| E487 | 第一批新窗口 | [../pulse-ui-lab/policy-learning/first-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/first-capture.json) | 新图案、独立种子和三种尺寸 |
| E488 | 第二批混合任务 | [../pulse-ui-lab/policy-learning/second-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/second-capture.json) | 加入残缺前奏和不同刷新节奏 |
| E489 | 逐次回读 | [../pulse-ui-lab/policy-learning/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v70) | 30 个窗口和 6 种独立边界 |
| E490 | 实窗汇总 | [../pulse-ui-lab/policy-learning/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v71) | 误报、漏失、成本和时间 |
| E491 | 配对比较 | [../pulse-ui-lab/policy-learning/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/paired.json) | 三种代价、两批和重采样区间 |
| E492 | 独立代价核验 | [../pulse-ui-lab/policy-learning/cost-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/cost-audit.json) | 按实际应用回执核对 90 个代价 |
| E493 | 补测条件 | [../pulse-ui-lab/policy-learning/CHECK.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/CHECK.zh.md) | 18 个过渡样本窗及 5 个失效窗 |
| E494 | 终版压力与取消 | [../pulse-ui-lab/policy-learning/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v69) | 23 个窗口实际回读 |
| E495 | 活动状态核实 | [../pulse-ui-lab/policy-learning/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/host-final.json) | 推荐前后无状态变化，重开与撤销通过 |
| E496 | 独立回放 | [../pulse-ui-lab/policy-learning/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/replay.json) | 59 个窗口的触发与应用记录 |
| E497 | 插件回归 | [../pulse-ui-lab/policy-learning/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/tests.json) | 原有回归与新入口、结果隔离测试 |
| E498 | 上版还原 | [../pulse-ui-lab/policy-learning/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/legacy.json) | 第 34 版 137 个输入与原有证据 |
| E499 | 本轮发布清单 | [../pulse-ui-lab/policy-learning/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/policy-learning/release.json) | 组件、旧版恢复摘要和当前验收档案 |
| E500 | 情境验收约定 | [../pulse-ui-lab/context-policy/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/PROTOCOL.zh.md) | 历史、预览修订和新窗评分 |
| E501 | 预览时钟反例 | [../pulse-ui-lab/context-policy/startup-history.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/startup-history.json) | 第一次回放 42 窗全部保留 |
| E502 | 情境选参器 | [../pulse-ui-lab/context-policy/fit.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/fit.mjs) | 按种子等权，外层整组留出 |
| E503 | 历史与验证 | [../pulse-ui-lab/context-policy/history.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/history.json) | 四组环境、三种偏好、54 折 |
| E504 | 冻结参数 | [../pulse-ui-lab/context-policy/choices.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/choices.json) | 新窗口之前的固定选择与指纹 |
| E505 | 现场判定 | [../dsh-pulse/authoring/context-policy.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/context-policy.js) | 首段估计、保留和撤回 |
| E506 | 独立拟合核验 | [../pulse-ui-lab/context-policy/validate-fit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/validate-fit.py) | 检查启动停顿与各层门槛 |
| E507 | 主测采样锁 | [../pulse-ui-lab/context-policy/live-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/live-lock.json) | 自绘宿主、测试输入和模型 |
| E508 | 主测逐项回读 | [../pulse-ui-lab/context-policy/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v43) | 三批主测和六个独立边界窗 |
| E509 | 主测统计 | [../pulse-ui-lab/context-policy/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v45) | 时延、漏失、干扰与成本 |
| E510 | 配对结果 | [../pulse-ui-lab/context-policy/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/paired.json) | 九个独立种子及三种任务代价 |
| E511 | 估计送达 | [../pulse-ui-lab/context-policy/shadow.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v44) | 54 条源序列的 486 次重放 |
| E512 | 时钟证据 | [../pulse-ui-lab/context-policy/clocks.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/clocks.json) | 漂移方向和首次告警所在帧 |
| E513 | 回放再核验 | [../pulse-ui-lab/context-policy/verify-shadow.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/verify-shadow.py) | 独立重算估计送达与帧距 |
| E514 | 独立范围检查 | [../pulse-ui-lab/context-policy/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/check-results.json) | 慢速范围外、长残缺和取消 |
| E515 | 工作区和权限 | [../pulse-ui-lab/context-policy/host-final.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/host-final.json) | 重开、已有观察、删除示范 |
| E516 | 回执重算 | [../pulse-ui-lab/context-policy/cost-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/cost-audit.json) | 162 个代价与 6 次取消 |
| E517 | 原始帧重建 | [../pulse-ui-lab/context-policy/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/replay.json) | 77 个正式和复验窗口 |
| E518 | 完整回归 | [../pulse-ui-lab/context-policy/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/tests.json) | 220 项历史及 9 项专项 |
| E519 | 版本恢复依据 | [../pulse-ui-lab/context-policy/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/context-policy/release.json) | 145 项组件与 7 个原件备份 |
| E520 | 阶段试验约定 | [../pulse-ui-lab/stage-memory/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/PROTOCOL.zh.md) | 单终态、备选与短时记忆对照 |
| E521 | 第 36 版失败核对 | [../pulse-ui-lab/stage-memory/audit36.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/audit36.json) | 38 个未直接归属通知的目标 |
| E522 | 阶段时序 | [../dsh-pulse/authoring/stage-memory.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/stage-memory.js) | 有序前奏、期限、遮挡及相同终态 |
| E523 | 原生判定 | [../dsh-pulse/native/Exemplar.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/Exemplar.cs) | 位置、唯一匹配与颜色边缘比较 |
| E524 | 样本校验 | [../dsh-pulse/authoring/patterns.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/patterns.js) | 同位示范与双参照的独立绑定 |
| E525 | 工作区重开 | [../pulse-ui-lab/stage-memory/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/host.json) | 追加和回退、删除前奏和备选、旧编号失效 |
| E526 | 采样原件 | [../pulse-ui-lab/stage-memory/capture-version.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v82) | 主测冻结的源文件与判定参数 |
| E527 | 逐次实录 | [../pulse-ui-lab/stage-memory/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v85) | 36 个窗口和 6 个额外边界窗 |
| E528 | 主测分项 | [../pulse-ui-lab/stage-memory/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v86) | 前奏、恢复、干扰、耗时和资源 |
| E529 | 配对结果 | [../pulse-ui-lab/stage-memory/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/paired.json) | 三个尺寸配对重采样及判分 |
| E530 | 独立复验 | [../pulse-ui-lab/stage-memory/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v83) | 只见终态、空白越级、双终态与撤销 |
| E531 | 原生跨轮核验 | [../pulse-ui-lab/stage-memory/anchor.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/anchor.json) | 复现并修正跨轮位置残留 |
| E532 | 位置修正后 | [../pulse-ui-lab/stage-memory/final-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/final-results.json) | 三个新种子六窗短遮挡 |
| E533 | 首段双帧约定 | [../pulse-ui-lab/stage-memory/STRONG.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/STRONG.zh.md) | 探索性试验与误认来源 |
| E534 | 首段双帧复验 | [../pulse-ui-lab/stage-memory/strong-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/strong-results.json) | 三个尺寸、九个新窗口 |
| E535 | 逐帧回放 | [../pulse-ui-lab/stage-memory/full-timing.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v84) | 1,584 段实录和 249 条规则复播 |
| E536 | 回执与撤销 | [../pulse-ui-lab/stage-memory/receipts.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/receipts.json) | 主测 331 次完整回读和 6 次撤销 |
| E537 | 独立交叉核验 | [../pulse-ui-lab/stage-memory/complete-replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/complete-replay.json) | 77 个非预试窗口的状态转移与应用接受 |
| E538 | 全量插件回归 | [../pulse-ui-lab/stage-memory/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/tests.json) | 229 项旧回归与 8 项新增用例 |
| E539 | 版本恢复清单 | [../pulse-ui-lab/stage-memory/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/stage-memory/release.json) | 148 个组件和 8 个还原项 |
| E540 | 对象关联试验约定 | [../pulse-ui-lab/identity-memory/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/PROTOCOL.zh.md) | 三路、八类干扰和准入条件 |
| E541 | 上版同貌误报 | [../pulse-ui-lab/identity-memory/previous-cases.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/previous-cases.json) | 九次可视路径和独立拒绝 |
| E542 | 记录核对器 | [../dsh-pulse/authoring/identity-memory.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/identity-memory.js) | 窗口、时间、当前框与代际 |
| E543 | 应用来源注册 | [../dsh-pulse/authoring/sense/structured.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/sense/structured.js) | 兼容读源、范围和授权生命期 |
| E544 | 原生位移 | [../dsh-pulse/native/Exemplar.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/Exemplar.cs) | 逐帧位置检查和当前命中框 |
| E545 | 新种子修订 | [../pulse-ui-lab/identity-memory/CHECK.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/CHECK.zh.md) | 完整时钟覆盖、投影与反例 |
| E546 | 终版输入 | [../pulse-ui-lab/identity-memory/verified-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/verified-lock.json) | 三批独立对照的输入冻结 |
| E547 | 主测逐项回读 | [../pulse-ui-lab/identity-memory/verified-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v60) | 27 窗主测与六窗授权边界 |
| E548 | 主测分组统计 | [../pulse-ui-lab/identity-memory/verified-summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/verified-summary.json) | 分组确认、干扰、成本和延时 |
| E549 | 配对检验 | [../pulse-ui-lab/identity-memory/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/paired.json) | 整窗配对与证据门槛 |
| E550 | 同帧核验 | [../pulse-ui-lab/identity-memory/counterfactual.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v59) | 按同一图案、来源与时间重放 |
| E551 | 未确认原因 | [../pulse-ui-lab/identity-memory/losses.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/losses.json) | 分列没提供、跳帧、未知和未归属 |
| E552 | 证据覆盖 | [../pulse-ui-lab/identity-memory/coverage.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/coverage.json) | 每条触发的实例链与时间范围 |
| E553 | 压力条件 | [../pulse-ui-lab/identity-memory/check-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v58) | 迟到、过长空白、错误复用 |
| E554 | 撤销与标记 | [../pulse-ui-lab/identity-memory/receipts.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/receipts.json) | 四次取消和应用接受的独立核实 |
| E555 | 宿主功能 | [../pulse-ui-lab/identity-memory/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/host.json) | 缺来源、撤销、同名重学与旧授权 |
| E556 | 全窗交叉核验 | [../pulse-ui-lab/identity-memory/verification.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/verification.json) | 早期诊断、终版和额外压力窗 |
| E557 | 完整回归 | [../pulse-ui-lab/identity-memory/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/tests.json) | 原有 237 项和新增 12 项 |
| E558 | 上版还原 | [../pulse-ui-lab/identity-memory/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/legacy.json) | 第 37 版 148 个组件已复核 |
| E559 | 本版归档 | [../pulse-ui-lab/identity-memory/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/identity-memory/release.json) | 151 项插件输入与 13 项还原资料 |
| E560 | 纯视觉多目标约定 | [../pulse-ui-lab/visual-tracks/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/PROTOCOL.zh.md) | 目标、错接、替换和未知分母 |
| E561 | 多目标算法 | [../dsh-pulse/authoring/visual-tracks.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/visual-tracks.js) | 全局分配、速度、纹理和合并保护 |
| E562 | 同色候选提取 | [../dsh-pulse/native/FastColors.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/FastColors.cs) | 局部明暗与连通块提取 |
| E563 | 时效与用户入口 | [../dsh-pulse/authoring/live-follow.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/live-follow.js) | 首帧确认、过期和撤销 |
| E564 | 独立自绘试验 | [../dsh-pulse/test/TrackTrial.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/TrackTrial.cs) | 画布、帧编码与面板叠框计数 |
| E565 | 修订与重新采样 | [../pulse-ui-lab/visual-tracks/CHECK.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/CHECK.zh.md) | 合并误发复核及新种子约定 |
| E566 | 首轮输入冻结 | [../pulse-ui-lab/visual-tracks/live-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/live-lock.json) | 首轮仅作诊断，不混入终版 |
| E567 | 终版输入冻结 | [../pulse-ui-lab/visual-tracks/check-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/check-lock.json) | 核实主测与边界的版本 |
| E568 | 终版原始窗口 | [../pulse-ui-lab/visual-tracks/final-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/final-capture.json) | 七个场景、三个尺寸的输入文件 |
| E569 | 同帧三路总计 | [../pulse-ui-lab/visual-tracks/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/summary.json) | 同位替换、可评覆盖和误接 |
| E570 | 场景和窗口对照 | [../pulse-ui-lab/visual-tracks/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/paired.json) | 按 21 个整窗做 5000 次配对重抽样 |
| E571 | 逐帧实测轨迹 | [../pulse-ui-lab/visual-tracks/results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v102) | 36 窗反馈、判分及恢复时间 |
| E572 | 独立交叉核验 | [../pulse-ui-lab/visual-tracks/verification.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/verification.json) | 首轮 21 窗、终版 36 窗 |
| E573 | 独立复验 | [../pulse-ui-lab/visual-tracks/check-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/check-capture.json) | 新种子、尺寸和纹理变化 |
| E574 | 启动及终止边界 | [../pulse-ui-lab/visual-tracks/guard-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/guard-capture.json) | 四目标、超时、停止和数量不足 |
| E575 | 离线丢帧 | [../pulse-ui-lab/visual-tracks/loss-check.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/loss-check.json) | 完整机会、丢弃、断流和覆盖 |
| E576 | 运动预测实验 | [../pulse-ui-lab/visual-tracks/forecast.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/forecast.json) | 匀速、定常与液态储备池 |
| E577 | 插件回归 | [../pulse-ui-lab/visual-tracks/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/tests.json) | 原 249 项与新增 11 项 |
| E578 | 历史还原 | [../pulse-ui-lab/visual-tracks/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/legacy.json) | 第 38 版 151 个组件核对通过 |
| E579 | 本轮发布与回退 | [../pulse-ui-lab/visual-tracks/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-tracks/release.json) | 154 项插件输入、6 个还原项 |
| E580 | 外观重找约定 | [../pulse-ui-lab/appearance-bank/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/PROTOCOL.zh.md) | 五路对照与给框计分 |
| E581 | 显式示范存储 | [../dsh-pulse/authoring/patterns.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/patterns.js) | 按完整编号存取与删除 |
| E582 | 宿主观察 | [../dsh-pulse/authoring/live-follow.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/live-follow.js) | 预览范围、跳帧与位置撤回 |
| E583 | 外观匹配器 | [../dsh-pulse/visual/view_bank.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/visual/view_bank.py) | 旋缩、纹理、竞争和临时校准 |
| E584 | 隔离自绘窗口 | [../dsh-pulse/test/ViewTrial.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/ViewTrial.cs) | 独立纹理图案、时间和判分真值 |
| E585 | 主测输入 | [../pulse-ui-lab/appearance-bank/live-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/live-lock.json) | 首批正式源文件摘要 |
| E586 | 主测逐帧结果 | [../pulse-ui-lab/appearance-bank/main-scores.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v40) | 21 窗、1,230 条反馈 |
| E587 | 五路分组统计 | [../pulse-ui-lab/appearance-bank/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/summary.json) | 可见、空白、竞争和替换 |
| E588 | 整窗配对 | [../pulse-ui-lab/appearance-bank/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/paired.json) | 5,000 次整窗重采样 |
| E589 | 十二窗复验 | [../pulse-ui-lab/appearance-bank/check-scores.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v39) | 改变背景、角度及空白长度 |
| E590 | 恢复与画笔证据 | [../pulse-ui-lab/appearance-bank/verification.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/verification.json) | 独立几何、时间、发送与接收 |
| E591 | 主动停止与删除 | [../pulse-ui-lab/appearance-bank/guard-scores.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/guard-scores.json) | 超期、停止、切换与删除四窗 |
| E592 | 工作区功能验证 | [../pulse-ui-lab/appearance-bank/host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/host.json) | 存储重开、隔离和旧号失效 |
| E593 | CPU 与 OpenCL | [../pulse-ui-lab/appearance-bank/compute.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/compute.json) | 同帧同步粗搜索成本 |
| E594 | 已知裁剪区编码 | [../pulse-ui-lab/appearance-bank/encoder.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/encoder.json) | 113 维线性读出与误接 |
| E595 | 复核后独立实测 | [../pulse-ui-lab/appearance-bank/confirmation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/confirmation.json) | 新增 11 窗，原批不回填 |
| E596 | 版本边界 | [../pulse-ui-lab/appearance-bank/VERSION.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/VERSION.zh.md) | 校准不能消除竞争，跳帧中止候选 |
| E597 | 完整插件回归 | [../pulse-ui-lab/appearance-bank/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/tests.json) | 原 260 项和新增 7 项 |
| E598 | 恢复既有版本 | [../pulse-ui-lab/appearance-bank/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/legacy.json) | 154 个输入核验与 8 项恢复 |
| E599 | 发布和回退清单 | [../pulse-ui-lab/appearance-bank/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/appearance-bank/release.json) | 157 个组件和全部本轮证据 |
| E600 | 场景约定 | [../pulse-ui-lab/visual-scene/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/PROTOCOL.zh.md) | 纯视觉、对象及关系分母 |
| E601 | 宿主关系计算 | [../dsh-pulse/authoring/visual-scene.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/visual-scene.js) | 命名分组、同帧关系、历史建议 |
| E602 | 多对象匹配 | [../dsh-pulse/visual/scene_bank.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/visual/scene_bank.py) | 跨组占用与局部证据 |
| E603 | 启动与撤销 | [../dsh-pulse/authoring/live-follow.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/live-follow.js) | 同帧有效期和结束状态 |
| E604 | 自绘测试画布 | [../dsh-pulse/test/SceneTrial.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/SceneTrial.cs) | 独立图案、时序与重现真值 |
| E605 | 修订边界 | [../pulse-ui-lab/visual-scene/VERSION.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/VERSION.zh.md) | 局部线索、异位换样和过载处理 |
| E606 | 早期冻结输入 | [../pulse-ui-lab/visual-scene/live-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/live-lock.json) | 首轮 21、变化复验 12、边界 6 窗 |
| E607 | 终版冻结输入 | [../pulse-ui-lab/visual-scene/final-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/final-lock.json) | 新种子主测 21 和边界 7 窗 |
| E608 | 终版原始样本 | [../pulse-ui-lab/visual-scene/final-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/final-capture.json) | 七个场景、三个窗口尺寸 |
| E609 | 三路统计 | [../pulse-ui-lab/visual-scene/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/summary.json) | 错接、未报、同貌替身和几何关系 |
| E610 | 终版逐帧结果 | [../pulse-ui-lab/visual-scene/final-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v101) | 主测所有场景候选和关系 |
| E611 | 额外边界结果 | [../pulse-ui-lab/visual-scene/extra-results.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v100) | 四对象、包含、切换和过期 |
| E612 | 独立复算记录 | [../pulse-ui-lab/visual-scene/verification.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/verification.json) | 67 窗原始输入与 551 次只读查询 |
| E613 | 整窗配对差 | [../pulse-ui-lab/visual-scene/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/paired.json) | 终版按 21 个窗口重采样 5000 次 |
| E614 | 批量图像开销 | [../pulse-ui-lab/visual-scene/compute.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/compute.json) | 50、125 模板的同步与合批回读 |
| E615 | 宿主用户路径 | [../pulse-ui-lab/visual-scene/latest-host.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/latest-host.json) | 重开、删除、工作区隔离、无隐式授权 |
| E616 | 边界用例 | [../pulse-ui-lab/visual-scene/boundaries.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/boundaries.py) | 异位、过载、中断与线索的独立测试 |
| E617 | 完整插件回归 | [../pulse-ui-lab/visual-scene/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/tests.json) | 原 267 项和新增 6 项 |
| E618 | 历史恢复 | [../pulse-ui-lab/visual-scene/legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/legacy.json) | 第 40 版 157 个组件还原 |
| E619 | 发布与回退 | [../pulse-ui-lab/visual-scene/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/visual-scene/release.json) | 161 个组件与五份改动前原件 |
| E620 | 时间事件实测 | [../pulse-ui-lab/temporal-events/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/README.zh.md) | 时序协议、历史误报、复算和回退 |
| E621 | 时间规则与顺序解析 | [../dsh-pulse/authoring/time-events.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/time-events.js) | 先靠近、再入区、按真实来源计时 |
| E622 | 时序条件试跑 | [../dsh-pulse/authoring/event-preview.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/event-preview.js) | 合成帧和单次漏采敏感性 |
| E623 | 独立画布 | [../dsh-pulse/test/EventTrial.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/test/EventTrial.cs) | 自绘目标和独立的时刻、身份、可见性 |
| E624 | 方案与评分预登记 | [../pulse-ui-lab/temporal-events/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/PROTOCOL.zh.md) | 交付、动作、时间和实验的分母 |
| E625 | 交付版主测原件 | [../pulse-ui-lab/temporal-events/verification-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/verification-capture.json) | 三种客户区尺寸、九个任务共 27 窗 |
| E626 | 变化验证原件 | [../pulse-ui-lab/temporal-events/challenge-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/challenge-capture.json) | 18 窗，包含刚入区的短时遮挡 |
| E627 | 各批次统计 | [../pulse-ui-lab/temporal-events/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/summary.json) | 三轮现场记录，早期批次分列 |
| E628 | 同帧重放 | [../pulse-ui-lab/temporal-events/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/replay.json) | 同一输入对比，包含 5 个早期失败窗口 |
| E629 | 配对差值 | [../pulse-ui-lab/temporal-events/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/paired.json) | 5,000 次整窗重采样，非逐帧独立样本 |
| E630 | 端到端计时 | [../pulse-ui-lab/temporal-events/delivery.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/delivery.json) | 有效首个双目标、来源年龄及满足至提醒 |
| E631 | 单次丢帧压力 | [../pulse-ui-lab/temporal-events/one-drop.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/one-drop.json) | 逐个删帧，原时刻与目标不变 |
| E632 | 重复和时效压力 | [../pulse-ui-lab/temporal-events/jitter.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v89) | 四种干扰，各 216 次有序变体 |
| E633 | 独立事件预报 | [../pulse-ui-lab/temporal-events/final-forecast.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/final-forecast.json) | 两个预测时距、定常与液态读出 |
| E634 | 等预算时钟 | [../pulse-ui-lab/temporal-events/clocks.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/clocks.json) | N09–11，冻结模型的全新时序对照 |
| E635 | 七项稳健性复核 | [../pulse-ui-lab/temporal-events/sensitivity.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/sensitivity.json) | N12–14、N16、N17、N20–21 |
| E636 | 进度提示脱钩对照 | [../pulse-ui-lab/temporal-events/vision-shift.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/vision-shift.json) | 原布局与新布局，提示独立后代价 |
| E637 | 宿主删帧试跑 | [../pulse-ui-lab/temporal-events/probe.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/probe.json) | 合成点 32 条，独立核实 704 项 |
| E638 | 插件完整回归 | [../pulse-ui-lab/temporal-events/release-tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/release-tests.json) | 285 项全部通过 |
| E639 | 愿景与竞品 | [../pulse-ui-lab/temporal-events/PROGRESS.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/PROGRESS.zh.md) | 对照三款产品的当前官方材料与六道写入门槛 |
| E640 | 独立核查 | [../pulse-ui-lab/temporal-events/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/audit.json) | 146 窗，5 次取消或撤销，全部失效样例 |
| E641 | 交付版冻结输入 | [../pulse-ui-lab/temporal-events/evaluation-lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/evaluation-lock.json) | 额外设置及最终时序实现 |
| E642 | 发布与回退 | [../pulse-ui-lab/temporal-events/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/temporal-events/release.json) | 165 个插件组件、六个前版原件、全部证据 |
| E643 | 双应用与匀帧实测 | [../pulse-ui-lab/application-proof/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/README.zh.md) | 适用范围、工作簿、技能、时钟和复算方式 |
| E644 | 验收约定 | [../pulse-ui-lab/application-proof/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/PROTOCOL.zh.md) | 独立应用、生成副本、输入顺序与分母 |
| E645 | Office 进程适配 | [../pulse-ui-lab/application-proof/OfficeWorker.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/OfficeWorker.cs) | 隐藏 Excel、Word 实例，保存并重开 |
| E646 | 双应用控制器 | [../pulse-ui-lab/application-proof/controller.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/controller.py) | 复用技能版本与持久意图的试验入口 |
| E647 | 应用保存与对账 | [../pulse-ui-lab/application-proof/exercise.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/exercise.py) | 应用读回、分步撤销、故障注入和拒绝重发 |
| E648 | 正式任务判分 | [../pulse-ui-lab/application-proof/office-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/office-audit.json) | 21 类 × 6 个种子；发布与未决分列 |
| E649 | 独立表格检查 | [../pulse-ui-lab/application-proof/audit_office.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/audit_office.py) | 全部字段核对，记录是否重复或错写 |
| E650 | 证据与错误注入 | [../pulse-ui-lab/application-proof/proof.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/proof.json) | 11 项证据改动全部被拒绝 |
| E651 | 只读技能迁移 | [../pulse-ui-lab/application-proof/reuse.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/reuse.json) | 列名修改、失效重绑、跨进程复用与回退 |
| E652 | 应用资源记录 | [../pulse-ui-lab/application-proof/resources.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/resources.json) | CPU 和工作集采样，额外 12 个任务 |
| E653 | 空识别器和生命周期 | [../dsh-pulse/authoring/live-follow.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/live-follow.js) | 一次预热只在同一预览与工作区生效 |
| E654 | 原生匀帧节奏 | [../dsh-pulse/native/Studio.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/native/Studio.cs) | 显式选择，第一对确认，保留后续总预算 |
| E655 | 首组和事件时延 | [../pulse-ui-lab/application-proof/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/summary.json) | 准备、命令、接受和内存绘制分开 |
| E656 | 时序复验窗口 | [../pulse-ui-lab/application-proof/confirm-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/confirm-capture.json) | 改变背景及先后顺序的 18 对独立窗口 |
| E657 | 整窗对照差 | [../pulse-ui-lab/application-proof/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/paired.json) | 5,000 次配对重采样，按有效事件窗口报告 |
| E658 | 原始应用任务 | [../pulse-ui-lab/application-proof/office-records.json.gz](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v41) | 仅受控合成表格、回执及时间线 |
| E659 | 交付版回归 | [../pulse-ui-lab/application-proof/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/tests.json) | 289 个测试，原始入口与新选项均核对 |
| E660 | 上一版可还原 | [../pulse-ui-lab/application-proof/rollback.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/rollback.json) | 恢复 8 个旧文件，核对 165 项 |
| E661 | 版本与回退 | [../pulse-ui-lab/application-proof/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/application-proof/release.json) | 工作区 166 项，试验和历史记录独立封存 |
| E662 | 在途实测与边界 | [../pulse-ui-lab/async-recovery/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/README.zh.md) | 停止、改口、异步恢复和计时口径 |
| E663 | 正式协议 | [../pulse-ui-lab/async-recovery/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/PROTOCOL.zh.md) | 24 类在途状态与结果分母 |
| E664 | 输入与路径 | [../pulse-ui-lab/async-recovery/plan.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/plan.json) | 六个正式种子与三步任务 |
| E665 | 控制器与持久占用 | [../pulse-ui-lab/async-recovery/control.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/control.py) | 意图、业务键去重和失效隔离 |
| E666 | 异步执行者 | [../pulse-ui-lab/async-recovery/run.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/run.py) | 受理、真实落盘和独立回执 |
| E667 | 实际任务归档 | [../pulse-ui-lab/async-recovery/formal-records.json.gz](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v42) | 受控临时副本的 144 条正式轨迹 |
| E668 | 逐项判定 | [../pulse-ui-lab/async-recovery/formal-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/formal-audit.json) | 任务结果、首步回执与多步复查 |
| E669 | 停后和超时后时钟 | [../pulse-ui-lab/async-recovery/integrity.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/integrity.json) | 独立验证 19 项变造、24 次迟到 |
| E670 | 实际编辑中断 | [../pulse-ui-lab/async-recovery/inside.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/inside.json) | 两种应用内存已改但还没调用 Save 的 24 次补测 |
| E671 | 只读回执试跑 | [../dsh-pulse/authoring/receipt-preview.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/receipt-preview.js) | 不提供派发或重发权限 |
| E672 | 宿主投影核对 | [../pulse-ui-lab/async-recovery/projection.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/projection.json) | 264 次请求、操作号及实例冲突验证 |
| E673 | 分块布局与回退 | [../pulse-ui-lab/async-recovery/layout.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/layout.json) | 144 份读回和 96 个布局变体 |
| E674 | 视觉首帧等价性 | [../pulse-ui-lab/async-recovery/parity.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/parity.json) | 1,090 帧、25 个旧窗口逐项核对 |
| E675 | 两批首响测量 | [../pulse-ui-lab/async-recovery/summary.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/summary.json) | 36 对匀帧冷启动及预热 |
| E676 | 计时与修订说明 | [../pulse-ui-lab/async-recovery/SAMPLING.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/SAMPLING.zh.md) | 冻结失败的整批剔除，使用新种子 |
| E677 | 中文停止语音 | [../pulse-ui-lab/async-recovery/speech.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/speech.json) | 本机合成回放，无真实设备采集 |
| E678 | 仅参考声校准 | [../pulse-ui-lab/async-recovery/voice-check.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/voice-check.json) | 固定路径与 512 ms 参考段 |
| E679 | 回声变化补验 | [../pulse-ui-lab/async-recovery/drift.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/drift.json) | 提前插话和改变反射延迟的局限 |
| E680 | 插件全量回归 | [../pulse-ui-lab/async-recovery/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/tests.json) | 296 项回归 |
| E681 | 恢复旧版 | [../pulse-ui-lab/async-recovery/rollback.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/rollback.json) | 上版 166 个组件独立还原 |
| E682 | 发布与回退 | [../pulse-ui-lab/async-recovery/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/async-recovery/release.json) | 168 项插件清单与四份旧组件 |
| E683 | 接管与恢复实测 | [../pulse-ui-lab/durable-takeover/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/README.zh.md) | 重开、拒绝重发、独立业务和适用边界 |
| E684 | 事前协议 | [../pulse-ui-lab/durable-takeover/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/PROTOCOL.zh.md) | 正式故障与预试分组 |
| E685 | 复核计划 | [../pulse-ui-lab/durable-takeover/plan.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/plan.json) | 种子、28 类任务和断点 |
| E686 | 独立业务进程 | [../pulse-ui-lab/durable-takeover/service.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/service.mjs) | 业务号、事务、库存变更和代次检查 |
| E687 | 隔离宿主 | [../pulse-ui-lab/durable-takeover/host.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/host.mjs) | 本地意图、连续核实与新持有者 |
| E688 | 临时许可 | [../pulse-ui-lab/durable-takeover/controller.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/controller.mjs) | 单步确认，退出后不复用 |
| E689 | 进程中断原始证据 | [../pulse-ui-lab/durable-takeover/formal-records.json.gz](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v50) | 112 份任务双库快照和 2,584 个记录点 |
| E690 | 正式任务审计 | [../pulse-ui-lab/durable-takeover/formal-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/formal-audit.json) | 分类、重启时间、当前状态和对应结果 |
| E691 | 独立核实 | [../pulse-ui-lab/durable-takeover/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/audit.py) | 按业务步骤重建数量及提交事件 |
| E692 | 只读接管诊断 | [../dsh-pulse/authoring/takeover-preview.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/takeover-preview.js) | 不从缺证推断未应用 |
| E693 | 在线旧主竞争 | [../pulse-ui-lab/durable-takeover/races.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/races.json) | 12 组两个候选宿主和旧主实时争用，另 45 项只读检查 |
| E694 | 部分接管 | [../pulse-ui-lab/durable-takeover/gap.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/gap.json) | 仅本地持有权和应用确认之间的空档 |
| E695 | 分区与同值歧义 | [../pulse-ui-lab/durable-takeover/layout.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/layout.json) | 第五条中间快照消除歧义，留出布局复核 |
| E696 | 解释器成本 | [../pulse-ui-lab/durable-takeover/import-cost.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/import-cost.json) | 四种启动方式的独立测量 |
| E697 | 首响对照协议 | [../pulse-ui-lab/durable-takeover/CLOCK.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/CLOCK.zh.md) | 仅在隔离二进制比较第二帧确认位置 |
| E698 | 冷启动原图复验 | [../pulse-ui-lab/durable-takeover/repeat-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/repeat-capture.json) | 改变顺序与背景，12 对独立新窗口 |
| E699 | 分段回声跟踪 | [../pulse-ui-lab/durable-takeover/track.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/track.mjs) | 按 128 ms 估计反射路径，未接实麦 |
| E700 | 合成语音首批 | [../pulse-ui-lab/durable-takeover/audio-0.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/audio-0.json) | 四种时间和路径条件，224 个输入 |
| E701 | 语速与参考句复验 | [../pulse-ui-lab/durable-takeover/audio-1.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/audio-1.json) | 两例提前“暂停”未识别 |
| E702 | 汇总及反例 | [../pulse-ui-lab/durable-takeover/evidence.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/evidence.json) | 进程恢复、24 个变造反例、声画对照 |
| E703 | 全量插件回归 | [../pulse-ui-lab/durable-takeover/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/tests.json) | 303 项通过 |
| E704 | 旧版复原 | [../pulse-ui-lab/durable-takeover/rollback.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/rollback.json) | 还原第 44 版 168 个组件 |
| E705 | 交付清单 | [../pulse-ui-lab/durable-takeover/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/durable-takeover/release.json) | 插件修改与新增项、试验材料校验值 |
| E706 | 重连实测与回退 | [../pulse-ui-lab/network-recovery/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/README.zh.md) | 网络传输、保留期和跨会话复核口径 |
| E707 | 八步恢复协议 | [../pulse-ui-lab/network-recovery/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/PROTOCOL.zh.md) | 真实回环 HTTP，合成任务和有限重试 |
| E708 | 故障矩阵 | [../pulse-ui-lab/network-recovery/plan.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/plan.json) | 四个独立正式输入和 36 类情形 |
| E709 | 断线与截断代理 | [../pulse-ui-lab/network-recovery/wire.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/wire.mjs) | 仅转发给本机测试服务，记录各条消息 |
| E710 | 独立库存 HTTP 服务 | [../pulse-ui-lab/network-recovery/service.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/service.mjs) | 业务事务、服务端换主、独立结果和到期清理 |
| E711 | 隔离宿主与草稿 | [../pulse-ui-lab/network-recovery/host.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/host.mjs) | 服务确认前不激活，草稿和已发意图区分 |
| E712 | 正式传输归档 | [../pulse-ui-lab/network-recovery/formal-records.json.gz](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v66) | 双库终值、服务记录、网关事件和宿主轨迹 |
| E713 | 正式判分 | [../pulse-ui-lab/network-recovery/formal-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/formal-audit.json) | 144 项长流程任务、152 次重新接管尝试 |
| E714 | 预试修订 | [../pulse-ui-lab/network-recovery/REVISION.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/REVISION.zh.md) | 保留未结算样本，验证离线期间原请求完成 |
| E715 | 独立审计 | [../pulse-ui-lab/network-recovery/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/audit.py) | 逐步核对消息、程序代次、业务终值和旁路变化 |
| E716 | 接管空档 | [../pulse-ui-lab/network-recovery/handover.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/handover.json) | 旧主在线的三种真实回环交接，各四组 |
| E717 | 实际保留时钟 | [../pulse-ui-lab/network-recovery/wall.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/wall.json) | 六次实时时钟清理与服务重开后重复投递 |
| E718 | 重连诊断入口 | [../dsh-pulse/authoring/network-preview.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/network-preview.js) | 只诊断显式输入，不提供网络或执行能力 |
| E719 | 当前会话实测 | [../pulse-ui-lab/network-recovery/probe.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/probe.json) | 十二个只读合成快照及返回值 |
| E720 | 主动选择证据 | [../pulse-ui-lab/network-recovery/layout.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/layout.json) | 从未见列名歧义选择三条开发数据并验证新布局 |
| E721 | 视觉冷启动设计 | [../pulse-ui-lab/network-recovery/CLOCK.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/CLOCK.zh.md) | 实际载入相同版本视觉库并对照首次完整读数 |
| E722 | 独立视觉复验 | [../pulse-ui-lab/network-recovery/repeat-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/repeat-capture.json) | 对调顺序，十二对新窗口 |
| E723 | 短块语音初测 | [../pulse-ui-lab/network-recovery/audio-0.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v64) | 三种处理长度下的中文合成读数 |
| E724 | 短块语音复验 | [../pulse-ui-lab/network-recovery/audio-1.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v65) | 另一种参考句、语速和噪声输入 |
| E725 | 声场破坏测试 | [../pulse-ui-lab/network-recovery/contrast-0.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/contrast-0.json) | 超长回声、延时变化和额外语音 |
| E726 | 结果与篡改反例 | [../pulse-ui-lab/network-recovery/evidence.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/evidence.json) | 32 项变造拒绝，计时与短块对照 |
| E727 | 插件回归 | [../pulse-ui-lab/network-recovery/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/tests.json) | 308 项回归 |
| E728 | 前版恢复 | [../pulse-ui-lab/network-recovery/rollback.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/rollback.json) | 两份旧文件，170 个原组件核对 |
| E729 | 发布清单 | [../pulse-ui-lab/network-recovery/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/network-recovery/release.json) | 第 46 版插件与实测材料的校验清单 |
| E730 | 试验与复核入口 | [../pulse-ui-lab/unreceipted/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/README.zh.md) | 范围、结果、失败、复算及回退步骤 |
| E731 | 预先约定 | [../pulse-ui-lab/unreceipted/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/PROTOCOL.zh.md) | 无回执的结果归属与合成决定边界 |
| E732 | 正式矩阵 | [../pulse-ui-lab/unreceipted/plan.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/plan.json) | 四种子、七种目标、三十二种情形和四类对照 |
| E733 | 普通文档读写端 | [../pulse-ui-lab/unreceipted/OfficeWorker.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/OfficeWorker.cs) | 固定临时文件，单格更新，保存关闭后重开 |
| E734 | 第二条读取路径 | [../pulse-ui-lab/unreceipted/office_io.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/office_io.py) | 独立检查文档及工作簿包内表格 |
| E735 | 故障试验驱动 | [../pulse-ui-lab/unreceipted/trial.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/trial.py) | 应用调用、受控外部改写和重开控制器 |
| E736 | 目标图与投影 | [../pulse-ui-lab/unreceipted/graph.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/graph.mjs) | 先后、条件、并列汇合、记录冲突与来源可见性 |
| E737 | 确认与接管宿主 | [../pulse-ui-lab/unreceipted/host.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/host.mjs) | 持久化未决意图，单步许可及选择只存于当前进程 |
| E738 | 预试判分 | [../pulse-ui-lab/unreceipted/pilot-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/pilot-audit.json) | 32 个独立任务，不并入主测 |
| E739 | 正式记录 | [../pulse-ui-lab/unreceipted/formal-records.json.gz](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v92) | 应用读回、独立解析、变动来源和 1,228 个事件 |
| E740 | 正式审计 | [../pulse-ui-lab/unreceipted/formal-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/formal-audit.json) | 128 项终局，148 次宿主与 44 次外部保存 |
| E741 | 独立结果核实 | [../pulse-ui-lab/unreceipted/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/audit.py) | 重建初态、依赖、业务变化和同值对照 |
| E742 | 只读终值诊断 | [../dsh-pulse/authoring/outcome-preview.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/dsh-pulse/authoring/outcome-preview.js) | 区分满足、采纳、停止、证据不足及未证明归属 |
| E743 | 隔离宿主诊断 | [../pulse-ui-lab/unreceipted/probe.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/probe.json) | 20 种显式输入与只读答复，不调用业务端 |
| E744 | 可变图试验 | [../pulse-ui-lab/unreceipted/graphs.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/graphs.json) | 72 张有效任务图、11 个未决阻断与 12 个无效图 |
| E745 | 跨应用读回 | [../pulse-ui-lab/unreceipted/layout.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/layout.json) | 未知列消歧、两种来源、跨进程修订与回退 |
| E746 | 布局试验程序 | [../pulse-ui-lab/unreceipted/layout.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/layout.mjs) | 使用预试前后变化，正式变体仅供复核 |
| E747 | 原生视觉约定 | [../pulse-ui-lab/unreceipted/VISUAL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/VISUAL.zh.md) | 无预热，同图双帧与错误归属分开计量 |
| E748 | 固定模板候选 | [../pulse-ui-lab/unreceipted/FixedViews.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/FixedViews.cs) | 受控背景下两组灰度与色差，无身份信息 |
| E749 | 冷启动与压力 | [../pulse-ui-lab/unreceipted/visual.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v93) | 36 对共 1,727 帧，首次正确双框与同貌边界 |
| E750 | 长回声与叠声方案 | [../pulse-ui-lab/unreceipted/AUDIO.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/AUDIO.zh.md) | 两组近端语音、回声和不同语言干扰 |
| E751 | 初测语音 | [../pulse-ui-lab/unreceipted/contrast-0.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v90) | 280 条，前版 168 条混音与原路输出同源 |
| E752 | 复验语音 | [../pulse-ui-lab/unreceipted/contrast-1.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v91) | 另 280 条，换参考句、语速和噪声种子 |
| E753 | 综合复核 | [../pulse-ui-lab/unreceipted/evidence.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/evidence.json) | 成对同读、逐帧一致、声音判分和时钟 |
| E754 | 变造与复算 | [../pulse-ui-lab/unreceipted/proof.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/proof.py) | 重建每次读取和阶段，额外拒绝 24 种变造 |
| E755 | 插件回归 | [../pulse-ui-lab/unreceipted/tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/tests.json) | 318 项测试全部通过 |
| E756 | 长期账本回归 | [../pulse-ui-lab/unreceipted/motor-tests.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/motor-tests.json) | 73 项独立测试通过 |
| E757 | 前版兼容 | [../pulse-ui-lab/unreceipted/rollback.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/rollback.json) | 在副本恢复两份文件并核对 172 个原组件 |
| E758 | 发布清单 | [../pulse-ui-lab/unreceipted/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/unreceipted/release.json) | 第 47 版工作区插件与实测材料哈希 |
| E759 | 发布范围与进度 | [../pulse-ui-lab/release-readiness/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/README.zh.md) | 开源许可、范围选择、冷目录验证和未验部分 |
| E760 | 源文件白名单 | [../pulse-ui-lab/release-readiness/plan.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/plan.json) | 锁定上版源码和完整包所需的额外运行文件 |
| E761 | 诊断源码审阅包 | [../pulse-ui-lab/release-readiness/pulse-diagnostics-0.1.0-preview.1-REVIEW.zip](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v75) | 不含设备、截图和模型的独立源码；未授权公开分发 |
| E762 | 完整插件内部包 | [../pulse-ui-lab/release-readiness/dsh-pulse-0.3.0-preview.48-INTERNAL.zip](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v73) | 仅内部预览，仍含须核对分发权的模型参数 |
| E763 | 归档校验值 | [../pulse-ui-lab/release-readiness/archives.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/archives.json) | 两个 ZIP 清单和文件级 SHA-256 |
| E764 | 可重复生成程序 | [../pulse-ui-lab/release-readiness/package_review.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/package_review.py) | 独占创建、来源锁定、选取边界及本地链接检查 |
| E765 | 诊断回归 | [../pulse-ui-lab/release-readiness/clean-core.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/clean-core.json) | 27 项通过及独立演示结果 |
| E766 | 插件回归 | [../pulse-ui-lab/release-readiness/clean-plugin.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/clean-plugin.json) | 318 项通过及导入结果 |
| E767 | 隔离安装复核 | [../pulse-ui-lab/release-readiness/clean_room.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/clean_room.py) | 全新临时目录，按锁文件还原本机缓存 |
| E768 | 归档和挂载 | [../pulse-ui-lab/release-readiness/mounted.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/mounted.json) | 解压 ZIP 的隔离 Host 20 项诊断，实际 npm 包逐文件核对 |
| E769 | 分发条件盘点 | [../pulse-ui-lab/release-readiness/plugin/MODEL_SOURCES.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/plugin/MODEL_SOURCES.md) | 二进制权重、文本参数和训练资料审阅范围 |
| E770 | 第三方许可 | [../pulse-ui-lab/release-readiness/plugin/THIRD_PARTY_NOTICES.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/plugin/THIRD_PARTY_NOTICES.md) | 实际锁定的四个依赖及其许可原文 |
| E771 | 接管与晚写方案 | [../pulse-ui-lab/release-readiness/LATE.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/LATE.zh.md) | 独立写入进程与三条保护路径 |
| E772 | 晚写矩阵 | [../pulse-ui-lab/release-readiness/late-plan.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/late-plan.json) | 12 个场景、4 个种子、3 条路线 |
| E773 | 晚写端 | [../pulse-ui-lab/release-readiness/writer.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/writer.py) | 旧值、版本与持有代次的事务核对 |
| E774 | 独立交还判断 | [../pulse-ui-lab/release-readiness/judge.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/judge.mjs) | 只用可见观察、确认上下文和版本信息 |
| E775 | 晚写记录 | [../pulse-ui-lab/release-readiness/late-records.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v74) | 每条更新的变更数、原值与版本记录 |
| E776 | 交还与晚写审计 | [../pulse-ui-lab/release-readiness/late-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/late-audit.json) | 144 组、48 个审计变造反例及三路对照 |
| E777 | 更新序列复核 | [../pulse-ui-lab/release-readiness/late_audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/late_audit.py) | 从初态独立重建每次真实更新和拒绝 |
| E778 | 复算入口 | [../pulse-ui-lab/release-readiness/verify.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/verify.py) | 源文件、候选归档和实验结果一致性 |
| E779 | 第 48 版清单 | [../pulse-ui-lab/release-readiness/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/release-readiness/release.json) | 继承上版插件文件并记录本版证据 |
| E780 | 插件结果核验 | [../pulse-ui-lab/verified-handoff/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/README.zh.md) | 命令、实验、限制、来源与公开版本 |
| E781 | 公开仓库与安装包 | [../pulse-ui-lab/verified-handoff/public.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/public.json) | 公开提交、预览标签以及匿名下载记录 |
| E782 | 个人免费协议 | [../dsh-pulse-github/LICENSE](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/LICENSE) | 商业使用另行书面许可，保留版权 |
| E783 | 应用核验说明 | [../dsh-pulse-github/VERIFY.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/VERIFY.zh.md) | 读回条件、会话、时钟与适配器约定 |
| E784 | 正式核验入口 | [../dsh-pulse-github/authoring/sense/verification.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/sense/verification.js) | 时效、查询关联、代次与一次性采纳 |
| E785 | 网页来源核对 | [../dsh-pulse-github/authoring/sense/structured.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/sense/structured.js) | 可见性、实例与受控网页绑定 |
| E786 | 预览二版回归 | [../dsh-pulse-github/test/verification.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/test/verification.test.js) | 11 项新增测试，含拒绝、过期和停止 |
| E787 | 受控场景计划 | [../pulse-ui-lab/verified-handoff/plan.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/plan.json) | 30 类 × 4 个输入；预试另计 |
| E788 | 隔离浏览器与业务流水 | [../pulse-ui-lab/verified-handoff/exercise.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/exercise.mjs) | 在真实隔离宿主使用浏览器和两条数据库读连接 |
| E789 | 首轮预试 | [../pulse-ui-lab/verified-handoff/pilot.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/pilot.json) | 30 组预试，未并入主测 |
| E790 | 正式核验轨迹 | [../pulse-ui-lab/verified-handoff/formal.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/formal.json) | 120 项，592 个阶段记录 |
| E791 | 办公软件核验 | [../pulse-ui-lab/verified-handoff/office.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/office.py) | 临时副本独立进程与应用保存 |
| E792 | 文档实验记录 | [../pulse-ui-lab/verified-handoff/office-records.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/office-records.json) | 36 项、六对同值和 10 次过期 |
| E793 | 独立复核脚本 | [../pulse-ui-lab/verified-handoff/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/audit.py) | 检查每次实际读取和回执判断 |
| E794 | 审计摘要 | [../pulse-ui-lab/verified-handoff/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/audit.json) | 192 次应用读取、100 次流水查询、8 份变造拒绝 |
| E795 | 安装包摘要 | [../pulse-ui-lab/verified-handoff/package-info.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/package-info.json) | 200 个源码和文档条目及所需运行依赖 |
| E796 | 隔离回归 | [../pulse-ui-lab/verified-handoff/verified.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/verified.json) | 326 项插件测试与隔离宿主检查 |
| E797 | 插件下载副本 | [../pulse-ui-lab/verified-handoff/dsh-pulse-0.3.0-personal.2-windows-x64.zip](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v94) | 预览包，不含内部研究模型 |
| E798 | 发布清单 | [../pulse-ui-lab/verified-handoff/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verified-handoff/release.json) | 插件源码、受控实验和回放构建哈希 |
| E799 | 插件及公开研究档案 | [../pulse-ui-lab/fresh-readback/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/README.zh.md) | 授权口径、两组实测和复原方法 |
| E800 | 主程序匿名验证 | [../pulse-ui-lab/fresh-readback/public.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/public.json) | 同包预览与源码、校验值的匿名下载核对 |
| E801 | 研究分支与分卷验证 | [../pulse-ui-lab/fresh-readback/archive.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/archive.json) | 同一仓库 Git 研究分支及 27 个数据卷 |
| E802 | 商业授权说明 | [../dsh-pulse-github/COMMERCIAL.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/COMMERCIAL.md) | 按实际用途授权，程序版本与技术功能相同 |
| E803 | 研究资料及恢复 | [../dsh-pulse-github/RESEARCH.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/RESEARCH.md) | 研究参数、归属和第三方来源 |
| E804 | 合成训练入口 | [../dsh-pulse-github/experiments/reproduce.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/experiments/reproduce.mjs) | 不接设备重建预读和采样参数 |
| E805 | 合成复算结果 | [../pulse-ui-lab/fresh-readback/synthetic.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/synthetic.json) | 4,000 条输入、288 段时序和自绘事件夹具 |
| E806 | 只读窗口契约 | [../dsh-pulse-github/VERIFY.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/VERIFY.zh.md) | 适配器可选单轮窗口，重新读取两次并验证关闭 |
| E807 | 时效及核验实现 | [../dsh-pulse-github/authoring/sense/verification.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/sense/verification.js) | 打开、释放、首次证据时效和单次选择 |
| E808 | 核验专项回归 | [../dsh-pulse-github/test/verification.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/test/verification.test.js) | 取消、迟到打开、关闭证明、版本冲突及远端时钟 |
| E809 | 首组预先约定 | [../pulse-ui-lab/fresh-readback/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/PROTOCOL.zh.md) | 真实 Office 生成副本，逐格复读对照 |
| E810 | 首组正式记录 | [../pulse-ui-lab/fresh-readback/formal.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v57) | 72 份临时副本两路配对，含拒绝样本 |
| E811 | 复验约定 | [../pulse-ui-lab/fresh-readback/BULK.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/BULK.zh.md) | 新种子、三路顺序轮换、严格整表检查 |
| E812 | 整表读取试验端 | [../pulse-ui-lab/fresh-readback/TableWorker.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/TableWorker.cs) | 受控 Excel 与 Word 文档、共享保护和独立检查 |
| E813 | 三路复验记录 | [../pulse-ui-lab/fresh-readback/bulk-formal.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md#v56) | 72 份副本共 216 条核验 |
| E814 | 独立审计程序 | [../pulse-ui-lab/fresh-readback/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/audit.py) | 重建观察顺序和状态、校核成对及变造记录 |
| E815 | 判分与计时 | [../pulse-ui-lab/fresh-readback/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/audit.json) | 两组正式结果、提前拦截、配对与时钟 |
| E816 | 新版解压测试 | [../pulse-ui-lab/fresh-readback/verified.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/verified.json) | 333 项回归及合成复算、20 项诊断和 6 项命令 |
| E817 | 插件附件清单 | [../pulse-ui-lab/fresh-readback/package-info.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/package-info.json) | 203 份程序与使用说明，含依赖共 1093 项 |
| E818 | 共用安装包 | [../pulse-ui-lab/fresh-readback/dsh-pulse-0.3.0-personal.3-windows-x64.zip](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-personal.3/dsh-pulse-0.3.0-personal.3-windows-x64.zip) | 个人非商业用户和获商用授权者共用 |
| E819 | 本轮归档摘要 | [../pulse-ui-lab/fresh-readback/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/fresh-readback/release.json) | 程序、研究发布和本地证据的一致性清单 |
| E820 | 发布与时效报告 | [../pulse-ui-lab/causal-reads/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/REPORT-v0.55.zh.md) | 使用步骤、双路比较与复算方法 |
| E821 | 公开预览下载 | [../pulse-ui-lab/causal-reads/public.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/public.json) | 未登录的源码、附件和校验文件核对 |
| E822 | 双语显示和回归 | [../pulse-ui-lab/causal-reads/verified.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/verified.json) | 345 项解压回归、8 条命令、20 组诊断及合成实验 |
| E823 | 程序附件清单 | [../pulse-ui-lab/causal-reads/package-info.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/package-info.json) | 204 份项目文件、四个运行依赖，共 1,094 项 |
| E824 | Windows 安装包 | [../pulse-ui-lab/causal-reads/dsh-pulse-0.3.0-preview.4-windows-x64.zip](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-preview.4/dsh-pulse-0.3.0-preview.4-windows-x64.zip) | 统一 Pulse 名称，个人非商业免费，商用另获书面许可 |
| E825 | 顺序核验约定 | [../dsh-pulse-github/VERIFY.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/VERIFY.zh.md) | 适配器要求、兼容路径和显式 ordered 用法 |
| E826 | 核验代码 | [../dsh-pulse-github/authoring/sense/verification.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/sense/verification.js) | 服务代次、查询标识、响应序号、时钟和采纳复核 |
| E827 | 受控双路径示范 | [../dsh-pulse-github/experiments/ordered.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/experiments/ordered.mjs) | 当前、旧响应、重启和不支持四种离线场景 |
| E828 | 专项回归 | [../dsh-pulse-github/test/verification.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/test/verification.test.js) | 输入失误、旧响应、换主、撤销和选择不降级 |
| E829 | 预先约定 | [../pulse-ui-lab/causal-reads/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/PROTOCOL.zh.md) | 正式和预试分离；同机 HTTP 和 SQLite |
| E830 | 模拟业务服务 | [../pulse-ui-lab/causal-reads/service.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/service.mjs) | 独立进程只读查询与故障注入 |
| E831 | 首次预试 | [../pulse-ui-lab/causal-reads/pilot.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/pilot.json) | 保留两项拒绝原因偏差 |
| E832 | 预试修订 | [../pulse-ui-lab/causal-reads/REVISION.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/REVISION.zh.md) | 先判倒退再查样本时间，以及最终显式要求 |
| E833 | 修订预试 | [../pulse-ui-lab/causal-reads/confirm.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/confirm.json) | 56 条按原口径复核 |
| E834 | 首批真实核验 | [../pulse-ui-lab/causal-reads/formal.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/formal.json) | 28 类四个输入两条路径，首批 224 条记录 |
| E835 | 首批独立审计 | [../pulse-ui-lab/causal-reads/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/audit.json) | 逐步检查、48 次变造拒绝及每路耗时 |
| E836 | 显式要求的正式复验 | [../pulse-ui-lab/causal-reads/strict.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/strict.json) | 新种子，兼容与严格命令合计 224 条结果 |
| E837 | 复验判分 | [../pulse-ui-lab/causal-reads/strict-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/strict-audit.json) | 判定一致性、兼容提示和顺序边界 |
| E838 | 两批核实入口 | [../pulse-ui-lab/causal-reads/compare.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/compare.py) | 独立检查旧源码快照和两批最终判据 |
| E839 | 版本归档 | [../pulse-ui-lab/causal-reads/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/causal-reads/release.json) | 安装文件、试验与复盘摘要 |
| E840 | 同窗与声场报告 | [../pulse-ui-lab/source-continuity/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/README.zh.md) | 第 52 版实际配对与停止边界 |
| E841 | 同窗与双麦使用 | [../dsh-pulse-github/SOURCES.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/SOURCES.zh.md) | 用户命令和适配器契约 |
| E842 | 同窗核对实现 | [../dsh-pulse-github/authoring/scene-records.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/scene-records.js) | 逐帧核对窗口、实例和时钟 |
| E843 | 场景反馈实现 | [../dsh-pulse-github/authoring/live-follow.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/live-follow.js) | 撤框在事件计时与输出之前 |
| E844 | 自绘实验约定 | [../pulse-ui-lab/source-continuity/VISUAL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/VISUAL.zh.md) | 正式、完整对照和历史模拟口径 |
| E845 | 自绘程序 | [../pulse-ui-lab/source-continuity/Canvas.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/Canvas.cs) | 独立进程提供画面、应用记录及评分标记 |
| E846 | 窗口采集主控 | [../pulse-ui-lab/source-continuity/capture.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/capture.mjs) | 隔离 DSH 绑定来源与真实面板 |
| E847 | 原始采集索引 | [../pulse-ui-lab/source-continuity/formal-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/formal-capture.json) | 48 窗源文件指纹及示范 |
| E848 | 纯外观对照 | [../pulse-ui-lab/source-continuity/visual-capture.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/visual-capture.json) | 额外四窗完整运行，单独计量 |
| E849 | 像素复算 | [../pulse-ui-lab/source-continuity/project.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/project.py) | 不向定位器提供标识或真实坐标 |
| E850 | 同貌替身原例 | [../pulse-ui-lab/source-continuity/verdicts-legacy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/verdicts-legacy.json) | 原窗 36 帧误续，模拟记录仅作回看 |
| E851 | 真实场景审计 | [../pulse-ui-lab/source-continuity/vision-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/vision-audit.json) | 16 次替换与 60 份变造拒绝 |
| E852 | 帧与撤销计时 | [../pulse-ui-lab/source-continuity/timing.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/timing.json) | 从实际采集到绘制；替换后到停止判定 |
| E853 | 前向线索实现 | [../dsh-pulse-github/authoring/sense/front-evidence.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/authoring/sense/front-evidence.js) | 双声道时差和整段判断 |
| E854 | 语音与窗口约定 | [../pulse-ui-lab/source-continuity/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/PROTOCOL.zh.md) | 六种方向条件、来源及识别边界 |
| E855 | 第一批声场 | [../pulse-ui-lab/source-continuity/audio-first.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/audio-first.json) | 336 条独立输入及判分 |
| E856 | 第二批声场 | [../pulse-ui-lab/source-continuity/audio-repeat.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/audio-repeat.json) | 另 336 条，另查超长接口拒绝 |
| E857 | 音频管道 | [../pulse-ui-lab/source-continuity/pipe.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/pipe.json) | 12 组模拟流和实际解释函数调用 |
| E858 | 研究相减候选 | [../pulse-ui-lab/source-continuity/residual.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/residual.mjs) | 离线估算旁路延迟，不接动作 |
| E859 | 追加叠声判分 | [../pulse-ui-lab/source-continuity/audio-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/audio-audit.json) | 已有混音及新组分开，72 个变造被拒绝 |
| E860 | 新混合声场 | [../pulse-ui-lab/source-continuity/sep-extra.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/sep-extra.json) | 四种追加条件，224 条完整判分 |
| E861 | 研究方案说明 | [../pulse-ui-lab/source-continuity/RESIDUAL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/RESIDUAL.zh.md) | 先锁定再复验，保留漏停和同向反例 |
| E862 | 独立审计与核验 | [../pulse-ui-lab/source-continuity/verify.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/verify.py) | 全量复算、包与证据校验 |
| E863 | preview.5 安装包回归 | [../pulse-ui-lab/source-continuity-archive-preview5/verified.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.56/pulse-ui-lab/source-continuity/verified.json) | 隔离宿主、免设备示例和 357 项发行测试 |
| E864 | 安装包下载 | [../pulse-ui-lab/source-continuity/dsh-pulse-0.3.0-preview.5-windows-x64.zip](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-preview.5/dsh-pulse-0.3.0-preview.5-windows-x64.zip) | 统一 Windows 程序，技术预览 |
| E865 | 匿名下载记录 | [../pulse-ui-lab/source-continuity/public.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/public.json) | 核对源码、发行附件和摘要 |
| E866 | 第 52 版归档 | [../pulse-ui-lab/source-continuity/release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/release.json) | 程序与研究原始证据清单 |
| E867 | 独立跨进程逐条记录 | [../pulse-ui-lab/continuity-check/strict.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/strict.json) | 224 条场景及每条响应事件 |
| E868 | 时序审计摘要 | [../pulse-ui-lab/continuity-check/continuity-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/continuity-audit.json) | 17 个进程、16 次重启、0 条偏差 |
| E869 | 中断与接管边界 | [../pulse-ui-lab/continuity-check/strict.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.57/pulse-ui-lab/continuity-check/README.zh.md) | 第 53 版旧回执、缓存、序号和来源失效的解释 |
| E870 | 第53版复核说明 | [../pulse-ui-lab/continuity-check/release-notes.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.57/pulse-ui-lab/continuity-check/release-notes.zh.md) | 独立运行命令和源码指纹 |
| E871 | 脱敏终态报告 | [../pulse-ui-lab/continuity-check/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/README.zh.md) | 终态统计和字段排除 |
| E872 | preview.6 安装回归 | [../pulse-ui-lab/source-continuity/verified.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/source-continuity/verified.json) | 358 项测试和独立宿主 |
| E873 | 第54版 B07 测试 | [../pulse-ui-lab/continuity-check/README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/continuity-check/README.zh.md) | 来源撤销、切换和摘要时效 |
| E874 | 第55版试验协议 | [../pulse-ui-lab/verify-boundaries/cases.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/cases.json) | 27 条预设、8 种中断分类、4 个种子和跳变量 |
| E875 | preview.6 对照 | [../pulse-ui-lab/verify-boundaries/previous.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/previous.json) | 108 条旧程序读数，含 8 次继续采用或比对 |
| E876 | preview.8 逐例事件 | [../pulse-ui-lab/verify-boundaries/current.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/current.json) | 108 条正式记录，包含中断阶段和两次正常比对对照 |
| E877 | 复算与变造审计 | [../pulse-ui-lab/verify-boundaries/b08-audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/b08-audit.json) | 80 次中断、28 次完成核验、18 种变造拒绝 |
| E878 | 核验专项 | [../dsh-pulse-github/test/verification.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/test/verification.test.js) | 42 项专项，含工作区预查、网页绑定与迟到回执 |
| E879 | 最终安装包回归 | [../pulse-ui-lab/verify-boundaries/verified.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/verified.json) | 370 项主包、16 项隔离宿主检查和 20 次调用 |
| E880 | 第55版实测报告 | [../pulse-ui-lab/verify-boundaries/REPORT-v0.59.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/REPORT-v0.59.zh.md) | 跨轮误判、核验阶段与恢复边界 |
| E881 | Windows 技术预览 | [../pulse-ui-lab/verify-boundaries/dsh-pulse-0.3.0-preview.8-windows-x64.zip](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-preview.8/dsh-pulse-0.3.0-preview.8-windows-x64.zip) | 公开包 preview.8，附同名校验文件 |
| E882 | 匿名校验 | [../pulse-ui-lab/verify-boundaries/public.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/public.json) | 安装包、摘要、源码文件与发布提交一致 |
| E883 | 逐项复核控制 | [../dsh-pulse-github/authoring/flow.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/flow.js) | 改口、确认前后复读、目标身份和同时到达的停止事件 |
| E884 | 整任务复算说明 | [../dsh-pulse-github/experiments/flow/README.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/flow/README.md) | 测试命令、真实应用范围、文本转写与未验边界 |
| E885 | 持久交接账本 | [../dsh-pulse-github/authoring/handoff-ledger.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/handoff-ledger.js) | 派发前记录、回执查询、退避、取消与历史核对 |
| E886 | 四轮应用记录 | [../dsh-pulse-github/results/flow-dev/runs.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/flow-dev/runs.json) | Office 版本、可见记录、实际写入位置和对账结果 |
| E887 | 独立复算摘要 | [../dsh-pulse-github/results/flow-dev/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/flow-dev/audit.json) | 24 次保存、2,136 次旁路核对与 18 种变造 |
| E888 | 独立服务崩溃试验 | [../dsh-pulse-github/results/handoff-dev/validation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/handoff-dev/validation.json) | 两步各四处退出；无恢复重发和新授权 |
| E889 | 指令与画面回放 | [../dsh-pulse-github/results/flow-dev/replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/flow-dev/replay.json) | 10 种条件 × 4 个相位；不触发真实写入 |
| E890 | 离线模型与参数 | [../dsh-pulse-github/experiments/research/models.lock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/research/models.lock.json) | 8 个文件族，覆盖 10 个研究方向的 13 条路线 |
| E891 | 起始与失败记录 | [../dsh-pulse-github/experiments/flow/PILOT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/flow/PILOT.zh.md) | 连续运行启动失败、变动批次作废及零宽时间区间 |
| E892 | 整包与候选回退 | [../dsh-pulse-github/results/flow-dev/validation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/flow-dev/validation.json) | 源码、独立候选包、专项与本机回退 |
| E893 | 上一阶段开发证据 | [../dsh-pulse-github/results/staged-dev/validation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/staged-dev/validation.json) | 双窗转填、合成预测、模型离线路线及 386 项基线 |
| E894 | 整任务审计程序 | [../dsh-pulse-github/experiments/flow/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/flow/audit.py) | 无设备复算、终值重建和变造拒绝 |
| E895 | 保存断点预设 | [../dsh-pulse-github/experiments/save-gap/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/save-gap/PROTOCOL.zh.md) | 两应用、两种布局、四种回执状态 |
| E896 | 16 份文档读写记录 | [../dsh-pulse-github/results/save-gap-dev/runs.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/save-gap-dev/runs.json) | 落盘、强退、重开、换号和最终查询逐条记录 |
| E897 | 中断独立审计 | [../dsh-pulse-github/results/save-gap-dev/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/save-gap-dev/audit.json) | 8 份确认、8 份未决、304 次非目标数据格检查 |
| E898 | 同一未决文档换号对照 | [../dsh-pulse-github/results/save-gap-dev/comparison.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/save-gap-dev/comparison.json) | 原账本与新保护在同值、新值和刷新版本三种条件的差异 |
| E899 | 文档保护专项 | [../dsh-pulse-github/test/save-guard.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/test/save-guard.test.js) | 竞争、未知意图、持有者换代、拒绝与误报完成 |
| E900 | 文档未决保护 | [../dsh-pulse-github/authoring/save-guard.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/save-guard.js) | 持久意图占用、同库事务、只读恢复和停止 |
| E901 | 新增验收与回归 | [../dsh-pulse-github/results/save-gap-dev/validation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/save-gap-dev/validation.json) | 9 项新单测、89 项专项与两套 422 项整包回归 |
| E902 | 逐样本复算脚本 | [../dsh-pulse-github/experiments/save-gap/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/save-gap/audit.py) | 目标格定位、时序、读回及 24 份变造对照 |
| E903 | 实验复测说明 | [../dsh-pulse-github/experiments/save-gap/README.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/save-gap/README.md) | 命令、限制和业务适配器使用条件 |
| E904 | 双退出预设规则 | [../dsh-pulse-github/experiments/dual-recovery/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/dual-recovery/PROTOCOL.zh.md) | 两种应用、两种布局及四个断点 |
| E905 | 独立持久回执服务 | [../dsh-pulse-github/authoring/file-witness.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/file-witness.js) | 意图、保存响应、发布、文件身份与接管 |
| E906 | 双退出原始记录 | [../dsh-pulse-github/results/dual-recovery-dev/runs.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/dual-recovery-dev/runs.json) | 16 份文档的原始矩阵和逐次时序 |
| E907 | 双进程独立审计 | [../dsh-pulse-github/results/dual-recovery-dev/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/dual-recovery-dev/audit.json) | 初查 4、最终 8、仍有 8 份未决；32 个反例 |
| E908 | 只读恢复 | [../dsh-pulse-github/authoring/recover-document.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/recover-document.js) | 读回前后核对文件身份、权限与版本 |
| E909 | 合并回归与指纹 | [../dsh-pulse-github/results/dual-recovery-dev/validation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/dual-recovery-dev/validation.json) | 11 项新增、100 项联测、完整及离线切换验证 |
| E910 | 双退出复验步骤 | [../dsh-pulse-github/experiments/dual-recovery/README.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/dual-recovery/README.md) | 运行条件、操作服务边界及可核对数据 |
| E911 | 重算与负例 | [../dsh-pulse-github/experiments/dual-recovery/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/dual-recovery/audit.py) | 读回条件、两份数据库、物理身份和状态转移 |
| E912 | 模型目录和版本 | [../dsh-pulse-github/authoring/runtime/catalog.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/runtime/catalog.json) | 13 条路线、10 个研究方向、输入类型及组件摘要 |
| E913 | 因果推理 | [../dsh-pulse-github/authoring/runtime/engine.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/runtime/engine.py) | 有界已读历史与调度输出 |
| E914 | CPU 逐步一致性 | [../dsh-pulse-github/results/live-models-dev/parity-cpu.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/parity-cpu.json) | 与原离线算法逐步一致；后半段变更不影响前缀 |
| E915 | CPU 面板回执 | [../dsh-pulse-github/results/live-models-dev/accepted-cpu.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cpu.json) | 实际应用间隔、帧号及模型采纳 |
| E916 | CUDA 面板回执 | [../dsh-pulse-github/results/live-models-dev/accepted-cuda.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/accepted-cuda.json) | 13 路线、推理时延及资源 |
| E917 | 等预算对照 | [../dsh-pulse-github/results/live-models-dev/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/paired.json) | 48 个合成场景的事件窗口、读取路径和命中时延 |
| E918 | 独立复算 | [../dsh-pulse-github/results/live-models-dev/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/audit.json) | 两设备延迟、模型采纳、18 份变造证据 |
| E919 | 完整候选验收 | [../dsh-pulse-github/results/live-models-dev/validation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/validation.json) | 完整安装包、隔离宿主、包回退和回归 |
| E920 | CUDA 逐步一致性 | [../dsh-pulse-github/results/live-models-dev/parity-cuda.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/live-models-dev/parity-cuda.json) | 13 条路线的 CUDA 逐步复现及前缀测试 |
| E921 | 安装与模型说明 | [../dsh-pulse-github/MODELS.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/MODELS.zh.md) | 候选命令、限时与用户输入范围 |
| E922 | 实际宿主与切换 | [../dsh-pulse-github/experiments/live-models/host.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/live-models/host.mjs) | DSH 隔离宿主中切换 GRU 和 Hybrid、卸载与停止 |
| E923 | 按已见前缀选路 | [../dsh-pulse-github/authoring/runtime/automatic.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/runtime/automatic.py) | 预热、驻留、负载阈值、场景变化及冷却 |
| E924 | 输入与选路白名单 | [../dsh-pulse-github/authoring/runtime/modes.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/runtime/modes.js) | 亮度格不得选择 Filter，固定建议需注明原因 |
| E925 | 两批试验判据 | [../dsh-pulse-github/experiments/auto-sampler/PROTOCOL.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/auto-sampler/PROTOCOL.zh.md) | 读数预算、固定基线、明灭区间与复验种子 |
| E926 | 同种子整批重跑 | [../dsh-pulse-github/results/auto-sampler-dev/paired.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/paired.json) | 60001–60096；修复数值异常保护后重跑，非独立留出 |
| E927 | 冻结后新种子复验 | [../dsh-pulse-github/results/auto-sampler-dev/confirm.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/confirm.json) | 60201–60296；六策略各读 1,248 次 |
| E928 | 首轮自绘窗口 | [../dsh-pulse-github/results/auto-sampler-dev/windows.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/windows.json) | 修正面板提示前的 14 次运行 |
| E929 | 候选自绘窗口 | [../dsh-pulse-github/results/auto-sampler-dev/accepted.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/accepted.json) | 固定、亮度格、缩略图的明灭、取帧与回执 |
| E930 | 自动采样复算结果 | [../dsh-pulse-github/results/auto-sampler-dev/audit.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/audit.json) | 按种子配对的区间、共同事件、回执与 30 个反例 |
| E931 | 整包与宿主验收 | [../dsh-pulse-github/results/auto-sampler-dev/validation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/validation.json) | 版本、锁定输入、安装与回退、回归签收 |
| E932 | 普通计时退路 | [../dsh-pulse-github/experiments/auto-sampler/timer-check.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/auto-sampler/timer-check.mjs) | 在测试编译中注入高精度入口不可用，核对普通计时回执 |
| E933 | 策略与异常输入 | [../dsh-pulse-github/results/auto-sampler-dev/policy.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/auto-sampler-dev/policy.json) | 20 步确定性选择与 3 份非法输入 |
| E934 | 独立复算脚本 | [../dsh-pulse-github/experiments/auto-sampler/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/auto-sampler/audit.py) | 依靠原始路径和事件时刻复算；仅需 Python 标准库 |
| E935 | 中止与修复记录 | [../dsh-pulse-github/experiments/auto-sampler/PILOT.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/auto-sampler/PILOT.zh.md) | 数值异常和固定组初始化事件的处理 |
| E936 | 自绘面板采集器 | [../dsh-pulse-github/experiments/auto-sampler/windows.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/auto-sampler/windows.mjs) | 三策略轮换顺序、计时、模型回执与缩略图计数 |
| E937 | 等预算采集器 | [../dsh-pulse-github/experiments/auto-sampler/paired.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/auto-sampler/paired.py) | 场景生成、可行间隔、后半段替换和前缀检验 |
| E938 | 命令和边界测试 | [../dsh-pulse-github/test/automatic.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/test/automatic.test.js) | 暂停、卸载、切换、无图路线与错误响应 |
| E939 | 工作簿交接入口 | [../dsh-pulse-github/GUIDE.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/GUIDE.zh.md) | 选择来源、逐项勾选、120 秒复核与只读对账 |
| E940 | 本地工作簿解析 | [../dsh-pulse-github/native/SheetReview.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/native/SheetReview.cs) | 本机文件身份和哈希、三列纯文本及重排匹配 |
| E941 | 交接窗口 | [../dsh-pulse-github/native/DeliveryForm.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/native/DeliveryForm.cs) | 勾选、换表、超时、重名改存和中断 |
| E942 | Word 输出与回执 | [../dsh-pulse-github/native/Delivery.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/native/Delivery.cs) | 同目录无覆盖移动、文件身份与内容回读 |
| E943 | 隔离会话生命周期 | [../dsh-pulse-github/authoring/delivery-session.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/delivery-session.js) | 只返阶段和计数；命令不收路径、内容或批准 |
| E944 | 双应用实测 | [../dsh-pulse-github/results/local-handoff-61/office.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/local-handoff-61/office.json) | Excel 16.0 创建、Word 16.0 逐格核验、中断、改名与副本 |
| E945 | 原生验收夹具 | [../dsh-pulse-github/test/DeliveryCheck.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/test/DeliveryCheck.cs) | 自建文档，测试构建才有中断注入点 |
| E946 | 交接验证与限制 | [../dsh-pulse-github/experiments/local-handoff/README.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/local-handoff/README.md) | 重跑环境、无回执时的判断和适用范围 |
| E947 | 会话权限测试 | [../dsh-pulse-github/test/delivery-session.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/test/delivery-session.test.js) | 非本会话不能控制，停止和卸载关闭窗口 |
| E948 | 新版验收记录 | [../dsh-pulse-github/results/local-handoff-61/validation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/local-handoff-61/validation.json) | 程序包摘要、455 项回归、隔离挂载和恢复 |
| E949 | 应用原生事务 | [../dsh-pulse-github/authoring/business.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/business.js) | 业务方持久操作号、同库原子记账、取消、过期和持有代次 |
| E950 | 跨任务预算 | [../dsh-pulse-github/authoring/handoff-ledger.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/handoff-ledger.js) | 120 秒 64 次，同一对象版本最多两次；跨进程时间下限 |
| E951 | 事务异常验收 | [../dsh-pulse-github/test/business.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/test/business.test.js) | 子进程在写入后、提交前退出；重启、接管、回拨与累计额度 |
| E952 | 交接回执管理 | [../dsh-pulse-github/native/ReceiptHistory.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/native/ReceiptHistory.cs) | 当前用户加密导出、删除与恢复为历史，不继承权限 |
| E953 | 新订单和界面取消 | [../dsh-pulse-github/results/field-62/delivery.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/delivery.json) | 五列重排、附加列保护及移动前后各 12 次 UI 取消 |
| E954 | 语义与条件建议 | [../dsh-pulse-github/authoring/field.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/field.js) | 两次匹配、同一时钟区间、独立样例复核和多步候选 |
| E955 | 订单后果记录 | [../dsh-pulse-github/results/field-62/generalization.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/generalization.json) | 2 / 3 行训练、4 行验证、5 行新订单两步结果 |
| E956 | 语义图标对照 | [../dsh-pulse-github/results/field-62/edge.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/edge.json) | 受控 Edge 十类场景轮换，Playwright 角色定位对照 |
| E957 | 长遮挡与复现 | [../dsh-pulse-github/results/field-62/scene.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/scene.json) | 720 帧，4 次长遮挡和重复图标冲突 |
| E958 | 转写事件保护 | [../dsh-pulse-github/results/field-62/turn.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/turn.json) | 13 个本地转写事件分支，不含实麦 |
| E959 | 双麦方向判据 | [../dsh-pulse-github/authoring/sense/front-evidence.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/authoring/sense/front-evidence.js) | 正负时延与方向变化仅用作不确定性证据 |
| E960 | 同机独立进程校时 | [../dsh-pulse-github/results/field-62/clock.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/clock.json) | 60 次响应和五类异常，未认证第二台设备 |
| E961 | 等读数渲染回放 | [../dsh-pulse-github/results/field-62/page.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/page.json) | 512 个浏览器渲染帧，各策略 104 次读回 |
| E962 | 连续测量脚本 | [../dsh-pulse-github/experiments/field/soak.mjs](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/field/soak.mjs) | 已安装的 preview.11 CPU 基线；按经过时长留 8 / 24 / 72 小时检查点 |
| E963 | 跨项复算 | [../dsh-pulse-github/experiments/field/audit.py](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/field/audit.py) | 独立复算结果和逐段长测，不补造缺失值 |
| E964 | 验收说明 | [../dsh-pulse-github/experiments/field/README.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/field/README.md) | 操作范围、触发方式、依赖、待补环境与真实证据 |
| E965 | 版本验收 | [../dsh-pulse-github/results/field-62/validation.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/validation.json) | 三套回归、组件验证、真实宿主与隔离回退 |
| E966 | 长测时点快照 | [../dsh-pulse-github/results/field-62/soak-snapshot.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/results/field-62/soak-snapshot.json) | 归档截止时的累计计数，不代表已到达更长检查点 |

## 09　维护与变更记录

1. 每次推进先按编号查当前证据。B 表是交付范围，其他表是同一系统的不同视角，不能把各表行数相加计算完成率。
2. 有新的实现或实测时，更新对应行的状态、证据和下一步；保留旧测试范围、失败和未测项。新增指标时写清分母、对照、来源及日期。
3. Excel 首页可跳转到各页，状态列支持下拉与筛选；更新日志可记录阶段变化。若长期以本文为准，用[导出脚本](export_pulse_plan_62.py)重新生成 Excel 新副本。导出只创建新文件；已有工作簿中的手填记录不会自动同步，先归并再发布。

```powershell
python export_pulse_plan_62.py --out Pulse_实施进度总表_新副本.xlsx --results Pulse_专题数据_62.json
```

需要 Python 3 和 XlsxWriter 3.2.5。查阅两份成品无需 Python。

| 日期 | 版本 | 涉及编号 | 记录 | 证据编号 |
|---|---|---|---|---|
| 2026-12-20 | 03.1 | 全表 | 首次汇总。保留声音 16 项、模型研究分支及同预算短时读回基线；建设范围全部必做。 | E02 / E03 |
| 2026-12-20 | 04 | R01、B04、B14 | 完成两批自绘实测及计时诊断；precise 按需启用。 | E34–E36 |
| 2026-12-20 | 04 | R02、A01–A11 | 绑定设备、拒绝中断和旧包，补足尾音，历史片段单列。 | E37 |
| 2026-12-20 | 04 | R03、N22 | 训练与评价分离；逐类召回不足，保留原词表。 | E38–E39 |
| 2026-12-20 | 05 | R01、N07、N12 | 等预算复核前兆：旧流有益，新窗口两批无净增。 | E40–E44 |
| 2026-12-20 | 05 | R05、R06 | 主模型回退和首帧择优均保留为反例。 | E45–E47 |
| 2026-12-20 | 06 | B12、M04、M07 | 新增两秒窗口分镜、编号回看与单格核对。 | E48–E51 |
| 2026-12-20 | 06 | R01、R04、R05 | 及时读取与补回分开。记录主模型 3 处待机误读和采集成本。 | E52–E53 |
| 2026-12-20 | 07 | B12、M04、M07 | 原尺寸局部与应用声时序已按需接入。 | E54–E57 |
| 2026-12-20 | 07 | R02、R04、R05 | 裁剪边界、主模型小字读数、错位和跨进程干扰复验。 | E57–E59 |
| 2026-12-20 | 08 | B10、B12、M08 | 跨格历史轨迹及明确重选进入按需分镜。 | E60–E62 |
| 2026-12-20 | 08 | N23、R04 | 复核两批 64 段，保留逻辑替换反例和计算延迟。 | E63–E65 |
| 2026-12-20 | 09 | B12、M08 | 轨迹临时编号、采集完成时刻和历史状态查询已接入。 | E66–E67 |
| 2026-12-20 | 09 | B15、R07 | 独立预测与后帧核验。两批未过匀速基线门槛，保留遮挡失败。 | E68–E71 |
| 2026-12-20 | 10 | N18、S07、B15 | 同快照四分支与只读推演，N18 进入受控实验。 | E72–E75 |
| 2026-12-20 | 10 | M08、R07 | 分列拒绝、回执缺失与无效输入。未胜单系数对照。 | E76–E78 |
| 2026-12-20 | 11 | N18、S07、B15 | 响应简化为单时延；新增双路核验及离线交互回放。 | E79–E82 |
| 2026-12-20 | 11 | M08、R07 | 对照相同证据与更新规则，分列延迟、静默、冲突和错号。 | E83–E86 |
| 2026-12-20 | 12 | B06、M19、R05 | 正式只读复查入口，支持限时、撤销与未决交还。 | E87–E90 |
| 2026-12-20 | 12 | B15、N18、R07 | 比较五种策略与独立物理读取，保留精度和等待取舍。 | E91–E94 |
| 2026-12-21 | 13 | B15、N18、R07 | 复核四状态与同前缀，保留校准退化和未达门槛记录。 | E95–E98 |
| 2026-12-21 | 13 | B08、S10、R09 | 对账与九类故障注入，先验证来源和变更，再给结论。 | E99–E102 |
| 2026-12-21 | 14 | B15、N18、R07 | 以两种应用的已核实结果更新经验，保留换版与减权两项对照。 | E103–E105 |
| 2026-12-21 | 14 | B16、R09 | 核对错应用和晚到反馈，新增独立结果、概率对照与应用明细表。 | E106–E108 |
| 2026-12-21 | 15 | M16、B09、B17 | 受控网页与应用接口并入统一来源，按身份核对重排和停机。 | E109–E111 |
| 2026-12-21 | 15 | B16、N18、M20 | 独立对账和历史统计跨进程恢复，漂移时暂停估计。 | E112 |
| 2026-12-21 | 15 | A03、A08、M18 | 区分叠声、回声与竞争事件；逐类校准未过升级门槛。 | E113–E114 |
| 2026-12-21 | 15 | N05–N21、N24 | 新三项可选回放，独立多步预测和多组历史轨迹核验。 | E115–E123 |
| 2026-12-21 | 16 | B06、B16、B17 | 只读技能链与独立示范接入，配对 120 条，分步与整链分列。 | E124–E126 |
| 2026-12-21 | 16 | M16、M20、R09 | 三进程持久复用及旧版复核，网页异常交还，不继承现场授权。 | E127–E130 |
| 2026-12-21 | 17 | N02–N24、R06 | 逐项评估未替换的理由，以两批独立窗口和合成流验证调优。 | E131–E136 |
| 2026-12-21 | 17 | A08、B16、R09 | 补测 197 条公开声音，连接双库预填与中断恢复。 | E137–E147 |
| 2026-12-21 | 18 | B04、N08、N15 | 接入周期与事件双速选项；四种策略实采 96 次，另测同输入计算时间。 | E148–E154 |
| 2026-12-21 | 18 | A08、B11、B18 | 可选语音补检，新组 128 条；核对最终建议与全部 122 项回归。 | E155–E164 |
| 2026-12-21 | 19 | B04、N15、R06 | 自动采样接入，三条路径主试验 96 次、补充 48 次；事件校时仅供回放。 | E165–E175 |
| 2026-12-21 | 19 | A08、M11、B18 | 显式回放增局部语音区间，独立新组及历史复算，全套回归 126 项。 | E176–E185 |
| 2026-12-21 | 20 | B04、B14、M08 | 新增未知反馈格发现、动态确认和近期失效回退。主批 128 次，换位 40 次。 | E186–E197 |
| 2026-12-21 | 20 | A08、B11、B18 | 显式回放增加独立降噪结果及分歧状态。复核 224 条新录音和 132 项测试。 | E198–E206 |
| 2026-12-21 | 21 | B12、M04、M05 | 自动起点与原始纹理核对接入，48 段分镜逐帧复算，断点不续接。 | E207–E213 |
| 2026-12-21 | 21 | B08、M11、M20 | 448 条独立录音、历史策略建议、168 组模拟动作和 138 项回归。 | E214–E227 |
| 2026-12-21 | 22 | B05、B10、B12 | 连续选区、运动核对与应用实例对齐；四批 96 段和 64 次 Edge 复查。 | E228–E238 |
| 2026-12-21 | 22 | B11、B08、M20 | 独立语音活动、局部修边、15,360 轮策略复验，144 组临时双库及 143 项回归。 | E239–E251 |
| 2026-12-21 | 23 | B05、B07、B10 | 48 段连续观察、6 个短暂遮挡事件和 30 个派生反例，实时反馈与停止时刻分列。 | E252–E260 |
| 2026-12-21 | 23 | B11、B18、M20 | 224 条新声音、25,600 轮长短期模拟、150 项回归和旧版复算。 | E261–E270 |
| 2026-12-21 | 24 | B02、B05、B10 | 无控件纯视觉 32 个正式片段，分列不可辨身份，补充长时与八类重测。 | E271–E283 |
| 2026-12-21 | 24 | B08、A14、B18 | 临时画布 90 组、56 对模拟混合、153 项插件测试及上一版复算。 | E284–E291 |
| 2026-12-21 | 25 | B02、B04、B10 | 纯视觉多目标、运行时首次开销与录制窗口分段。 | E292–E298 |
| 2026-12-21 | 25 | B08、B12、B18 | 同窗复查、文字复核、隔离浏览器输入、158 项回归和第 24 版复算。 | E299–E308 |
| 2026-12-21 | 26 | B04、B10、M08 | 进程与传输、原生色形实现、四档实测及移动响应。 | E309–E317 |
| 2026-12-21 | 26 | B02、B07、B18 | 10 段负例、11 段补测、163 项回归及上版证据重放。 | E318–E324 |
| 2026-12-21 | 27 | B04、B10、M08 | 24 段配对调速、四种窗口尺寸、6 段异常与一分钟观察。 | E325–E336 |
| 2026-12-21 | 27 | B02、B08、B18 | 原生画布回读、自动档状态、终版补测、166 项插件回归与旧版复算。 | E337–E343 |
| 2026-12-22 | 28 | B02、B04、B10 | WGC 帧事件观察、短闪及时性、面板内存与 CPU 对照。 | E344–E351 |
| 2026-12-22 | 28 | B07、B08、B18 | 十轮回读、准备阶段撤销、独立操作、173 项回归和 27 版还原。 | E352–E360 |
| 2026-12-22 | 29 | B04、B10、M07 | 六组四路配对、600 次闪现、延迟分段和真实曝光复核。 | E361–E370 |
| 2026-12-22 | 29 | B02、B07、B18 | 同帧对照、480 组初筛、九窗补测、180 项回归和 28 版复算。 | E371–E379 |
| 2026-12-22 | 30 | B04、B08、M07 | 32 窗连续重绘对照，应用确认、CPU 与时延分列。 | E380–E389 |
| 2026-12-22 | 30 | B06、B07、B18 | 七组边界、16 窗二次确认、工作区规则回放、187 项回归与旧版还原。 | E390–E399 |
| 2026-12-22 | 31 | B02、B08、B10、M07 | 增加局部纹理和同帧条件，四路主测及独立应用确认。 | E400–E409 |
| 2026-12-22 | 31 | B06、B07、B18、M20 | 限时顺序、整窗触边、分开存储和回退，补测 9 窗，回归 194 项。 | E410–E419 |
| 2026-12-22 | 32 | B06、B10、M05 | 保存和复用示范图案，核查位移、双参照与通知成本。 | E420–E429 |
| 2026-12-22 | 32 | B07、B08、B18、M20 | 窗口切换、工作区隔离、过期重学、原生合成检查与独立复验。 | E430–E439 |
| 2026-12-22 | 33 | B06、B10、M07 | 加入可选色差、边缘与时序复查，比较两批应用回执。 | E440–E449 |
| 2026-12-22 | 33 | B07、B08、B18、M19 | 疑似恢复、边界、14 窗复验与旧版兼容。 | E450–E459 |
| 2026-12-22 | 34 | B04、B06、M19 | 自适应分流、两档预算和干扰回执，按任务取舍。 | E460–E469 |
| 2026-12-22 | 34 | B07、B08、B18、M20 | 连续疑似、长过渡、17 窗复验及 217 项回归。 | E470–E479 |
| 2026-12-22 | 35 | B04、B06、M19 | 按任务代价从历史选择参数，加入冻结策略与新窗口对照。 | E480–E489 |
| 2026-12-22 | 35 | B07、B08、B18、M20 | 独立复核 90 项代价、23 窗补测与 220 项回归。 | E490–E499 |
| 2026-12-22 | 36 | B04、B06、M19 | 用已核实历史按起始时钟选参，增加可信度门槛和三批对照。 | E500–E509 |
| 2026-12-22 | 36 | B07、B08、B18、M20 | 分解漏失和漂移，核对 77 窗、486 份时序估计与 229 项回归。 | E510–E519 |
| 2026-12-22 | 37 | B06、B10、B12、M05 | 有序前奏、备选终态和短遮挡；复查 38 条旧例。 | E520–E529 |
| 2026-12-22 | 37 | B07、B08、B18、M20 | 修正跨轮位置、加验首段两帧，复算 77 窗与 237 项回归。 | E530–E539 |
| 2026-12-22 | 38 | B10、B12、M05、N23 | 逐步移动、同窗记录佐证及独立新种子对照。 | E540–E549 |
| 2026-12-22 | 38 | B06、B07、B08、B18、M20 | 完整时间覆盖、来源撤销、错误复用和 249 项回归。 | E550–E559 |
| 2026-12-23 | 39 | B10、B12、M05、N23 | 同色多目标、合并撤框、遮挡恢复和同貌替身。 | E560–E569 |
| 2026-12-23 | 39 | B07、B18、M07 | 终版复验、丢帧、内存叠框、液态运动预测和 260 项回归。 | E570–E579 |
| 2026-12-23 | 40 | B06、B10、B12、M05、N23 | 工作区视图、多尺度旋转、异位重现和相似替换。 | E580–E589 |
| 2026-12-23 | 40 | B07、B18、M07、M20 | 位置竞争与校准顺序、跨版本恢复、硬件与 267 项回归。 | E590–E599 |
| 2026-12-23 | 41 | B10、B12、M05、N23 | 分组、同位争用、部分遮挡与同帧关系。 | E600–E609 |
| 2026-12-23 | 41 | B07、B18、M07、M20 | 复核状态与错接、单组到期、批量回读、273 项回归。 | E610–E619 |
| 2026-12-23 | 42 | B03、B07、B10、B12、M07、M19 | 连续靠近、进出区域、停留、短遮挡暂停和 146 窗分批核验。 | E620–E631 |
| 2026-12-23 | 42 | B14、B15、B18、N09–N24 | 复核原有 11 项实验；N24 仅实验转部分实现，285 项回归通过。 | E632–E642 |
| 2026-12-23 | 43 | B06、B07、B08、B16、B17 | Office 临时副本、两步恢复、技能重用和独立回执。 | E643–E652 |
| 2026-12-23 | 43 | B03、B04、B12、B18 | 匀帧选项、预热生命周期、36 对核验及 289 项回归。 | E653–E661 |
| 2026-12-23 | 44 | B06、B07、B08、B16、B17 | 受理边界、改口、迟到回执、三步恢复与分块布局。 | E662–E673 |
| 2026-12-23 | 44 | A03、A16、B04、B18 | 视觉按需模板、36 对首响、离线语音压力与 296 项回归。 | E674–E682 |
| 2026-12-23 | 45 | B06、B07、B08、B16、M20 | 独立库存业务、三进程退出、持有者代次、故障接管与中间快照推断。 | E683–E695 |
| 2026-12-23 | 45 | A03、A16、B03、B04、B11、B18 | 两轮冷启动比较、离线中文插话、旧版本兼容和 303 项回归。 | E696–E705 |
| 2026-12-23 | 46 | B03、B06、B07、B08、B16、M20 | HTTP 断线、服务先登记、双保留期、连续八步和未知列选择。 | E706–E720 |
| 2026-12-23 | 46 | A03、A16、B04、B11、B18 | 无预热时钟、短块回声、复杂声场反例与 308 项回归。 | E721–E729 |
| 2026-12-23 | 47 | B03、B06、B07、B08、B16、B17、M16、M20、N18 | Office 无回执、成对同值归属、条件图、选择失效和跨应用重读。 | E730–E746 |
| 2026-12-23 | 47 | A03、A16、B04、B11、B18、M14 | 原生双帧冷启、长回声与旁路口令、独立时序审计和 318 项插件回归。 | E747–E758 |
| 2026-12-23 | 48 | B18、R10 | 明确 18 项进度，诊断与完整内部预览独立装包、锁定依赖、复测和权利清点。 | E759–E770 |
| 2026-12-23 | 48 | B03、B07、B08、B16、M20 | 旧进程迟到写入、内容版本、接管代次和选择失效配对试验。 | E771–E779 |
| 2026-12-23 | 49 | B03、B05、B07、B08、B16 | 新增 /pulse verify，双读应用、独立操作流水和受控网页。短期采纳与取消均可复核。 | E780–E790 |
| 2026-12-23 | 49 | B17、B18、M16、M20、R10 | 公开预览，Office 副本与安装附件核验，326 项回归。 | E791–E798 |
| 2026-12-23 | 50 | B13、B18、R10 | 共用程序与商业许可、研究分支、权重、实验分卷和原始记录还原。 | E799–E805、E816–E819 |
| 2026-12-23 | 50 | B03、B07、B08、B17、R09 | 同轮双读、失效与释放，两组真实应用副本对照及独立审计。 | E806–E815 |
| 2026-12-23 | 51 | B03、B05、B07、B08、B16、M17、M20 | 跨进程 HTTP 核验、重启断线、代次和请求顺序对照。 | E825–E838 |
| 2026-12-23 | 51 | B18、R10 | 统一 Pulse 名称与公开安装包，345 项回归，历史链接继续可用。 | E820–E824、E839 |
| 2026-12-23 | 52 | B05、B07、B10、B12、M18、R04 | 同窗核对、替身与撤框、正式 48 窗和另外四个纯视觉完整对照。 | E840–E852 |
| 2026-12-23 | 52 | A03、A16、B11、B18、M14、R08 | 双麦前向证据、合成叠声、旁路相减研究、管道模拟与安装验证。 | E853–E866 |
| 2026-12-24 | 53 | B03、B08、B18、R09 | 独立进程顺序核验、服务重启、旧回执、缓存与来源断开复核。 | E867–E870 |
| 2026-12-24 | 54 | B07、B18、R09 | 来源撤销后的脱敏终态统计、preview.6 回归与第54版发布。 | E871–E873 |
| 2026-12-24 | 55 | B03、B07、B08、B16、B18、R09、R10 | 跨轮校时、八类中断与两版各 108 条复验；preview.8 解压回归 370/370。 | E874–E882 |
| 2026-12-24 | 56 开发稿 | B03、B05、B07、B08、B11、B16–B18 | 四轮动态网页与 Office 交接、进程恢复、40 组转写回放、开发树与候选各 413 项回归。 | E883–E894 |
| 2026-12-24 | 57 开发稿 | B07、B08、B17、B18、R09、R10 | 保存后、见证前退出 16 次，无恢复重发；文档换号保护、两套布局、422 项回归。 | E895–E903 |
| 2026-12-24 | 58 开发稿 | B07、B08、B17、B18、R09、R10 | 控制器与回执服务双退出、持久结果及别名保护；16 个样本无重发，整包回归 433 项。 | E904–E911 |
| 2026-12-24 | 59 开发稿 | B04、B13–B15、B18、N09–N14、N16、N17、N20、N21 | 13 条实时路线、26 组面板、48 组固定预算对照、独立宿主与候选回归。 | E912–E922 |
| 2026-12-24 | 60 开发稿 | B04、B13、B18、R06、R10 | 两种自动采样、两批各 96 组对照、两轮各 14 次面板。独立复验未重复优势，保留显式选择。 | E923–E938 |
| 2026-12-24 | 61 | B07、B08、B17、B18、R09、R10 | 工作簿交接窗口、逐项选择、原件核对、移动前后两种中断，Windows preview.11。 | E939–E948 |
| 2026-12-24 | 62 | B03、B05、B07–B08、B10–B11、B13、B15–B18 | 20 项逐条核验；事务原子提交、回执管理、语音打断、场景和路径实测。真人、异机、业务方与长期验收另列。 | E949–E966 |
