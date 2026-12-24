# 本机工作簿交接｜第 61 版

[程序与完整说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/74e3062c7c7c735184793e01ccbaea9df9191255/GUIDE.zh.md) · [测试方法](https://github.com/ggfgfgf-on/dsh-pulse/blob/74e3062c7c7c735184793e01ccbaea9df9191255/experiments/local-handoff/README.md) · [真实 Office 记录](office.json) · [完整包验收](validation.json) · [白皮书](../../pulse-hybrid/REALTIME_AUTOMATION_PLAN_61.zh.md)

`/pulse handoff` 比较 [原表](original.xlsx) 与 [新表](new.xlsx)，应看到 K2 和 K4 的差异。勾选 K2 并另存，生成的一行明细包含编号、实例、原内容和新内容。两份工作簿为独立生成的示例，不含个人信息。交接不需要 Excel 或 Word 进程。

验证覆盖受控的 Excel 和 Word 16.0、重排、同内容换件、取消、冲突、复核到期和保存前后进程退出，未覆盖共享卷和业务方签收。受控样例中的隐式审批只在测试编译生效。

[Windows 包](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.11) · [研究包](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.65)。解压研究包进入 `Pulse-61` 目录执行 `python -I -B verify.py` 核对程序、进度表和采样实验。
