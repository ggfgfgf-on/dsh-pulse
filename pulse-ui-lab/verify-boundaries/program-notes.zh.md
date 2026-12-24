Pulse for Windows · x64 技术预览，适用于 DSH 0.3.0-rc.2。

如果上一轮与这一轮的应用读数都显示「已就绪」，但服务时钟整体跳变，Pulse 现在会停止采用或比对，提示 `[verify:clock-stale]`。这表示证据无法接续，请核对原操作，不要重复提交。

- `/pulse verify api 名称 ordered` 增加采用与一次基准比对之间的时钟连续性检查。需要适配器明确支持顺序证明。
- 八类固定中断原因；同一会话、工作区内可用 `pulse_sense` 的 `list` 查看短时原因和阶段。停止后清空。主动取消不会留下诊断。
- 独立测试：专项 42/42；完整解压包 370/370；隔离 DSH 宿主通过 16 项检查、20 次调用。自建 SQLite / IPC 两版各 108 条，四种向前跳时在两个节点的 8 次误判均被阻断；物理跨机与真实业务回执仍待验证。

下载 ZIP 和同名 `.sha256`，核对后解压。见 [安装与使用](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/GUIDE.zh.md) · [核验协议](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.8/VERIFY.zh.md) · [历史包 preview.6](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.6) · [第 55 版研究记录](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.59)。

SHA-256：`c366cc5bd253032961468598c87881cdc1c20cc990639f2326fab52434d709dd`。

版权所有。个人非商业使用免费；商业使用须事先取得权利人书面许可。所有用户使用同一套 Pulse 程序。
