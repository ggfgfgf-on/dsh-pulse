# Pulse 51 · 远端响应核验

[实测报告](REPORT-v0.55.zh.md) · [白皮书 v0.55](../../pulse-hybrid/WHITEPAPER-v0.55.zh.md) · [Excel 总表](../../pulse-hybrid/Pulse_实施进度总表_51.xlsx) · [下载完整本期复盘 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.55/Pulse-51-Reports.zip)

本目录可浏览实验源码和原始数据。若要复算，请使用上面的本期 ZIP，解压后从 `Pulse-51/pulse-ui-lab/causal-reads` 执行 `python -I -B verify.py`。这会检查两批独立记录、预试失败原因、程序附件及每份材料摘要，不会连接远端服务。`README.zh.md` 是与本地档案校验值一致的快照，网页版请看[实测报告](REPORT-v0.55.zh.md)。

独立采集需要相同版本的 Node.js、DSH 测试组件与临时环境，默认不覆盖已冻结数据。`exercise.mjs` 主测对应前一阶段程序；`strict.mjs` 在发布代码上加 `ordered` 复验。各阶段源码差异保存在 [预试快照](pilot-sources.json) 和 [对照快照](paired-sources.json)。

适用于本机进程间通信与可控注入，不能当成实际跨设备可靠性或服务身份的保证。使用范围见[许可](../../LICENSE)。
