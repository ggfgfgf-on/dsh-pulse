# Pulse for Windows · v0.3.0-personal.3

**个人非商业使用免费，商用须事先取得权利人的书面许可。** 获授权的企业和个人用户使用同一份安装包。许可范围、部署规模、客户交付、集成和再分发以书面约定为准。

1. 下载 `dsh-pulse-0.3.0-personal.3-windows-x64.zip`，完整解压。在 DSH 添加包含插件清单的 `dsh-pulse` 目录。无需另行安装 npm 依赖。
2. 输入 `/pulse` 体验预览，或用 `/pulse verify` 查看可用核验来源。Windows x64、Node 22+、兼容 DSH 及 .NET Framework 4.8，复杂视觉功能还需 Python、NumPy 和 OpenCV。

- 可选受信适配器现在能在一次只读打开期间重新读取两次。未改变 350 ms 证据时效。核验不执行、不重发，没有业务凭据不追认上一次操作。
- 新增 `node experiments/reproduce.mjs`，可从合成输入复现两套参数并核对数值夹具。解压后本机 333 项回归通过，另核对 20 组合成诊断和 6 项命令。
- [研究源码与模型](https://github.com/ggfgfgf-on/dsh-pulse/tree/research) · [研究归档](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.54)。大型研究数据和权重单独提供，插件安装不需要它们。
- [许可协议](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-personal.3/LICENSE) · [商用说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-personal.3/COMMERCIAL.md)

SHA-256: `8e9e1147ede1984b508e6fff4559685f8e858bdc04d9a21e6eca40f028c25234`
