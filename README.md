# Pulse Research｜v1.0 正式版

**2027-01-01 · 软件基线 [0.3.4 正式包](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.4) · 研究标签 `research-v1.0`**

[白皮书 PDF](v1.0/Pulse-Whitepaper-v1.0.zh.pdf) · [Markdown 原文](v1.0/Pulse-Whitepaper-v1.0.zh.md) · [实验报告](v1.0/Pulse-Experiments-v1.0.zh.md) · [完整研究包](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v1.0/Pulse-Research-v1.0.zip) · [SHA-256](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v1.0/SHA256SUMS.txt)

本版按 20 项原始目标逐条列出已有证据和缺口，分列文字、视觉、声音的七种组合。报告给出长按与投递的对照、回执冲突和页面隔离的实测，同时保留早期跟踪失败与采样负结果。

- [第 63–87 版与软件提交时间线](v1.0/HISTORY.zh.md) · [数据字典及来源](v1.0/PROVENANCE.zh.md) · [复核说明](v1.0/README.md)
- 在分支根目录执行 `python -I -B v1.0/verify.py`，即可离线校验新版文件并重新计分。可选的九组 Edge 复测需要独立的 0.3.4 程序包。
- 本分支沿用[研究许可](LICENSE)。[安装软件与插件许可](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/LICENSE)另列。

旧数据卷按原 `INDEX.json` 和 `restore.py` 单独复核。本版新增资料位于 `v1.0`，不计入旧索引的 4,570 项。

## 历史资料 · 第 62 版 · 2026-12-24

[白皮书 v0.66](pulse-hybrid/REALTIME_AUTOMATION_PLAN_62.zh.md) · [20 项验收](pulse-hybrid/Pulse_实施总计划_62.zh.md) · [151 张工作表](pulse-hybrid/Pulse_实施进度总表_62.xlsx) · [多模态边界](pulse-hybrid/MULTIMODAL_CHECKPOINTS_62.zh.md) · [新增证据](pulse-ui-lab/field-62/README.md)

工作簿交接支持附加列和加密历史管理。受控测试在文件移动前后各 12 次中断；独立进程测试业务账本、接管与跨任务预算。新增场景跟踪、插话门槛、角色定位和只读路径建议。开放式业务系统、真人语音、异机和长期端点仍需实测。

[Windows preview.12](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.12) · [第 62 版研究 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.66/Pulse-62-Reports.zip) · [校验值](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.66/Pulse-62-Reports.sha256) · [程序快照](https://github.com/ggfgfgf-on/dsh-pulse/tree/ecabbed215ef6a9e7b76afe456d974038263f645)

下载研究 ZIP，打开“Pulse_现场验收_62.html”可按能力和优先级筛选，并加载本机连续测量日志。在 `Pulse-62` 目录使用 `python -I -B verify.py` 离线复验。归档中的 preview.11 CPU 基线只截取前 45 分钟。

## 历史资料 · 第 61 版 · 2026-12-24

[白皮书 v0.65](pulse-hybrid/REALTIME_AUTOMATION_PLAN_61.zh.md) · [实施计划](pulse-hybrid/Pulse_实施总计划_61.zh.md) · [进度 Excel（148 张表）](pulse-hybrid/Pulse_实施进度总表_61.xlsx) · [多模态边界](pulse-hybrid/MULTIMODAL_CHECKPOINTS_61.zh.md) · [版本验收](pulse-ui-lab/local-handoff/README.md)

**本机交接如何确认保存结果？** 两份 Excel 表按编号和实例匹配，原生窗口逐项勾选，只向一份新 Word 交接单写入所选差异。发布前断点没有目标文件，发布后断点保留未确认。改名原件能通过核验，同内容副本不能。使用 [Windows preview.11](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.11) 的 `/pulse handoff`，可用 [原表](pulse-ui-lab/local-handoff/original.xlsx) 和 [新表](pulse-ui-lab/local-handoff/new.xlsx) 练习。

[研究 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.65/Pulse-61-Reports.zip) · [SHA-256](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.65/Pulse-61-Reports.sha256) · [对应程序](https://github.com/ggfgfgf-on/dsh-pulse/tree/74e3062c7c7c735184793e01ccbaea9df9191255)

压缩包根目录运行 `python -I -B verify.py` 可离线复算，无需 Office、GPU 或 DSH。附带第 60 版采样复盘，自动调度实际工作但未稳定改善命中率。限定测试范围与后续验收见白皮书 §2.2、§3.2.40、§3.3.17。

## 历史资料 · 第 55 版 · 2026-12-24

[白皮书 v0.59](pulse-hybrid/WHITEPAPER-v0.59.zh.md) · [实施总计划](pulse-hybrid/Pulse_实施总计划_55.zh.md) · [多模态检查](pulse-hybrid/MULTIMODAL_CHECKPOINTS_55.zh.md) · [专项报告](pulse-ui-lab/verify-boundaries/REPORT-v0.59.zh.md) · [Windows 程序](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.8)

**同一操作两次都显示就绪，时钟对不上时还能采用吗？** 旧版在 8 个跨轮跳时样本中继续采用或比对。preview.8 在 8 个样本中全部停止；4 次小偏移对照仍通过。新版 108 条受控记录里，28 次完成核验，80 次中断。核验中断不表示业务失败。

[下载研究 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.59/Pulse-55-Reports.zip) · [SHA-256](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.59/Pulse-55-Reports.sha256) · [Excel 总表](pulse-hybrid/Pulse_实施进度总表_55.xlsx) · [场景复盘源码](pulse-hybrid/Pulse_连续核验_55.html) · [审计摘要](pulse-ui-lab/verify-boundaries/b08-audit.json)

解压后先打开 `pulse-hybrid/Pulse_连续核验_55.html`，再看 130 张表的 `Pulse_重点表速览_55.html` 或 Excel 第 127–129 页。用 `python -I -B pulse-ui-lab/verify-boundaries/audit.py` 可复算两版 216 条记录。安装包专项 42/42，完整回归 370/370，隔离宿主 16 项检查、20 次调用。同机 IPC 和自建 SQLite 不能代替真实设备校时、独立业务流水与真人交接。

在完整研究 ZIP 的 `Pulse-55` 目录运行 `python -I -B pulse-ui-lab/verify-boundaries/verify.py`，按清单核对每个条目及内嵌的 preview.8 程序。已解压的主程序源码位于 `dsh-pulse-github`，保留历史包的原始摘要。源码分支不含 163 MB 的完整离线 HTML，需从本次研究附件取得；重建全表还需第 52 版速览文件、模板、Python 及 XlsxWriter 3.2.5。

历史：[第 52 版同窗与声音](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.56) · [第 53 版顺序与重启](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.57) · [第 54 版脱敏终态](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.58) · [研究卷索引](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/VOLUMES.md) · [模型](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/MODELS.json) · [数据归属](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/ATTRIBUTION.md)。

版权所有。个人非商业使用免费；商业使用须事先取得权利人书面许可。所有用户使用同一套 Pulse 程序。 第三方材料按各自的许可及署名条件使用。
