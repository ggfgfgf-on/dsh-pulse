# 仓库里有哪些模型和实验？

这里可以复算两套小型参数和一份自绘画面的数值记录。它们用于观察时机和读回，不负责确认操作成功。

在项目根目录使用 Node.js 22 或以上运行，不启动桌面、Office、模型 API 或音频设备：

```sh
node experiments/reproduce.mjs
```

需要结构化结果时加 `--json`。重建的两套参数与打包值逐项比对；任何一项不符都会以非零状态结束。指纹标识本次输出，不承诺浮点结果跨平台逐字节相同。

| 材料 | 来源与用途 |
|---|---|
| [预读参数](../sensor-model.json) | [合成分片与训练](../test/train-sensor.js)；标准与偏移输入各 2,000 条，比较不开启、提前、规则和参数策略。 |
| [采样参数](../servo-model.json) | [合成时序与训练](../test/run-servo.js)；标准、偏移、无前兆三种条件各 96 段。 |
| [自绘事件夹具](../results/canvas-v3/events.json) | [判分程序](../visual/score.js)复核位置、运动和安全停止。只提供生成的数值记录。 |
| [历史等待建议](../authoring/policy-fit.json)、[场景条件](../authoring/context-policy.json) | 自绘实验导出的策略表；当前命令不重新训练这两张表。 |
| [回归测试](../test/verification.test.js) | 合成受信适配器，验证回执、版本、时效和中断；运行方式见[首页](../README.md)。 |

本目录和普通程序不含历史研究档案，也不内置 `dual1.f32`、`dual2.f32`、`clock.f32`、`voice-head.npz`。公开测试针对本仓库版本；研究版能力不能据此推断。

个人和组织内部办公免费。符合[使用许可](../LICENSE)第三条的非商业社区项目可以免费复用源码；商业集成及超出许可范围的复用或再分发须事先取得书面授权，见[示例与署名模板](../COMMERCIAL.md)。独立发布的[研究分支及数据卷](../RESEARCH.md)适用各自条款。

## 核对远端顺序

从项目根目录运行下面的示范。需要包内运行依赖，用源码时先按[安装说明](../README.md)还原依赖。演练只在内存构造数据，不联网、不打开窗口或操作应用。

```sh
node experiments/ordered.mjs
```

`current` 三次响应齐全；`old` 返回首次读数时的标识；`restart` 中途换服务代次；`unsupported` 未提供顺序检查能力。最后一项必须在读取前拒绝。每行 `OK` 表示断言符合预期，不代表执行过真实业务。真实跨进程试验见[研究分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/pulse-ui-lab/causal-reads)。

## 同一外观和两个录音方向

在插件目录执行 `node experiments/sources.mjs`。无需真实窗口或录音。第一次记录匹配，第二次外观未变但实例代次增加，观察应终止。双声道模拟分别给出前向、侧向和复制单声道，均不确认说话人或触发动作。参见[适用范围](../SOURCES.zh.md)。

## 未发布开发版：五阶段验收

从源码目录执行。所有窗口试验只操作程序新建的子窗口和临时表格；不要把个人文档、实际账户、凭据或用户录音当测试输入。结果记录在源码树的 `results/staged-dev/validation.json`，不随安装包发布。

| 复算命令 | 测量内容 | 不覆盖 |
|---|---|---|
| `npm run test:office-fixture` | Windows Excel、Word 均关闭后才可启动。使用系统 .NET Framework 和 Python 3.12，仅在新建的临时目录生成两个 6×6 非宏副本、写前意图和试验账本。保存重开并与 OOXML 核对；派发前中断一次，保存后中断三次，另测无回执和错配凭据。 | 试验 SQLite 账本不是 Office 原生业务回执，不处理任意文档。 |
| `npm run test:windows-fields` | 两个自建 Windows 窗体，控制标识、同值跳过、跳过字段变化、错误序号、来源重用和中途撤销。 | 驱动级测试，不替代人工确认界面体验或第三方应用测试。 |
| `npm run test:batch-clocks` | 同机线程分别使用不同时间原点，测试批次校时、重复序号和突然跳时。 | 没有测物理设备漂移。 |
| `npm run bench:predict`、`npm run bench:predict:holdout` | 16 格合成亮度流，对照固定 80 ms。在第二组更换周期、脉宽和相位并加入唤醒抖动。`lossCases` 按周期和脉宽合计，不代表每个随机相位都无损。 | 不代表实际窗口或业务操作时延；未更换默认策略。 |
| `npm run verify:package` | 需要本地 `v0.3.0-preview.12` 标签、npm 离线缓存和 tar。临时目录分别解包旧源码与候选 npm 包（另拷贝锁文件），离线安装、交换目录、运行候选测试、回退并重新导入。 | 不激活 DSH 个人配置，不是独立机器或正式升级器验收。 |

## 实时模型候选

[实时使用](../MODELS.zh.md) · [自绘面板、故障与同预算对照](live-models/README.md)。下面的离线回放仅作为旧算法参照，不负责实时节拍。

## 离线研究路线

`python -I -B experiments/research/replay.py` 从同级研究目录加载 [校验清单](research/models.lock.json) 明确列出的源码和权重。缺文件或 SHA-256 不符即停止；普通插件不会加载这些模型。需本地 Python、NumPy、PyTorch 和匹配的研究资料。可用 `--root` 指定 `pulse-*` 的上一级目录；`--family` 可选 `temporal`、`sync`、`gate`、`value`、`vision`、`world`、`filter`、`hybrid`。

- 固定种子 17，合成 64 个观测时刻，每隔 16 ms 一个。每条路线只选 13 个时刻，相邻间隔 2–8 格。翻转后半段输入后，核对前半段至首次选中后半段之前的决策一致。输出只含路线和预算，不输出像素。
- N09 的 LTC/CfC、N10 的 GDN、N11 的 GRU/LSTM/Transformer、N12 的 Sync Dual2、N13 的 Gate、N14 的 Value、N16 的视觉相位头、N17 的 World、N20 神经滤波和 N21 混合滤波共 13 条路线。视觉相位模型只从已读前缀估算速度，无法判断时均匀采样。
- 支持 `--input` 传本地产生的非敏感数值 JSON：64 项数组，每项只允许 `rgb`（32×48×3 字节）、可选 `token`（10 维）、`audio`（8 维，均为 0–1 特征）、`workMs`（0–40）。不直接读麦克风或桌面。
- 本组检查只证明固定输入下参数能加载、推理、遵守时序预算，不能证明比基线更好，也不代表这些模型已接入实时界面或重跑了完整历史试验。
