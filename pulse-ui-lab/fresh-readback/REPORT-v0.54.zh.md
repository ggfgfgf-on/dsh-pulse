# Pulse 50｜同包许可、研究档案和文档读回

[主程序](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-personal.3) · [研究源码与模型](https://github.com/ggfgfgf-on/dsh-pulse/tree/research) · [数据分卷](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.54) · [交互复盘](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.54/Pulse-50-Reports.zip) · [总表](../../pulse-hybrid/Pulse_实施进度总表_50.xlsx) · [白皮书 v0.54](../../pulse-hybrid/WHITEPAPER-v0.54.zh.md)

**同一套程序，按用途授权。** 个人非商业使用免费，具备相应权利的许可人保留著作权。企业内部办公、个人接单、客户交付、商业集成等使用同一个程序，须事先另行取得书面授权。没有独立的企业功能包、许可密钥或隐蔽的企业模型。研究材料另行公开，可自行查阅和复现；插件内部使用许可不自动覆盖研究成果的商业使用、再分发、托管和转许可。第三方许可不因本项目的授权而变更。

## 1. 公开了什么

| 位置 | 包含 | 验证 |
|---|---|---|
| [main](https://github.com/ggfgfgf-on/dsh-pulse/tree/a7def492be1f3a21d7f0c37c108f902a91967571) | 共用 Windows 程序、说明、测试和两套轻量合成参数 | 比对标签源码 203 个文件与 ZIP，匿名下载附件和校验文件 |
| [research](https://github.com/ggfgfgf-on/dsh-pulse/tree/35362c5369fb034c5029ae6c7e7d39559bb6520c) | 4,570 份 Git 研究材料，加上 11 份目录、许可及还原支撑文件 | 匿名下载 4,581 个 Git 文件逐一比对；四个运行权重另核对实际下载 |
| [research-v0.54](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.54) | 大型训练张量、缓存、日志、自绘帧、预试、历史附件和历代复盘 | 10 组、27 个分卷，匿名重新下载全部 788,756,592 字节，逐条校验 2,444 份文件 |

研究快照对应 `35362c5369fb034c5029ae6c7e7d39559bb6520c`。以清点时的 14 个 Pulse 项目和完整研究插件为范围，7,025 项中提供 7,014 项。未把依赖安装目录、系统或 Git 缓存计入实验。2 份说明去除了本地工作路径和会话标识，原始数值及失败记录均保留。另有 11 项在[外部来源索引](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/EXTERNAL.json)逐项列出：外部下载 3 项、第三方场景背景 1 项、可重建的程序 4 项、引擎本地设置 2 项、空文件 1 项。原始第三方录音和用户凭据不随卷提供。历史版说明中的内部状态不代表当前公开状况。

[模型条目](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/MODELS.json)共有 685 份，628 种不同文件摘要；含不同种子、重复留档、候选和失败检查点。逐个核对 PyTorch 限权加载、NumPy 禁对象加载和 f32 数组。不能由文件数量推断架构数或上线能力。四份运行参数位于[研究版目录](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/dsh-pulse/authoring/sense)。完整安装待审阅包与历史程序保留在 `fixtures` 组，仅供复核。

根据 [FSD50K 官方元数据](https://zenodo.org/records/4060432)，对 7 份特征矩阵和 12 份局部统计记录提取样本编号，去重后包含 2,163 个原始编号。982 项 CC0、840 项 CC BY 3.0、278 项 CC BY-NC 3.0、63 项 Sampling+ 1.0。320 条开发组中依次为 135、141、38、6。每项列出出处、所用实验、作者和条款；7 条署名字段形似邮箱，改以原作品链接指向作者信息。另有 FSDD 与 Google Speech Commands 等独立条款，详见[署名与数据说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/ATTRIBUTION.md)。授权给别人商用时，应区分原创插件或模型与上游材料。

## 2. 核对办法

研究用户使用 Python 3.11+。不需要 DSH 即可验证文件。

```sh
git clone --branch research --single-branch --depth 1 https://github.com/ggfgfgf-on/dsh-pulse.git pulse-studies
cd pulse-studies
python -I -B restore.py
python -m pip install zstandard==0.25.0
python -I -B restore.py all
python -I -B restore.py all --local
```

只需部分材料时用 `features`、`lab-logs` 或 `history` 等代替 `all`。若只核对下载内容而不解压，使用 `--check-only`。本次已在独立临时目录实际还原后逐文件复核；另通过匿名公开网络下载原卷再次校验。接口限额发生后使用公开源码归档比对 Git 文件及 `raw` 链接的实际内容，未将鉴权访问当作匿名结果。

用户程序提交 `a7def492be1f3a21d7f0c37c108f902a91967571`，ZIP SHA-256 为 `8e9e1147ede1984b508e6fff4559685f8e858bdc04d9a21e6eca40f028c25234`。解压后不安装依赖，333 项回归全部通过。独立 DSH Host 另检验 20 项合成诊断、6 项核验命令。`node experiments/reproduce.mjs` 重新训练并比对两套参数，复算 4,000 条合成流、288 段合成时序和自绘夹具（首次定位 180、跟随 360、停止 180）。没有重跑历史全部训练或把仿真当成真实设备测试。

## 3. 继续实现：同轮只读核验

上一版的慢点是每次应用读回都重新打开文件。受信本地适配器现在可以提供 [openReadWindow](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-personal.3/VERIFY.zh.md)。两次 `read` 都在当前轮次实际读取表格，中间仍要查独立结果，最后核实来源、版本、持有代次和未改变声明。最早证据年龄从打开前算至结束检查，达到 350 ms 就丢弃，整轮预算仍是 2.5 秒。取消过程中迟到的打开结果也会清理。其他适配器和远端路径沿用逐次核对。

测试只在没有已有实例时打开独立隐藏的 Word 和 Excel 16.0，使用临时生成的 6 × 6 表格。保护句柄在同一轮阻止写入和文件替换，试验另验证可写打开被拒。整表路径对 Excel 使用无公式 Value2 数组，对 Word 核对六行文字及结束符，逐格和 OOXML 独立解析须完全一致。文件读数始终只返回未知归属。没有读取用户文件，也不将文档访问适配器自动安装进现用 DSH。

每批六种场景、每应用六个输入，另有两批各 12 份预试。首次 72 份两路，复验另 72 份三路，正式合计 360 次核验。复验中每应用、每情形六种顺序各一次。下表只计需要完整双读的四类情形，每行 24 份。换实例和缺独立解析两类提前退出单独列在总表。

| 批次与应用 | 方式 | 墙钟 P50 / P95（ms） | 达到时效上限 |
|---|---|---:|---:|
| 首测 Word | 每次重开 | 361.311 / 391.166 | 18 / 24 |
| 首测 Word | 同轮只读窗口 | 311.079 / 366.457 | 3 / 24 |
| 首测 Excel | 每次重开 | 224.143 / 255.248 | 0 / 24 |
| 首测 Excel | 同轮只读窗口 | 217.034 / 257.670 | 0 / 24 |
| 复验 Word | 每次重开 | 355.251 / 379.857 | 16 / 24 |
| 复验 Word | 同轮只读窗口 | 305.399 / 338.944 | 1 / 24 |
| 复验 Word | 同轮整表读取 | 170.201 / 200.758 | 0 / 24 |
| 复验 Excel | 每次重开 | 220.413 / 261.963 | 0 / 24 |
| 复验 Excel | 同轮只读窗口 | 204.301 / 254.913 | 0 / 24 |
| 复验 Excel | 同轮整表读取 | 90.656 / 141.999 | 0 / 24 |

复验双读中，整表比重开在 Word 和 Excel 上均为 24/24 对更快。按完整配对重采样 5,000 次，候选减原路平均差分别为 −184.688 ms（95% 区间 −193.503 至 −175.327）和 −123.609 ms（−129.348 至 −117.577）。计时从命令发出至返回并释放，P95 采用最近秩，没有排除冷启动。首测同轮逐格在 Excel 的均差区间跨零，在提前拦截情形反而增加了开销。不是所有场景都能从持有句柄受益。

360 次正式核验均未误认原操作成功，未提供采纳或补发。独立审计拒绝 58 个变造样本。两批之间改进了取消、来源失效及只读基准的提示；保留改动前源码供第一批校验。真实多人协作、跨机漂移、非受控文件结构和持久运行仍待验证。总体 18 项状态保留 6 项限定实测、4 项已接入、8 项部分实现。

[预先约定](PROTOCOL.zh.md) · [整表复验约定](BULK.zh.md) · [首批](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.54/Pulse-50-Reports.zip) · [独立复验](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.54/Pulse-50-Reports.zip) · [审计结果](audit.json) · [安装包核对](verified.json) · [匿名程序下载](public.json) · [匿名研究下载](archive.json)

在本目录执行 `python -I -B verify.py` 核实当前固定版本。可单独运行 `python -I -B audit.py` 复核文档，`python -I -B tables.py` 复核各专题。重新执行安装包回归需要 Windows 与同版本 DSH 测试组件，运行 `python -I -B verify_kit.py`。研究分支是发布前冻结的原始实验快照；复算主程序相对路径时，用同级 `dsh-pulse-github` 放置主分支对应标签。回退程序请先关闭面板、禁用当前安装，再安装[前一预览](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-personal.2)。
