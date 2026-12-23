# Pulse for Windows · v0.3.0-preview.4

[下载 Windows x64 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-preview.4/dsh-pulse-0.3.0-preview.4-windows-x64.zip) · [核验说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.4/VERIFY.zh.md) · [研究分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research)

个人非商业使用免费；企业内部使用、个人接单及其他商业用途须事先取得权利人的书面许可。所有用户使用同一个程序。详见[许可](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.4/LICENSE)和[商业授权说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.4/COMMERCIAL.md)。

## 本次更新

- 中英文插件名称统一为 Pulse。完整解压 ZIP，在 DSH 的插件管理器中添加包含 `package.json` 的目录。输入 `/pulse` 打开面板。
- `/pulse verify api 来源名 ordered` 要求每次读回有与本轮对应的顺序证据；适配器不支持时在读记录前停止。把“来源名”换成 `/pulse verify` 列出的已注册来源。原有命令保持兼容。
- 支持顺序证据的适配器会分别验证两次读取和中间回执的请求标识、服务代次、序号与时钟区间。错误输入不会撤销有效选择；核验不写入、不补发。
- 无需联网的示范：`node experiments/ordered.mjs`。实测采用同机独立服务、回环 HTTP 和合成记录，未验证物理跨设备漂移。

Windows x64，Node.js 22+、.NET Framework 4.8 和兼容 DSH，复杂视觉跟踪另需 Python、NumPy 与 OpenCV。本机解压后 345 项回归、20 组合成诊断与 8 项命令通过。

SHA-256: `56c9f12b18440e522946fd40a1d1662cf92703e0714b3b3bf7b6e172df242048`
