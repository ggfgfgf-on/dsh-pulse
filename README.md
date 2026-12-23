# Pulse Research · 公开实验档案与模型

**同一个项目、同一个仓库。** 本分支保留研究原件和失败案例；[主分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/main)提供安装和开发。普通用户无需下载本档案。

## 第 52 版 · 同窗记录与双麦方向

[白皮书 v0.56](pulse-hybrid/WHITEPAPER-v0.56.zh.md) · [实施总计划与 866 份证据](pulse-hybrid/Pulse_实施总计划_52.zh.md) · [127 张工作表](pulse-hybrid/Pulse_实施进度总表_52.xlsx) · [实测报告](pulse-ui-lab/source-continuity/REPORT-v0.56.zh.md) · [多模态检查](pulse-hybrid/MULTIMODAL_CHECKPOINTS_52.zh.md) · [完整报告与交互复盘 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.56/Pulse-52-Reports.zip)

[Windows 预览 5](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.5) 为共用程序。个人非商业使用免费，商业用途须事先获得权利人书面许可；上游材料遵守各自条款。

48 个受控窗口中，16 次替换、换代或换容器都在首次替换帧停止。应用需提供可信同窗记录，外观不能确认身份。两批合成语音共 672 条，前向限制漏掉全部 32 条叠声目标停止词，同向干扰仍误停 112 次。另 224 条声道相减对照仅供研究。

下载 ZIP 后单独解压，在 `Pulse-52/pulse-ui-lab/source-continuity` 执行 `python -I -B verify.py`，需要 Node.js、Python、NumPy 和 OpenCV。要重算图像位置可加 `--pixels`。[原始数据与说明](pulse-ui-lab/source-continuity/README.md)。整包 368 份文件，SHA-256：`a861b3474a6925baa538776227ff25170989b2556f2fe4e38fdb7277b7254732`。

## 第 51 版 · 远端核验

[白皮书 v0.55](pulse-hybrid/WHITEPAPER-v0.55.zh.md) · [实施总计划与证据](pulse-hybrid/Pulse_实施总计划_51.zh.md) · [124 张工作表](pulse-hybrid/Pulse_实施进度总表_51.xlsx) · [实测报告](pulse-ui-lab/causal-reads/REPORT-v0.55.zh.md) · [当期报告、源码与离线复盘 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.55/Pulse-51-Reports.zip)

Pulse 只有一套程序。[Windows 下载](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.4)。个人非商业使用免费，商业使用须事先取得权利人的书面许可。两个分支分别提供程序和研究材料。

第 51 版已公开 28 种场景、448 次正式核验、两次预试及失败理由。网络服务和接管在本机独立进程进行，时钟跳变为受控注入。复核数据请单独解压报告 ZIP，进入 `pulse-ui-lab/causal-reads` 运行 `python -I -B verify.py`。本版 ZIP 的 SHA-256：`c7a316985eef479360a50875bfca54b0a85f0f1e3d00b7f5c5da66db885a6d61`。

## 第 50 版归档

[白皮书 v0.54](pulse-hybrid/WHITEPAPER-v0.54.zh.md) · [实施总计划与证据](pulse-hybrid/Pulse_实施总计划_50.zh.md) · [下载 121 张工作表](pulse-hybrid/Pulse_实施进度总表_50.xlsx) · [本轮实测](pulse-ui-lab/fresh-readback/REPORT-v0.54.zh.md) · [完整报告、源文件和离线复盘 ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.54/Pulse-50-Reports.zip)

本节是清点后生成的补充件，不改原始研究快照及其逐文件校验值。报告 ZIP 独立于 27 个数据分卷，含第 50 版白皮书、工作簿、离线复盘、完整试验记录及对应主程序源码。请单独解压，避免覆盖原始档案。

报告 ZIP SHA-256：`24979e007c6b283d769f4e0955c55c0550e141d497a7c93be8aeb009bd4fe957`。浏览请打开其中 `pulse-hybrid` 的第 50 版 HTML。要逐项复核历史依据，请先在研究分支的独立副本还原原始卷，再将本轮报告对应的目录覆盖到该副本；不要覆盖你要保留的冻结原件。


个人非商业使用免费，著作权由各权利人保留。使用 Pulse 原创材料从事商业活动，须事先取得权利人的[书面授权](COMMERCIAL.md)。插件、模型使用、产品嵌入、再分发等授权范围分别约定。上游材料遵从[各自条款](ATTRIBUTION.md)。本仓库是源码可查阅项目，不是允许任意商用的开源许可。

## 先看模型和结果

