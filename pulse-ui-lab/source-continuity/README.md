# Pulse 52 · 同窗记录和声音方向

[在线实测报告](REPORT-v0.56.zh.md) · [白皮书](../../pulse-hybrid/WHITEPAPER-v0.56.zh.md) · [进度表](../../pulse-hybrid/Pulse_实施进度总表_52.xlsx) · [当期完整 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.56/Pulse-52-Reports.zip) · [Windows 程序](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.5)

直接在此查看 69 个独立自绘窗口的原始日志、采集及重放代码、双麦判分和试验反例。正式成绩只用其中 48 个核对窗口，另有 5 个预试、4 个纯外观对照和 12 个发行前复测。历史同貌替换属于模拟回放。音频来自本机合成，不是用户录音。

独立复核请下载当期完整 ZIP 并在空目录解压，在 `Pulse-52/pulse-ui-lab/source-continuity` 运行 `python -I -B verify.py`。该包同时提供主线源码、相匹配的程序依赖和所需的上期证据。运行还需 Node.js、Python、NumPy 和 OpenCV。加 `--pixels` 从归档的 JPEG 重新定位。单独查看本目录不足以复原完整路径。

[采集与时效说明](VISUAL.zh.md) · [双麦约定](PROTOCOL.zh.md) · [旁路相减](RESIDUAL.zh.md) · [安装包测试记录](verified.json) · [原始采集和修订](authoring-note.zh.md)

原始 `README.zh.md` 保留报告 ZIP 内的相对链接。网页浏览请用上面的在线报告。个人非商业免费，商业使用须事先取得权利人的书面许可。
