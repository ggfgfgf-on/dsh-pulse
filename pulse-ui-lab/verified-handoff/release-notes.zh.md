## Pulse Windows 个人版 0.3.0-personal.2

本次新增 `/pulse verify`。可以核对受控网页的当前记录，或在接入可信适配器后，核实业务流水和两次应用读数是否一致。核验只读，不执行、重发或恢复写入。

**下载安装**：下载下方 `dsh-pulse-0.3.0-personal.2-windows-x64.zip`，完整解压，在 DSH 插件管理器添加含 `package.json` 的 `dsh-pulse` 目录。输入 `/pulse verify` 查看可用来源；输入 `/pulse` 打开面板。附件已带 JavaScript 依赖。请勿把 GitHub 自动生成的源码包当作安装附件。

- Windows x64、Node.js 22+、.NET Framework 4.8、兼容 DSH。复杂视觉功能另需 Python、NumPy 和 OpenCV。
- 只有带稳定标识的受控网页能按记录核对。业务回执需另接可信应用适配器；不包含实验室 Office 适配器或研究权重。
- 326 项回归通过；受控 Edge 与独立数据源完成 120 项正式核验。仅用于技术预览，跨机失联、任意软件操作和真人交还仍待验证。
- [核验用法](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-personal.2/VERIFY.zh.md) · [当前进度](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-personal.2/PROGRESS.zh.md) · [许可](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-personal.2/LICENSE) · [商业授权](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-personal.2/COMMERCIAL.md)。

个人非商业使用免费，商业使用需另行书面授权。源码可查阅，保留版权。

SHA-256：`c76cfada0cb1c9c2a81a4c8e31f57b028da8492e5c99119854349930d935ed9a`