- [全部参数与检查点索引](MODELS.json)：685 个文件、628 种不同的文件摘要。不同种子、轮次、候选、起点和留档副本分别计数，不等同于 685 种架构。所有这些文件都已经直接放在本分支，不是下载占位符。
- [dual1.f32](dsh-pulse/authoring/sense/dual1.f32)、[dual2.f32](dsh-pulse/authoring/sense/dual2.f32)、[clock.f32](dsh-pulse/authoring/sense/clock.f32)、[voice-head.npz](dsh-pulse/authoring/sense/voice-head.npz) 是研究版运行参数，附有[源码](dsh-pulse/authoring/sense/)。无需也不应把它们复制进普通安装包。
- [Duplex](pulse-duplex/study/REPORT.zh.md) · [动态时钟](pulse-dynamics/REPORT.zh.md) · [滤波器](pulse-filter/REPORT.zh.md) · [门控](pulse-gate/REPORT.zh.md) · [混合控制](pulse-hybrid/HANDOFF.md) · [循环优化](pulse-loop-opt/REPORT.zh.md) · [技能记忆](pulse-motor-memory/README.zh.md)。
- [动作回放](pulse-reflex/README.zh.md) · [采样拟合](pulse-servo-fit/REPORT.zh.md) · [多模态同步](pulse-sync/REPORT.md) · [应用试验](pulse-ui-lab/README.zh.md) · [价值估计](pulse-value/REPORT.zh.md) · [视觉](pulse-vision/REPORT.zh.md) · [世界模型](pulse-world/REPORT.zh.md)。
- [存档白皮书](pulse-hybrid/REALTIME_AUTOMATION_PLAN.zh.md) · [当期总计划](pulse-hybrid/Pulse_实施总计划.zh.md) · [第 50 版读取测试](pulse-ui-lab/fresh-readback/PROTOCOL.zh.md) · [最新进度](https://github.com/ggfgfgf-on/dsh-pulse/blob/main/PROGRESS.zh.md)。

## 还原大文件

研究源码、报告、模型与较小的实验记录直接保存在 Git。大型训练张量、缓存、数值日志、截图序列、各期复盘和历史附件位于同仓库的 [research-v0.54 Release](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.54)；27 个卷，共 788,756,592 字节。请从本分支快照执行下列命令。需要 Python 3.11+、支持硬链接的本地文件系统，建议空余空间不少于 7 GB。

```sh
git clone --branch research --single-branch --depth 1 https://github.com/ggfgfgf-on/dsh-pulse.git pulse-studies
cd pulse-studies
python -I -B restore.py
python -m pip install zstandard==0.25.0
python -I -B restore.py all
python -I -B restore.py all --local
```

只需一类数据时，将 `all` 换成下表中的一个或多个英文名。也可以自行下载分卷到同一目录，运行 `python -I -B restore.py all --cache 下载目录 --offline`。`--check-only` 逐个读取压缩内容并校验，不提取。工具不会运行实验、反序列化模型或改写已有文件，遇到路径或校验不一致会报错。先在副本中做训练和重测，避免覆盖冻结样本。

| 组名 | 内容 | 文件 |
|---|---|---:|
| `datasets` | 合成原始训练、验证和留出张量 | 7 |
| `world-cache` | 世界模型训练及复验缓存 | 15 |
| `features` | 数值特征、类别、时钟与评分数组 | 43 |
| `study-logs` | 专项测量轨迹和实验记录 | 84 |
| `lab-tables` | 较大 JSON、回放输入与实验汇总 | 292 |
| `lab-logs` | 实验室原始压缩日志 | 1,339 |
| `lab-pixels` | 自绘应用像素流 | 38 |
| `lab-tracking` | 视觉与跟踪采集 | 488 |
| `history` | 历代 36 份离线网页与 47 份工作簿 | 83 |
| `fixtures` | 48 条合成短词、3 份模拟库、4 份发布历史附件 | 55 |

## 范围与解释

[逐文件 INDEX.json](INDEX.json) 标明 4,570 个 Git 研究条目与 2,444 个无损还原条目及其 SHA-256。以存档时发现的 15 个项目目录为准，共清点 7,025 份研究材料，提供 7,014 份。两份说明去除了本地路径或会话标识并标记 `normalized`。第三方工具的依赖安装目录、字节码、系统缓存、Git 元数据和个人配置不计入研究材料。

其余 11 项逐个列在 [EXTERNAL.json](EXTERNAL.json)：原始外部下载件 3 项、可本地再生成的第三方场景背景 1 项、4 份编译程序、2 份本机引擎配置与 1 个空文件。上游模型、原始语料与系统依赖均不应被误认为 Pulse 自有作品。原始 FSD50K 录音不在实验目录；[逐条署名](FSD50K-CREDITS.json)关联实际衍生记录。

历史材料是当时的测量快照，旧文档中的“未公开”“仅内部”、早期试验假设和本机路径说明不代表当前发布范围。内部测试 ZIP 仅作历史复核。复跑涉及 `dsh-pulse-github` 的脚本时需使用对应版本的主分支源码，另需匹配的 Windows 工具链、DSH 测试组件或 Office。文件可复原不等同于所有平台都能重跑或所有模型已经上线。
