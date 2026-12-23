# Pulse for Windows · v0.3.0-preview.5

[下载 Windows x64 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-preview.5/dsh-pulse-0.3.0-preview.5-windows-x64.zip) · [核验说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/VERIFY.zh.md) · [研究分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research)

个人非商业使用免费；企业内部使用、个人接单及其他商业用途须事先取得权利人的书面许可。所有用户使用同一个程序。详见[许可](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/LICENSE)和[商业授权说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/COMMERCIAL.md)。

## 本次更新

- 完整解压 ZIP。在兼容 DSH 的插件管理器中添加包含 `package.json` 的目录，输入 `/pulse` 打开面板。
- `/pulse listen sources` 列出支持同窗记录的来源。多对象 `follow scene` 可选 `records=来源名`；记录暂缺时撤框并中断计时，更换实例、容器或来源时结束本轮。普通视觉不能区分外观完全相同的替身。
- 标定双麦可选 `/pulse listen mic pair=100 front=20`，为整段音频追加前向线索。它不能确认说话人，同向干扰会误判，重叠发言可能漏掉目标。不会据此触发停止。
- 修正零方向读数的 JSON 兼容性。无需设备的示范：`node experiments/sources.mjs`。[使用示例与适配器约定](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.5/SOURCES.zh.md)。

Windows x64，Node.js 22+、.NET Framework 4.8 和兼容 DSH，复杂视觉跟踪另需 Python、NumPy 与 OpenCV。解压后验证 357 项回归、13 项宿主检查和 20 组历史诊断。

SHA-256: `3415e4fa36083df884978c397a52e0e51e08022dd3e115632547de7003c31dc9`
