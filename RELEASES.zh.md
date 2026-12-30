# Pulse 0.3.0 Beta 140 · Windows x64

**[Beta 140 修订 5 · 预发布](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-beta.140-r5)**。下载安装包并对照发布页正文与配套校验文件中的 SHA-256。需要回退时保留 [Beta 120 修订 3](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-beta.120-r3) 的独立目录。

[公开版本列表](https://github.com/ggfgfgf-on/dsh-pulse/releases) · [使用说明](GUIDE.zh.md) · [功能进度](PROGRESS.zh.md) · [白皮书](WHITEPAPER.zh.md)

## 修订 5：宿主供图与时效

与[修订 4](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-beta.140)共用包内版本号，以当前下载页 SHA-256 区分。新增不落盘的同范围 `bindFrameFeed`、过期帧单次重取和预取截止保护。超出物理跟踪范围的请求在开始前说明尺寸。第三方截图接口仍可能超时，不能将单次读数作为固定上限。

## 工具兼容检查

用 `/pulse compatibility` 核对当前运行版十项工具的实际参数格式。离线也可以在安装目录运行 `node experiments/inspect-tools.mjs`。只构造公开定义，不发送请求、不读取个人数据、不启动应用。这个检查覆盖本项目声明的兼容范围，不能替代具体模型端验证。

本地仍拒绝重复窗口、步骤和依赖编号。版本号直接来自安装包；旧的 B120 命令可能误显 B100，回退前请核实旧目录和 ZIP 摘要。

## 第一次安装

1. 准备 Windows x64 交互式桌面、.NET Framework 4.8（含 C# 编译器）、Node.js 22 或更高，以及兼容的 DSH（本轮环境 0.3.0-rc.2）。普通预览不需要 Python。
2. 下载 [Windows x64 离线包](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-beta.140-r5/dsh-pulse-0.3.0-beta.140-windows-x64.zip)。用下面的 PowerShell 命令算摘要，和**配套校验文件**的 64 位 SHA-256 逐位比较。摘要不一致时停止，检查版本和下载是否完整。`Source code` 压缩包不带离线运行依赖。
3. 把完整包解压到新的短路径，保留整个目录。在 DSH「插件 → 添加插件」中选择其中包含 `package.json` 的 `dsh-pulse` 文件夹。
4. 输入 `/pulse version` 核对 `0.3.0-beta.140`，再输入 `/pulse`，选自己的测试窗口并点击「仅预览所选窗口」。不需要麦克风。另需本地采样或图案跟踪时看[可选组件](MODELS.zh.md)。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\dsh-pulse-0.3.0-beta.140-windows-x64.zip'
```

## 升级与回退

1. 先在运行任务的原会话核对状态。已打开连续任务面板时，用 `/pulse flow status` 查看、`/pulse flow stop` 请求停止；普通面板用 `/pulse status` 和 `/pulse stop`。若另有[页面或供图程序](GUIDE.zh.md#本地程序)，请模型按原号单独停下。核实已发和未决操作，按需在「本机数据」完成技能备份及切版核对，然后 `/pulse close`。保留旧版本的文件夹、安装包与校验信息。断点和已发操作的记录不能靠技能备份还原。
2. 将新版本解压到**另一个目录**。在 DSH 插件管理中停用旧版；已有同名本地链接时，解除该链接后再添加新目录。按宿主提示完成加载，核对 `/pulse version`。先确认数据可读和仅预览可用，再继续未派发的步骤。
3. 如需回退，先停止并核对新版本的所有未决任务，关闭面板，解除新链接，重新添加保留的旧目录。核对实际版本和数据兼容性。旧版无法识别的记录请保留给对应版本核对，避免直接覆盖或整批重放。回退插件不能撤销已经发生的外部操作。

## 可选的部署预检

批量部署时可用 Python 3.10+ 和本版本的[部署脚本](experiments/live-models/stage-release.py)。将配套附件 `package-info.json` 放在对应 ZIP 旁，每个版本单独放一处。下面从源码根目录执行，示例假定 ZIP 和清单位于 `downloads`。`--inspect` 不解压、不写安装目录；`--stage` 只在已有父目录中新建版本目录，拒绝覆盖；`--check` 逐文件复核已解压目录。三者都不改 DSH 配置。

```powershell
$script = '.\experiments\live-models\stage-release.py'
$zip = '.\downloads\dsh-pulse-0.3.0-beta.140-windows-x64.zip'
$sha = '替换为对应包校验文件中的 SHA-256'
python -B $script --inspect --package $zip --sha256 $sha
$base = '.\Pulse-installed'  # 先建立此空目录，或指定已有的版本父目录
python -B $script --stage --base $base --package $zip --sha256 $sha
python -B $script --check --base $base --package $zip --sha256 $sha
```

每一步成功后再继续。路径、版本、依赖锁或组件不匹配时，换回同一版的附件；目录已存在时先 `--check`。若旧版同样有清单且按版本目录安装，可在 `--check` 后加 `--fallback-package <旧版ZIP> --fallback-sha256 <旧版摘要>` 核对两个目录。`componentMatches` 仅表示组件摘要一致。更早的发布若无清单，请依照该版说明单独核验。

## 验证范围

B140 修订 4 在有效新图未消费期间延后替换，避免额外截图拖慢必要新读。修订 3 基于实测纠正双选过早响应和结果证据不足、局部离开后重找、供图编码和连续预取争用。B140 增加调用方耗时分类、转向后重新定位与跨段证据阻断。本版改进图像传输、动态观察、操作后的结果核对和[多通道复核](MULTIMODAL.zh.md)。预检只核对规则和来源约束。真实短测与尚未验证的部分见[本次发布说明](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-beta.140-r5)。桌面程序的视觉反馈与外部系统的业务回执分开计。

仍需独立验证真实桌面与跨应用任务、麦克风和语音打断、可选 GPU 设备、并行归属、用户数据迁移、回退和重启恢复，补足独立样本与双端长测。详见[验收口径](VERIFY.zh.md)。

许可：[Pulse 使用许可 2.0](LICENSE) · [企业办公及授权示例](COMMERCIAL.md) · [第三方声明](THIRD_PARTY_NOTICES.md)。
