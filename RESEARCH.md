# Pulse 研究资料和模型

## 研究正式版 v1.0 · 软件 0.3.4

[阅读白皮书](WHITEPAPER.zh.md) · [PDF 版](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v1.0/Pulse-Whitepaper-v1.0.zh.pdf) · [实验报告](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v1.0/Pulse-Experiments-v1.0.zh.md) · [研究包](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v1.0/Pulse-Research-v1.0.zip) · [SHA-256](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v1.0/SHA256SUMS.txt) · [研究发布页](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v1.0)

新版保留 20 个原始目标、7 种输入组合与各自验证边界。第 63–87 版以[阶段对照](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/HISTORY.zh.md)收录，覆盖故障注入、跟踪反例、表格、分镜和发布核验。第 86 版只据候选包与使用说明整理。白皮书与软件独立编号，不替换既有安装包。

解压研究 ZIP 后，在 `Pulse-Research-v1.0` 目录运行 `python -I -B verify.py`，无需下载历史数据卷。可选 `--source` 指向0.3.4 正式版原始解压目录，逐项核对 552 个公开源码条目。详见[复核说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/README.md)及[来源说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/PROVENANCE.zh.md)。

**后续软件对照。** [0.3.5 跟踪与分镜复测](RELEASES.zh.md#035-实测与边界)与 [0.4.0 多路重获](RELEASES.zh.md#040-实测与边界)单列，白皮书仍以 0.3.4 为软件基线。参见[冻结视觉编码器候选排序](MODELS.zh.md#040-跟踪与现有模型)、[0.5.0 实例度量和独立检查](MODELS.zh.md#050-实例外观编码器)、[0.6.0 真实照片核验](MODELS.zh.md#060-独立验证器)及[0.6.0 算法复跑说明](VERIFY.zh.md#060-跟随复跑)。 新增[0.7.0 协作观察对照](RELEASES.zh.md#070-实测与边界)和[固定选择回放](VERIFY.zh.md#070-协作复跑)。

[0.8.0 实测](RELEASES.zh.md#080-实测与边界)复核原有连续执行和按证据读回的能力，另列网站与独立游戏窗口的测量范围。

## 旧版资料与数据卷

[第 62 版白皮书和实验包](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.66) 对应 preview.12。以下旧快照保留原有版本、范围与许可。

[浏览研究分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research) · [第 50 版数据卷](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.54) · [安装 Pulse](README.md) · [商业授权](COMMERCIAL.md)

[第 61 版白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.65/pulse-hybrid/REALTIME_AUTOMATION_PLAN_61.zh.md) · [可复核研究包](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.65) · [新版交接测试](experiments/local-handoff/README.md)

[第 55 版白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/pulse-hybrid/WHITEPAPER-v0.59.zh.md) · [跨轮校时与失败原因实测](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/pulse-ui-lab/verify-boundaries) · [第 55 版研究归档](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.59)

[第 52 版白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/pulse-hybrid/WHITEPAPER-v0.56.zh.md) · [同窗与方向实测](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/pulse-ui-lab/source-continuity) · [第 52 版附件](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.56)

[第 51 版白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/pulse-hybrid/WHITEPAPER-v0.55.zh.md) · [响应顺序实测与失败记录](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/pulse-ui-lab/causal-reads) · [当期报告与复盘](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.55)

**Pulse 插件允许个人和组织内部办公免费使用。** 独立发布的研究分支、档案、数据卷和独立模型包适用各自随附条款，不因[插件许可](LICENSE)调整而自动改授。研究分支目前的[来源与许可说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/ATTRIBUTION.md)对商业使用另有限制。使用第三方材料还须遵守其各自许可。

| 位置 | 能找到什么 |
|---|---|
| [主分支示范](experiments/README.md) | 两套内置参数、训练脚本、自绘夹具与可直接运行的复现命令。 |
| [research 分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research) | 旧 INDEX.json 收录 4,570 份 Git 研究条目，含源文件、报告、检查点、失败记录及图表，另附清单、授权说明和还原程序。 |
| [研究 Release](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.54) | 10 组、27 个数据卷，核验后还原 2,444 份训练数据、缓存、原始日志、回放、历史包和表格。 |
| [外部依赖和不分发项](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/EXTERNAL.json) | 上游语料与模型、第三方场景背景、可重建二进制和本机配置，共 11 项。 |

## 研究参数

[685 条模型条目](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/MODELS.json)包括 628 种不同的文件摘要，含不同种子、轮次、失败候选和副本。四份独立的研究运行权重可直接查看或下载：

- [dual1.f32](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/dsh-pulse/authoring/sense/dual1.f32)
- [dual2.f32](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/dsh-pulse/authoring/sense/dual2.f32)
- [clock.f32](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/dsh-pulse/authoring/sense/clock.f32)
- [voice-head.npz](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/dsh-pulse/authoring/sense/voice-head.npz)

## 如何核对历史数据卷

```sh
git clone --branch research --single-branch --depth 1 https://github.com/ggfgfgf-on/dsh-pulse.git pulse-studies
cd pulse-studies
python -I -B restore.py
python -m pip install zstandard==0.25.0
python -I -B restore.py all
python -I -B restore.py all --local
```

第一条 Python 命令只校验旧 INDEX.json 收录的研究文件。下载旧版全部数据卷约 789 MB。需要 Python 3.11+、支持硬链接的磁盘和足够空间。可把 `all` 换成 `features`、`history`、`lab-logs` 等组名按需恢复。详见[研究分支说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/README.md)。

## 公开和使用条件

清点以第 50 版数据卷快照为准：7,025 份项目材料，提供 7,014 份，另列 11 项来源和重建提示。没有把 Git 历史、安装缓存、个人环境或未取得分发依据的原始第三方录音当作项目作品。两份历史说明去除了本机路径或会话标识。早期文件中的“仅内部”等说明只反映当时状态。实际复跑需要匹配各期应用版本、宿主、硬件与外部依赖。

[第三方来源及许可](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/ATTRIBUTION.md) · [2,163 个 FSD50K 编号及署名](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/FSD50K-CREDITS.json)。部分语料另有非商用等使用条件，Pulse 的商业许可不会覆盖这些独立权利。
