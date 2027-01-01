# Pulse for Windows x64 · 版本与安装

## Pulse 0.3.0 · Windows x64 正式版（构建 3）

[下载修正版离线安装包](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0/dsh-pulse-0.3.0-windows-x64-r3.zip) · [SHA-256](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0/dsh-pulse-0.3.0-windows-x64-r3.zip.sha256) · [部署清单](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0/package-info-r3.json) · [GitHub 发布页](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0)

**构建 3 修正浏览器 SDK。** 在有效时间内触发的长按可按完整时长执行并回读；停止时同步抛错不再导致未处理的拒绝；丢帧重试遵守采样间隔。参见 [JavaScript 现场程序](GUIDE.zh.md#javascript-现场程序b143) 的时间和审核说明。

本包包含构建 2 的分镜命令修复。若已安装旧包，请按下方升级步骤切到新目录。请使用配套的 `-r3` 包、清单及预检工具。

本版内置桌面工具和 Web「设置 → 屏幕共享」页。默认关闭；选择仅共享、共享 + 操控或完整接管后，在当前配置下重启保留。`/dsh-screen` 查看，`/dsh-screen off` 关闭。临时窗口组和只读整屏仍用 `/pulse screen`。已有独立屏幕插件的环境优先使用它。见[范围与依赖](GUIDE.zh.md#范围与依赖)。 可用 `/pulse story wide continuous` 连续记录所选窗口，分页回看，`/pulse story finish` 收尾。

安装后用 `/pulse version` 核对 `0.3.0 · 构建 3`；`/pulse dependencies` 查系统、宿主和可选软件；`/pulse compatibility` 检查工具声明。升级请先看[升级与回退](#升级与回退)。

## 0.3.0 实测与边界

本版包含窗口连续分镜、本机条件执行、桌面权限设置和 JavaScript SDK。采用 [Pulse 许可 2.1](LICENSE)。从候选版升级请保留旧目录，核对未完成任务后再切换。

在 Windows 11 x64、DSH 0.3.0-rc.2 和 Node.js 24.19.0 下，已实测同机隔离安装、升级、重启、回退与恢复。两个工作区的同名技能各自保留，实际结果分别核对。具体范围见[验证说明](#验证范围)。

## 本地 JavaScript SDK

在同机 Node 中通过 `pulse_program sdk` 返回的地址使用 [JavaScript SDK](GUIDE.zh.md#javascript-现场程序b143)。Windows 离线包带 Playwright Core；可选浏览器自检使用本机 Edge。运行 `npm run verify:sdk` 只会打开独立本地测试页。

通过 `pulse_program` 的 `sdk` 动作取得 `moduleUrl` 后，可从独立目录导入当前安装件。更新后请重新查询。JS 回调在受信 Node 进程内运行，调用方负责页面绑定和审批。

## B142

Beta 142 合入 Beta 141 后续本地修订，增加[通用环境闭环](MULTIMODAL.zh.md)。RC1 包含这些改动。

上一公开版：[0.3.0 RC2 · Windows x64](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-rc.2)。保留原解压目录和对应校验文件以便回退。

[公开版本列表](https://github.com/ggfgfgf-on/dsh-pulse/releases) · [使用说明](GUIDE.zh.md) · [功能进度](PROGRESS.zh.md) · [白皮书](WHITEPAPER.zh.md)

## B141：供图与结果复核

固定区域可在原坐标系内单独绑定，详见[固定区域内存直供](GUIDE.zh.md#固定区域内存直供)。本版收紧内存供图的轮次和剩余时间，重新取图须由原生程序确认才算恢复。持续预取按实际剩余时限起算，专用截图会话未确认释放时不继续取图。过短的颜色选择窗口会在输入前拒绝。

动作回声和独立完成信号分开。取消或超时之后若已有动作，先查看简报的 `pending`、`needsResultCheck` 与 `next`，核对原结果，不重发。

## 工具兼容检查

用 `/pulse compatibility` 核对当前运行版十项工具的实际参数格式。离线也可以在安装目录运行 `node experiments/inspect-tools.mjs`。只构造公开定义，不发送请求、不读取个人数据、不启动应用。这个检查覆盖本项目声明的兼容范围，不能替代具体模型端验证。

本地仍拒绝重复窗口、步骤和依赖编号。版本号直接来自安装包；旧的 B120 命令可能误显 B100，回退前请核实旧目录和 ZIP 摘要。

## 第一次安装

1. 准备 Windows x64 交互式桌面、.NET Framework 4.8（含 C# 编译器）、Node.js 22 或更高，以及兼容的 DSH（本轮环境 0.3.0-rc.2）。普通预览不需要 Python。
2. 下载 [Windows x64 离线包](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0/dsh-pulse-0.3.0-windows-x64-r3.zip)。用下面的 PowerShell 命令算摘要，和**配套校验文件**的 64 位 SHA-256 逐位比较。摘要不一致时停止，检查版本和下载是否完整。`Source code` 压缩包不带离线运行依赖。
3. 把完整包解压到新的短路径，保留整个目录。在 DSH「插件 → 添加插件」中选择其中包含 `package.json` 的 `dsh-pulse` 文件夹。
4. 输入 `/pulse version` 核对 `0.3.0 · 构建 3`，再输入 `/pulse`，选自己的测试窗口并点击「仅预览所选窗口」。不需要麦克风。另需本地采样或图案跟踪时看[可选组件](MODELS.zh.md)。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\dsh-pulse-0.3.0-windows-x64-r3.zip'
```

## 升级与回退

1. 先在运行任务的原会话核对状态。已打开连续任务面板时，用 `/pulse flow status` 查看、`/pulse flow stop` 请求停止；普通面板用 `/pulse status` 和 `/pulse stop`。若另有[页面或供图程序](GUIDE.zh.md#本地程序)，请模型按原号单独停下。核实已发和未决操作，按需在「本机数据」完成技能备份及切版核对，然后 `/pulse close`。保留旧版本的文件夹、安装包与校验信息。断点和已发操作的记录不能靠技能备份还原。
2. 将新版本解压到**另一个目录**。在 DSH 插件管理中停用旧版；已有同名本地链接时，解除该链接后再添加新目录。按宿主提示完成加载，核对 `/pulse version`。先确认数据可读和仅预览可用，再继续未派发的步骤。
3. 如需回退，先停止并核对新版本的所有未决任务，关闭面板，解除新链接，重新添加保留的旧目录。核对实际版本和数据兼容性。旧版无法识别的记录请保留给对应版本核对，避免直接覆盖或整批重放。回退插件不能撤销已经发生的外部操作。

## 可选的部署预检

批量部署时可用 Python 3.10+ 和本版本的[部署脚本](experiments/live-models/stage-release.py)。将配套附件 `package-info-r3.json` 放在对应 ZIP 旁，每个版本单独放一处。下面从源码根目录执行，示例假定 ZIP 和清单位于 `downloads`。`--inspect` 不解压、不写安装目录；`--stage` 只在已有父目录中新建版本目录（本包为 `0.3.0-r3`，不覆盖旧构建），拒绝覆盖；`--check` 逐文件复核已解压目录。三者都不改 DSH 配置。

```powershell
$script = '.\experiments\live-models\stage-release.py'
$zip = '.\downloads\dsh-pulse-0.3.0-windows-x64-r3.zip'
$sha = '替换为对应包校验文件中的 SHA-256'
python -B $script --inspect --package $zip --sha256 $sha
$base = '.\Pulse-installed'  # 先建立此空目录，或指定已有的版本父目录
python -B $script --stage --base $base --package $zip --sha256 $sha
python -B $script --check --base $base --package $zip --sha256 $sha
```

每一步成功后再继续。路径、版本、依赖锁或组件不匹配时，换回同一版的附件；目录已存在时先 `--check`。若旧版同样有清单且按版本目录安装，可在 `--check` 后加 `--fallback-package <旧版ZIP> --fallback-sha256 <旧版摘要>` 核对两个目录。`componentMatches` 仅表示组件摘要一致。更早的发布若无清单，请依照该版说明单独核验。

## 验证范围

**B143 基线试用，非正式现场样本。** 网页使用本机自建订单应用和隔离 Edge，Excel 使用测试工作簿及 COM 适配器。网页空值提交被拒绝，修正后重开值一致；工作簿按编号和实例修改一行，重开与逐格核对一致；两个独立窗口间传递的随机交接号一致；三条同名记录重排后只提交指定单号；在第二次决策期间停止，仅首笔生效，恢复后只提交余下两笔。另做相同延迟的停止对照，确认晚到回调未被派发。

这些试用没有覆盖任意桌面应用，也不构成延迟分位数或现场成功率。RC1 自身验证记录及安装包摘要见 [RC1 发布页](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-rc.1)。

其他应用、并行交接、真实用户数据迁移、麦克风、语音打断和可选 GPU 设备仅按实际验证范围说明。详见[验收口径](VERIFY.zh.md#正式版验收范围)。

各发布包以随附许可及另行授权为准：[RC3 随附许可 2.0](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-rc.3/LICENSE) · [本源码树的使用许可](LICENSE) · [社区复用、署名与商业授权](COMMERCIAL.md) · [第三方声明](THIRD_PARTY_NOTICES.md)。
