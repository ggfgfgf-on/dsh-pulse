# Pulse 0.3.0 Beta 85 · Windows x64

**[Beta 85 修订 2 · 预发布](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-beta.85)**。本次只发布修订 2。离线包与试装验证版本逐字节一致，因此包内说明仍标记为本机候选。

Windows x64 ZIP 的 SHA-256：`97a72138e3923c85994968135e1f44a1f310b2e93afc9f2ab0ada83f793bb2f8`。

[公开版本列表](https://github.com/ggfgfgf-on/dsh-pulse/releases) · [使用说明](GUIDE.zh.md) · [功能进度](PROGRESS.zh.md) · [白皮书](WHITEPAPER.zh.md)

## 第一次安装

1. 准备 Windows x64 交互式桌面、.NET Framework 4.8（含 C# 编译器）、Node.js 22 或更高，以及兼容的 DSH（本轮环境 0.3.0-rc.2）。普通预览不需要 Python。
2. 下载 [Windows x64 离线包](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-beta.85/dsh-pulse-0.3.0-beta.85-windows-x64.zip)。用下面的 PowerShell 命令算摘要，和**配套校验文件**的 64 位 SHA-256 逐位比较。摘要不一致时停止，检查版本和下载是否完整。`Source code` 压缩包不带离线运行依赖。
3. 把完整包解压到新的短路径，保留整个目录。在 DSH「插件 → 添加插件」中选择其中包含 `package.json` 的 `dsh-pulse` 文件夹。
4. 输入 `/pulse version` 核对 `0.3.0-beta.85`，再输入 `/pulse`，选自己的测试窗口并点击「仅预览所选窗口」。不需要麦克风。另需本地采样或图案跟踪时看[可选组件](MODELS.zh.md)。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\dsh-pulse-0.3.0-beta.85-windows-x64.zip'
```

## 升级与回退

1. 先在运行任务的原会话核对状态。已打开连续任务面板时，用 `/pulse flow status` 查看、`/pulse flow stop` 请求停止；普通面板用 `/pulse status` 和 `/pulse stop`。若另有[页面或供图程序](GUIDE.zh.md#本地程序)，请模型按原号单独停下。核实已发和未决操作，按需在「本机数据」完成技能备份及切版核对，然后 `/pulse close`。保留旧版本的文件夹、安装包与校验信息。断点和已发操作的记录不能靠技能备份还原。
2. 将新版本解压到**另一个目录**。在 DSH 插件管理中停用旧版；已有同名本地链接时，解除该链接后再添加新目录。按宿主提示完成加载，核对 `/pulse version`。先确认数据可读和仅预览可用，再继续未派发的步骤。
3. 如需回退，先停止并核对新版本的所有未决任务，关闭面板，解除新链接，重新添加保留的旧目录。核对实际版本和数据兼容性。旧版无法识别的记录请保留给对应版本核对，避免直接覆盖或整批重放。回退插件不能撤销已经发生的外部操作。

## 可选的部署预检

批量部署时可用 Python 3.10+ 和本版本的[部署脚本](experiments/live-models/stage-release.py)。将配套附件 `package-info.json` 放在对应 ZIP 旁，每个版本单独放一处。下面从源码根目录执行，示例假定 ZIP 和清单位于 `downloads`。`--inspect` 不解压、不写安装目录；`--stage` 只在已有父目录中新建版本目录，拒绝覆盖；`--check` 逐文件复核已解压目录。三者都不改 DSH 配置。

```powershell
$script = '.\experiments\live-models\stage-release.py'
$zip = '.\downloads\dsh-pulse-0.3.0-beta.85-windows-x64.zip'
$sha = '替换为对应包校验文件中的 SHA-256'
python -B $script --inspect --package $zip --sha256 $sha
$base = '.\Pulse-installed'  # 先建立此空目录，或指定已有的版本父目录
python -B $script --stage --base $base --package $zip --sha256 $sha
python -B $script --check --base $base --package $zip --sha256 $sha
```

每一步成功后再继续。路径、版本、依赖锁或组件不匹配时，换回同一版的附件；目录已存在时先 `--check`。若旧版同样有清单且按版本目录安装，可在 `--check` 后加 `--fallback-package <旧版ZIP> --fallback-sha256 <旧版摘要>` 核对两个目录。`componentMatches` 仅表示组件摘要一致。更早的发布若无清单，请依照该版说明单独核验。

## 验证范围

Beta 51–85 的改动见[开发进度](PROGRESS.zh.md)。首版全幅共享帧采用 0/20，修订 2 的原推送为 19/20，按需普通和快速无损 PNG 各 20/20。共享观察的 80 ms 图龄上限没有放宽。

在同一访客页上用真实截图和鼠标完成 9 组五轮短测，共 90 次输入，均见预期视觉反馈。原全幅供图的两版屏显为 Beta 50 28 ms、Beta 85 32 ms；宿主全幅为 86 ms、75 ms。按另一顺序单独测的快速无损入口为 27 ms。各次图片体积不同，不能据此推断跨软件速度；仍有超过 100 ms 的帧间隔。

只读定位在同一页面连续三帧找到目标；双段交接也只在同页测试。窗口独立绘制已完成编译和工具预检，未作实机验收。视觉反馈不证明写入、提交或其他业务操作生效。

仍需独立验证真实桌面与跨应用任务、麦克风和语音打断、可选 GPU 设备、并行归属、用户数据迁移、回退和重启恢复，补足独立样本与双端长测。详见[验收口径](VERIFY.zh.md)。

许可：[Pulse 使用许可 2.0](LICENSE) · [企业办公及授权示例](COMMERCIAL.md) · [第三方声明](THIRD_PARTY_NOTICES.md)。
