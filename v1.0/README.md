# Pulse Research v1.0｜复核指南

**研究版 1.0 · 软件 0.3.4 · 2027-01-01**　[研究发布页](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v1.0) · [Pulse 0.3.4](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.4)

从[白皮书 PDF](Pulse-Whitepaper-v1.0.zh.pdf)或[同版 Markdown](Pulse-Whitepaper-v1.0.zh.md)开始。按编号复查[实验报告](Pulse-Experiments-v1.0.zh.md)，按研发阶段查[版次与提交对照](HISTORY.zh.md)。[材料来源](PROVENANCE.zh.md)解释每一数据列的含义和公开范围。

## 1　离线复算

下载研究 ZIP 和独立的 SHA256SUMS.txt。先核对 ZIP 的完整 SHA-256，再解压；在包含本说明的目录使用 Python 3.10 以上版本。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Pulse-Research-v1.0.zip
Expand-Archive -LiteralPath .\Pulse-Research-v1.0.zip -DestinationPath .\review
Set-Location .\review\Pulse-Research-v1.0
python -I -B verify.py
```

最后一行应以 `OK:` 开头。脚本校验 `FILES.sha256` 登记的所有文件、缺失与额外文件，再重算观测分母，检查拒绝、暂停、目标隔离和安装记录。校验只针对研究包目录；请把新实验结果写到目录之外。复算不会打开浏览器、操作桌面或下载材料。

## 2　对照软件原包

可选：从 [Pulse 0.3.4](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.4) 取 Windows x64 安装包，按同页摘要独立核对后解压。在研究目录运行下列命令，将例子中的路径替换为实际解压目录。使用发行包，避免源码检出时的换行转换。

```powershell
$pulse = '..\..\software\dsh-pulse'
python -I -B verify.py --source $pulse
```

比较的是公开交付的 552 份源条目。它不检查运行依赖或模型组件；整个 ZIP 的摘要与部署前检查方法见[安装说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/RELEASES.zh.md)。研究包不捆绑软件、模型、真实录音或视频。

## 3　重跑故障实验

可选：使用 Windows x64、已核验的 0.3.4 原包、Node.js 22+、本机 Edge 和 .NET Framework 4.8。保持 `$pulse` 指向同一个软件目录。脚本使用新建的本地空白页与临时按钮，测量可信鼠标事件；未连接个人页面、未使用个人文件。九种条件可能受系统负载影响，不要求时长逐毫秒相同。

```powershell
node replay-edge.mjs $pulse
Push-Location $pulse
node --test --test-concurrency=1 test/sdk.test.js test/action-window.test.js test/page-lifecycle.test.js test/story-overview.test.js test/story.test.js
Pop-Location
```

`dispatch`、`receiver`、`executor` 各运行 0、155、245 ms 三种延迟。查看 `events` 的时间差、`reason` 和 `timing.status`，尤其检查明确未派发的案例没有按下或松开。示例适配器只说明契约；接入真实应用要由应用独立报告时间，不能把本机派发秒表作为接收证据。

原版数值来自原始对照。可在同一环境重跑并另存结果，比对结论与异常，不把两轮当成同一批数据。若要测试全部正式用例，参阅软件标签中的[验收口径](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/VERIFY.zh.md)和[安装条件](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/RELEASES.zh.md)。

## 4　授权和归档范围

本研究目录（含其单独下载的白皮书、报告和脚本）沿用研究分支随附的[个人非商业使用许可 1.0](LICENSE)，2026–2027 年新增材料的著作权归 ggfgfgf-on 及相应权利人。个人非商业范围外使用请按许可另行取得授权。独立软件遵循[0.3.4 插件许可 2.1](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/LICENSE)，软件的内部办公条款不自动适用于研究包。第三方数据、软件、字体遵循各自许可。历史语料与模型归属见[研究分支的署名说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/ATTRIBUTION.md)。

引用：ggfgfgf-on. Pulse 响应式通用自动化技术白皮书，v1.0，2027-01-01，GitHub `research-v1.0`，软件提交 `b8678195477baf99a0af32b060b22fe772e1a32e`。
