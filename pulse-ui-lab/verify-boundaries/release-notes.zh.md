第 55 版｜跨轮核验、来源中断和恢复建议。适用于 [Pulse for Windows preview.8](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.8)，白皮书 v0.59。

一次操作现在显示「已就绪」，能否沿用上一轮证据？旧版在采用和比对两处合计 8 次向前跳时后继续处理；新版均在下一轮首读时停止。1 ms 偏移对照 4/4 通过。

- 同机隔离测试：两版各 108 条，共 216 条、656 次实际查询。新版 28 次完成核验，80 次中断（76 次可查原因及阶段，4 次主动停止后清空）。核验中断不等于原业务失败。
- 完整程序解压回归 370/370，其中核验专项 42/42。隔离 DSH 宿主 16 项检查、20 次调用。
- 18 项交付能力：6 项限定实测、4 项已接入、8 项部分实现。外部服务真实性、物理跨机时钟、真实应用执行与接管仍待验收。

下载 `Pulse-55-Reports.zip` 及 `Pulse-55-Reports.sha256`。校验后解压，打开 `pulse-hybrid/Pulse_连续核验_55.html` 可直接按场景与种子复盘，`Pulse_重点表速览_55.html` 提供 130 张离线表。使用 Python 3.10+ 在解压根目录运行 `python -I -B pulse-ui-lab/verify-boundaries/verify.py` 复核归档和逐例审计。

[白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-hybrid/WHITEPAPER-v0.59.zh.md) · [实施进度](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-hybrid/Pulse_实施总计划_55.zh.md) · [试验报告](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/pulse-ui-lab/verify-boundaries/REPORT-v0.59.zh.md) · [历史研究包](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.58)。

版权所有。个人非商业使用免费；商业使用须事先取得权利人书面许可。所有用户使用同一套 Pulse 程序。 第三方资料按其各自许可。
