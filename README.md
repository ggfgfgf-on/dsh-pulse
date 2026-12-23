# Pulse · Windows 个人版

在 DeepSeek Harness（DSH）里输入 `/pulse`，打开本地面板。可以先预览窗口、读取可见内容、跟随图形，或在确认后进行受支持的控件操作。

**个人非商业使用免费，商业使用须另行书面授权。** 本项目保留版权，源码可查阅，不采用允许自由商用的开源许可证。详见 [许可协议](LICENSE) 和 [商业授权](COMMERCIAL.md)。

这是公开技术预览。个人非商业使用可直接下载安装，无需激活或登记。

[下载个人版](https://github.com/ggfgfgf-on/dsh-pulse/releases) · [使用说明](GUIDE.zh.md) · [开发进度](PROGRESS.zh.md) · [隐私与反馈](SECURITY.md) · [第三方声明](THIRD_PARTY_NOTICES.md)

## 安装与首次使用

需要 Windows x64、交互式桌面、.NET Framework 4.8（含 C# 编译器）、Node.js 22 或以上以及兼容 DSH。验证环境为 DSH 0.3.0-rc.2、Node 24。中文语音另需系统 zh-CN 桌面语音引擎；跟踪外部窗口里的复杂图案需要能通过 `python -I` 导入 NumPy 和 OpenCV。

1. 在 [Releases](https://github.com/ggfgfgf-on/dsh-pulse/releases) 打开个人版预览，下载以 `windows-x64.zip` 结尾的附件并完整解压。附件带 JavaScript 运行依赖和 QuickJS 组件，不含 DSH、Node.js、Python 或系统语音引擎，GitHub 自动生成的 Source code 包需要自行安装依赖。
2. 在 DSH 的“插件 → 添加插件”中选择包含 `package.json` 的解压目录。使用本地链接期间保留该目录。
3. 输入 `/pulse`。先选一个自己的测试窗口，点“仅预览所选窗口”。预览不需要 Python。安装视觉依赖后再尝试复杂图案跟踪。

| 想做什么 | 命令 |
|---|---|
| 打开面板 | `/pulse` |
| 只读看图，不依赖控件树 | `/pulse vision` |
| 快速预览，配合框选和跟随 | `/pulse uniform precise` |
| 核对可见记录或已有操作回执 | `/pulse verify` |
| 查看状态 | `/pulse status` |
| 停止观察或未完成的操作 | `/pulse stop` |
| 关闭面板后再换模式 | `/pulse close` |

停止不能撤销已经提交给其他程序的操作。默认不开启麦克风或模型传图。启用模型后，任务文字和所选内容可能发送给所配置的模型服务，第三方可能单独收费。

## 核对上次操作

输入 `/pulse verify` 查看当前支持的来源。页面同值只说明此刻相符。只有已注册的应用提供独立回执、且前后复读一致时，才报告该笔操作已生效。遇到超时、换人接管或记录被替换，会停下并说明原因。[使用步骤与适配器约定](VERIFY.zh.md)。

## 预览版范围

个人版保留本地面板、语音与视觉辅助、只读技能及结果诊断。它不含研究版的四份二进制权重、第三方录音、语音分类器或历史截图。外观相同不代表业务对象相同；没有独立证据时，不依靠最终数值推断先前写入成功。

## 从源码测试

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

完整测试会编译临时 Windows 程序，部分测试会显示自有测试窗。无需真实用户文档、麦克风录音或模型账户。卸载前输入 `/pulse close`，在插件管理器中禁用或移除，再处理本地目录。

**English.** Pulse is a Windows plugin for DSH. Personal, non-commercial use is free. Business use, client work, monetized services and commercial integration require a separate written license. See [LICENSE](LICENSE) and [commercial terms](COMMERCIAL.md).
