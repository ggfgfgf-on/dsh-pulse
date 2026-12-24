# Pulse for Windows

在 DeepSeek Harness（DSH）里输入 `/pulse`，打开本地面板。可以先预览窗口、读取可见内容、跟随图形，或在确认后进行受支持的控件操作。

**个人非商业使用免费，商业使用须另行书面授权。** 本项目保留版权，源码可查阅，不采用允许自由商用的开源许可证。详见 [许可协议](LICENSE) 和 [商业授权](COMMERCIAL.md)。

所有用户下载同一份程序。个人非商业使用无需登记或激活。取得书面商业许可后，按双方约定的范围使用。

[下载 Windows 安装包](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-preview.12/dsh-pulse-0.3.0-preview.12-windows-x64.zip) · [使用说明](GUIDE.zh.md) · [开发进度](PROGRESS.zh.md) · [隐私与反馈](SECURITY.md) · [第三方声明](THIRD_PARTY_NOTICES.md)

**preview.12** · `/pulse handoff` 支持 3–12 列纯文本工作簿、只读历史恢复和保存时取消。`/pulse version` 查看已加载版本。[现场能力与试验条件](experiments/field/README.md)。

已授权的结构化来源支持连续两读定位，场景跟踪可延长至 60 秒。`pulse_sense plan` 提供只读多步建议，不能代替应用回执。

输入 `/pulse models` 查看 13 条手选路线和 2 种自动采样模式。`/pulse model auto` 只用亮度格；`/pulse model auto-rgb` 允许本机缩略图。自动模式未显示稳定的额外收益，默认关闭。参阅[配置与退出](MODELS.zh.md)。

## 安装与首次使用

需要 Windows x64、交互式桌面、.NET Framework 4.8（含 C# 编译器）、Node.js 22 或以上以及兼容 DSH。验证环境为 DSH 0.3.0-rc.2、Node 24。中文语音另需系统 zh-CN 桌面语音引擎；跟踪外部窗口里的复杂图案需要能通过 `python -I` 导入 NumPy 和 OpenCV。

1. 在 [Pulse 发布页](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.12) 下载以 `windows-x64.zip` 结尾的附件并完整解压。附件带 JavaScript 运行依赖、QuickJS 和可选采样权重，不含 DSH、Node.js、Python 或系统语音引擎，GitHub 自动生成的 Source code 包需要自行安装依赖。
2. 在 DSH 的“插件 → 添加插件”中选择包含 `package.json` 的解压目录。使用本地链接期间保留该目录。
3. 输入 `/pulse`。先选一个自己的测试窗口，点“仅预览所选窗口”。预览不需要 Python。安装视觉依赖后再尝试复杂图案跟踪。

| 想做什么 | 命令 |
|---|---|
| 打开面板 | `/pulse` |
| 只读看图，不依赖控件树 | `/pulse vision` |
| 比较工作簿并输出交接单 | `/pulse handoff` |
| 查看插件版本和本地采样组件 | `/pulse version`、`/pulse models` |
| 快速预览，配合框选和跟随 | `/pulse uniform precise` |
| 核对可见记录或已有操作回执 | `/pulse verify` |
| 要求远端响应有顺序证明 | `/pulse verify api 来源名 ordered` |
| 查同窗记录与音源 | `/pulse listen sources` |
| 查看状态 | `/pulse status` |
| 停止观察或未完成的操作 | `/pulse stop` |
| 关闭面板后再换模式 | `/pulse close` |

停止不能撤销已经提交给其他程序的操作。默认不开启麦克风或模型传图。本地实时采样不发送画面到外部服务。另行勾选面板中的会话模型规划后，任务文字和所选内容可能发送给所配置的模型服务，第三方可能单独收费。

## 来源撤销后的统计

自 preview.6 起，在来源撤销、窗口切换或观察结束后，短时间保留一份脱敏的终态摘要，供 `/pulse stats` 查看本轮结束原因、帧数、跳过数以及同窗记录计数。摘要不保留目标键、实例、框、来源 UUID、应用记录或选择码；新观察开始后立即清除上一轮摘要。

## 核验失败原因码

只读核验失败会附带 `[verify:原因码]`，以便分别处理时钟过期、来源撤销、回执不符、顺序证据异常、超时、取消、绑定变化和其他不可用状态。原因码不含目标键、位置、来源 UUID 或应用错误文本；它不证明业务成败，也不会自动重发操作。`pulse_sense list` 可在同一会话和工作区的 60 秒内查看最近一次中断的 `lastVerificationFailure`。完整定义见 [核验协议](VERIFY.zh.md)。

## 同名、同貌和旁声

需要区分外观相同的对象时，先用 `/pulse listen sources` 查看支持同窗场景的应用。在 `follow scene` 的对象列表后加 `records=来源名`。实例变化时停止跟随；缺少证明时不显示位置。标定双麦克风还可用 `pair=100 front=20` 获取前向声学线索。方向不等于说话人身份，不影响紧急停止。[使用方式与接入要求](SOURCES.zh.md)。

## 核对上次操作

输入 `/pulse verify` 查看当前支持的来源。页面同值只说明此刻相符。支持顺序核验的远端适配器可识别不属于当前请求的回复和来源重启；普通命令遇到旧远端适配器会注明缺少顺序检查。指定 `ordered` 会在不支持时停止核验。只有已注册的应用提供独立回执、且前后复读一致时，才报告该笔操作已生效。遇到超时、换人接管或记录被替换，会停下并说明原因。[使用步骤与适配器约定](VERIFY.zh.md)。支持的本地适配器会自动在一次打开期间读取两次，仍使用 `/pulse verify api 来源名`，无需额外打开窗口或文件。

[交接单操作与限制](GUIDE.zh.md) · [多来源只读核验](VERIFY.zh.md) · [第 62 版白皮书与实验资料](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.66)。

## 预览版范围

仓库包含插件源码、合成训练的[预读参数](sensor-model.json)和[采样参数](servo-model.json)、[预读生成器](test/train-sensor.js)、[采样生成器](test/run-servo.js)、自绘数值夹具和测试。完整可分发研究材料和研究权重已单独收录在[同仓库的 research 分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research)及配套数据卷，普通安装包不包含这些档案；preview.12 完整包另附校验锁定的采样组件。详见[内容与适用范围](PROGRESS.zh.md#安装包组成)。

运行 `node experiments/reproduce.mjs` 可在本机用合成数据重建两套参数、核实数值夹具。参见[实验资料清单和复现方式](experiments/README.md)。

**研究入口：** [研究目录、归属与复原方法](RESEARCH.md) · [685 份权重与检查点](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/MODELS.json) · [第55版研究归档](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.59)。

## 从源码测试

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

完整测试会编译临时 Windows 程序，部分测试会显示自有测试窗。无需真实用户文档、麦克风录音或模型账户。卸载前输入 `/pulse close`，在插件管理器中禁用或移除，再处理本地目录。

**English.** Pulse is a Windows plugin for DSH. Personal, non-commercial use is free. Business use, client work, monetized services and commercial integration require a separate written license. See [LICENSE](LICENSE) and [commercial terms](COMMERCIAL.md).
