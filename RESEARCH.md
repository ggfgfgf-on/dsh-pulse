# Pulse 研究资料和模型

[浏览研究分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research) · [第 50 版数据卷](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.54) · [安装 Pulse](README.md) · [商业授权](COMMERCIAL.md)

[第 61 版白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.65/pulse-hybrid/REALTIME_AUTOMATION_PLAN_61.zh.md) · [可复核研究包](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.65) · [新版交接测试](experiments/local-handoff/README.md)

[第 55 版白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/pulse-hybrid/WHITEPAPER-v0.59.zh.md) · [跨轮校时与失败原因实测](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/pulse-ui-lab/verify-boundaries) · [第 55 版研究归档](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.59)

[第 52 版白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/pulse-hybrid/WHITEPAPER-v0.56.zh.md) · [同窗与方向实测](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/pulse-ui-lab/source-continuity) · [第 52 版附件](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.56)

[第 51 版白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/pulse-hybrid/WHITEPAPER-v0.55.zh.md) · [响应顺序实测与失败记录](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/pulse-ui-lab/causal-reads) · [当期报告与复盘](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.55)

**Pulse 插件允许个人和组织内部办公免费使用。** 独立发布的研究分支、档案、数据卷和独立模型包适用各自随附条款，不因[插件许可](LICENSE)调整而自动改授。研究分支目前的[来源与许可说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/ATTRIBUTION.md)对商业使用另有限制。使用第三方材料还须遵守其各自许可。

| 位置 | 能找到什么 |
|---|---|
| [主分支示范](experiments/README.md) | 两套内置参数、训练脚本、自绘夹具与可直接运行的复现命令。 |
| [research 分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research) | 4,570 份 Git 研究条目，含源文件、报告、检查点、失败记录及图表，另附清单、授权说明和还原程序。 |
| [研究 Release](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.54) | 10 组、27 个数据卷，核验后还原 2,444 份训练数据、缓存、原始日志、回放、历史包和表格。 |
| [外部依赖和不分发项](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/EXTERNAL.json) | 上游语料与模型、第三方场景背景、可重建二进制和本机配置，共 11 项。 |

## 研究参数

[685 条模型条目](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/MODELS.json)包括 628 种不同的文件摘要，含不同种子、轮次、失败候选和副本。四份独立的研究运行权重可直接查看或下载：

- [dual1.f32](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/dsh-pulse/authoring/sense/dual1.f32)
- [dual2.f32](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/dsh-pulse/authoring/sense/dual2.f32)
- [clock.f32](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/dsh-pulse/authoring/sense/clock.f32)
- [voice-head.npz](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/dsh-pulse/authoring/sense/voice-head.npz)

## 如何核对

```sh
git clone --branch research --single-branch --depth 1 https://github.com/ggfgfgf-on/dsh-pulse.git pulse-studies
cd pulse-studies
python -I -B restore.py
python -m pip install zstandard==0.25.0
python -I -B restore.py all
python -I -B restore.py all --local
```

第一条 Python 命令只校验分支已有的研究文件。下载全部归档约 789 MB。需要 Python 3.11+、支持硬链接的磁盘和足够空间。可把 `all` 换成 `features`、`history`、`lab-logs` 等组名按需恢复。详见[研究分支说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/README.md)。

## 公开和使用条件

清点以该研究快照为准：7,025 份项目材料，提供 7,014 份，另列 11 项来源和重建提示。没有把 Git 历史、安装缓存、个人环境或未取得分发依据的原始第三方录音当作项目作品。两份历史说明去除了本机路径或会话标识。早期文件中的“仅内部”等说明只反映当时状态。实际复跑需要匹配各期应用版本、宿主、硬件与外部依赖。

[第三方来源及许可](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/ATTRIBUTION.md) · [2,163 个 FSD50K 编号及署名](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/FSD50K-CREDITS.json)。部分语料另有非商用等使用条件，Pulse 的商业许可不会覆盖这些独立权利。
