# Pulse for Windows

**0.9.1 正式版 · Windows x64。安装一次 Pulse，打开 DSH 网页的「设置 → 屏幕共享」即可选权限。** 无需另装桌面插件。新装默认为关闭。

- **常用桌面工具**：关闭、仅共享、共享 + 操控、完整接管四档对当前配置的所有会话生效。选好后重启保留，模型按需截图和操作，不逐次弹窗。`/dsh-screen` 查当前档位，`/dsh-screen off` 关闭。
- **临时共享**：只想让本次会话看到几个窗口时，先关闭常用桌面工具，再用 `/pulse screen` 勾选 1–6 个窗口。此处的「全部屏幕」仍是临时只读，独立于四档设置。
- **窗口分镜**：`/pulse servo` 选窗预览。`/pulse story` 快速回看，`/pulse story wide continuous` 边看边分页，`/pulse story finish` 收尾。支持[按时间回看与单格放大](GUIDE.zh.md#窗口分镜连续观察与按时间回看)。
- `/pulse dependencies` 查运行条件和桌面工具来源，`/pulse compatibility` 查工具声明。已有独立屏幕扩展的环境优先沿用原入口。[完整说明](GUIDE.zh.md#范围与依赖)

**个人使用、企业及其他组织内部办公免费，可批量部署。** 员工可以用 Pulse 处理公司业务，也可以向客户交付收费的报表、文档等独立工作成果。无需购买席位或申请激活。

**符合条件的非商业社区项目可以免费复用 Pulse 源码，无需单独申请。** 须有实际功能、修复或适配，完整公开对应版本的源码和构建说明，保留 Pulse 条款并显著署名 **ggfgfgf-on**。只公开外壳、改名重发、销售集成产品或提供付费服务，仍须事先取得书面授权。

**请按代码来源确认许可。** 本源码树适用[源码可用许可 2.1](LICENSE)，保留商业限制。已发布的 [RC3 安装包随附许可 2.0](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-rc.3/LICENSE)，不自动获得 2.1 的社区复用权。参见[使用示例与署名模板](COMMERCIAL.md)。

**0.9.1 正式版支持 Windows x64。** 包含[本地 JavaScript SDK](GUIDE.zh.md#javascript-现场程序b143)，可通过 `pulse_program` 的 `sdk` 动作查询当前安装实例的入口。程序在调用方的 Node 进程执行，可与原有指令程序共享页面互斥、停止和回执处理。另见[环境规划与内存闭环](MULTIMODAL.zh.md)。

**0.9.1 修复**：本地 SDK 可[直接使用 Windows 窗口](GUIDE.zh.md#直接使用-windows-窗口)。普通按钮可直接点击，需要悬停后重新核对的目标可选 `verifiedTap`。执行结果分开报告步骤与目标效果。

**0.9.0 更新**：用 `pulse-continuous` 把操作按决策点分段，`/pulse efficiency` 查批间等待。SDK 新增常驻会话、并行候选规划、按状态选分支和可选的局部画面交接。[使用指南](GUIDE.zh.md#按决策点连续执行090) · [可运行示例](experiments/task-session.mjs)。

**0.8.0 回顾**：主模型为整个阶段写程序，本机在新画面确认后继续。支持[一次运行多个步骤](GUIDE.zh.md#让本机连续完成一组动作)、[按新选区自动匹配视图](GUIDE.zh.md#自动选择本地跟随方式)和[跨任务复核提示](GUIDE.zh.md#程序与复用)。[实测与局限](RELEASES.zh.md#080-实测与边界)。

[首次安装](RELEASES.zh.md#第一次安装) · [从旧版升级](RELEASES.zh.md#升级与回退) · [桌面权限](SECURITY.md)

[版本与下载](https://github.com/ggfgfgf-on/dsh-pulse/releases) · [旧版 0.8.0 · Windows x64](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.8.0/dsh-pulse-0.8.0-windows-x64.zip) · [发布说明与 SHA-256](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.8.0) · [安装与回退](RELEASES.zh.md) · [使用指南](GUIDE.zh.md) · [白皮书 v1.0](WHITEPAPER.zh.md) · [开发进度](PROGRESS.zh.md) · [隐私与反馈](SECURITY.md) · [第三方声明](THIRD_PARTY_NOTICES.md)

**技术白皮书 v1.0 正式版（软件基线 0.3.4）** · [在线阅读](WHITEPAPER.zh.md) · [PDF 版](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v1.0/Pulse-Whitepaper-v1.0.zh.pdf) · [实验报告](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v1.0/Pulse-Experiments-v1.0.zh.md) · [研究包](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v1.0/Pulse-Research-v1.0.zip) · [研究发布与校验](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v1.0)

**检查工具兼容性**：输入 `/pulse compatibility` 查看本版参数声明是否通过本机检查。若模型尚未回复就拒绝请求，可用它定位工具和字段。无需打开窗口或发送模型请求。

**安装或更新：** 将完整包解压到独立目录，在 DSH「插件 → 添加插件」选择里面的 `dsh-pulse`，用 `/pulse version` 核对 `0.9.1`。输入 `/pulse`，在自己的测试窗口先点「仅预览所选窗口」。已有旧版请先看[切换步骤](RELEASES.zh.md#升级与回退)。

想先看计划再执行？可以说：“先判断是否已完成，把每个状态下要做的动作和反馈列成草稿，先不要操作。”参见[从画面生成受限程序](GUIDE.zh.md#从画面生成受限程序)。

[多模态与非屏幕环境](MULTIMODAL.zh.md)支持按来源核对文字、亮度格与声音特征，非屏幕设备只读，仿真仅限内存。可指定独立窗口采集进程，用同行标识复核目标，并按段核对跨应用结果。原生窗口效果需在目标应用中实测。任务中断后，先看[停在哪一段、如何核对](GUIDE.zh.md#任务停下后怎么处理)。未确认的输入不能靠重发来验证。实测范围与限制见[发布说明](RELEASES.zh.md#验证范围)。

**按结果推进。** 可以说：“先看是否已经完成；如果未完成，只在看清当前是哪一步时执行已确认的操作。两个窗口的标志不一致就停。”模型可用多个候选区域处理布局差异，按状态选择已核对的分支。每个分支最多执行一次。[目标、纠错与交接](GUIDE.zh.md#按状态推进任务)

**移动目标和跨窗任务。** 例如：“先确认来源窗口的状态，再检查目标窗口。两边对不上就停；目标移动时只重看尚未发出的移动。”模型按实际画面设置信号、结束条件和复看范围。语音已授权时可在本机问反馈和交接进度。[连续执行与纠错](GUIDE.zh.md#重新定位与交接复核)

**连续任务。** 可以说：“按顺序观察这几个窗口，记录最近 20 次变化，结束后汇报，先不要操作。”模型按任务选择观察时间、采样节奏和结束条件。需要输入时会列出时间、范围和次数供核对。画面帧数不会单独截断任务；共享到期或反馈未确认会停下。明确选择等待重找时，冲突期间不输入，恢复唯一后可按已核对计划继续。会话已停时发“继续”查看，自动唤醒需另行勾选。[运行预算与续接](GUIDE.zh.md#运行预算与续接)

一般操作用常规，短时响应可选快速反应，移动目标用跟随，只观察用监控。模型按授权画面标定。也可以输入 `/pulse` 打开手工面板。

**需要连续观察、跨窗协作或纠错时**，告诉模型最终要看到什么。例如：“等 A 显示完成，再看 B 是否出现一条新记录。遇到两个候选先停。”模型选择采集方式、标定和编写条件。可以在本机逐段核对，检查每段使用的上一步变量，随时暂停。已核对的多段任务可按角色保存和迁移，每次换环境都要用新图重新绑定。[新版控制、核对与复用](GUIDE.zh.md#连续控制与路线复用)

连续操作可等目标中心和图案稳定后再点。普通点击会独立取图复核；重要操作可要求每次重新取图。快速双帧复核默认关闭，仅限受信页面明确允许、本次已核对且不按住的稳定目标中心点击。窗口始终独立复看，点击后仍等待可见反馈。详见[性能与取图方式](GUIDE.zh.md#性能与取图方式)。

页面提供方可把已授权的浏览器局部画面直接接到本机运行器。连续操作优先使用已授权页面直连或窗口。逐帧供图每张图另有工具往返，插件只给建议，由调用方核对并输入。模型可查询旧模板，重新取图、标定后再提议。需要连续跟随时，遇到遮挡或交叉会暂时不给出该目标的位置。[接入方式与限制](GUIDE.zh.md#浏览器局部画面)

无标准控件时可直接共享画面，查找图案、比较两帧或另选区域时序。 在 `/pulse flow` 中选择窗口、读取控件，通过「共享给模型 → 现场推理」按目标生成方案。第一次用某款软件时，可先查找控件、预览入口，再逐项确认。可用已授权的 DOM 或应用 API 连续对照结果，在本机核对文件原文是否新出现，或为已有步骤查找新窗口的对应对象。外部业务需独立回执。第二模型及供应商、图片、语音和声画摘要均需单独选择，模型调用可能计费。详见[操作指南](GUIDE.zh.md)和[核验说明](VERIFY.zh.md)。

输入 `/pulse flow`，选择窗口并读取控件。用「共享给模型」提供任务所需的控件；多窗补看、声音和画面操作都需单独选择。主模型可以按当前读数组织步骤，检查阻塞、预算和结果，并对可逆的状态更改提出补偿。画面序列可在多个固定位置滚动。面板会列出待核对的动作，按 Esc 停止后续派发。

「本机数据 → 通用任务断点与经验」可分别保留四项进度，另行保存、载入或清除导航、动作反馈和状态操作草稿。`/pulse model pair` 可选择本机 CPU 双路采样，仅调整预览节拍。见[操作说明](GUIDE.zh.md)和[本地模型](MODELS.zh.md)。本版只做静态复审、编译及安装核对，实际效果待验收。

`/pulse inbox` 打开本机待办收件箱。用 `/pulse flow` 读取它的输入框，把「登记待办」作为业务核验末步。核对五项内容后，程序用原操作号比对待办表、独立登记流水和再次读回。支持来源编号去重、加密草稿、查找和办结。登记只作用于本机，不发通知或提交外部系统。

多行交接：在 `/pulse flow` 点「网页来源 / 示范」查看受控页。也可先点「示范路线」，按需逐次确认同站导航，再点「带回路线」。在清单开头连续添加 `A1<-web`、`A2<-web`，预演时按行列配对。逐项确认或选「网页 · 成组转填」。每个目标写入前都复读原网页，检测到变化就停止。

多页取值：在 `/pulse flow` 勾选「加密保留余项」。第一页用 `A1<-web`，下一段首项用 `B2<-web:next`。完成当前段后点「继续换网页」，单独确认导航，再重新配对。原窗口及已填字段须仍可核对；未决只查原号。

随后可转填 `B2<-A1`，末步按需选 `B5!save` 或 `C7!receipt`。打开另存和提交新路径分两次确认；业务核验须由应用提供独立来源。点「核对上次 / 任务记录」查看各阶段。

清单为空时，底部仍可独立转填或核对业务。「本机数据」可备份单份技能、恢复为新名称或清理已结束记录。主模型和本机解析不一致时可比较后选择。

在 `/pulse flow` 的「本机数据」点「批量备份、选择恢复与切版核对」，可以备份最多 32 份技能，按技能和版本恢复为独立名称。备份不含回执、断点和执行许可；切版核对与实际切换分开。详见[使用说明](GUIDE.zh.md)。

本页字段名和应用标签不同，可在「任务描述」写 `A的收货城市填为上海；把A的收货城市转填到B的收货地区`，点「协作配对」。本机根据你已确认的标签调整排序；也可仅就未定字段查看候选并询问主模型。逐项核对后才进入只读预演。

「动作示范」可逐页记录勾选字段、滚动方向、页签和末步按钮调用。切回起始页、重读控件再载入。出现原值偏差时，用「诊断余项偏差」比较并重排尚未派发的步骤。

同色目标：`/pulse follow tracks 红色方块 count=3 recover fps=30 seconds=60`。冲突时撤框，`/pulse follow regroup 1,2` 可只重编失联槽位，`/pulse follow review slot=3` 查看对应历史。原生窗口有明确记录标记时可选 `recover uia` 同时核对。

在 `/pulse flow` 的「改口与回看」选择尚未派发的固定文字、勾选或滑块，检查改动及后续转填。可用“先停一下，把城市改成南京”“取消勾选A的提醒”或“把音量调到四十”。可直接键入。已载入的技能可在匹配条件下把余项值更正合并到完整新版本。

麦克风默认关闭。主动开麦后，普通听写和降回声模式均在本机识别前检查声音起点，先暂停后续动作。只有开启降回声才会读取系统声参考。缺参考、播放或疑似重叠时不采用相应语句。

`/pulse listen web` 读取受控浏览器的可见同源链接和列表。`open/next/prev` 使用一次性编号，页面改变后重新读。`/pulse flow` 可在 A–Z 分组中选择窗口和父子弹窗，支持按页浏览单选列表、按操作号复核另存文件、重绑本机加密断点。

跨页任务可在本地规划中写 `选中标签页A的配送；下一页：A的城市填为上海`。标签页选中后自动重读，下一页先预演，不能直接复用旧编号和授权。

新增「续做剩余」：保留尚未派发的步骤；已核对或结果未知的步骤不自动重放。复选框、单选项、标签页、列表项和滑块可指定目标状态，须在本机逐步确认。

**示范与纠错** · 「开始示范」勾选输入框，出现记录后再演示下一步。同批可排顺序，重填同一输入框也能保留。点「版本与改绑」可选最近五版，或把字段指向其他窗口的同类控件。

使用 `/pulse version` 核对实际版本。复核期间改写或替换工作簿会撤销旧勾选。`/pulse listen sources` 可查独立校时入口。[现场能力与试验条件](experiments/field/README.md)。

结构观察按可用时间安排复读。给出语义候选前，最近两次读取均须有效；停止或读取失败时会拒绝结果。可用[隔离 Excel 工作表](experiments/sheet-labels/README.zh.md)复验。

`/pulse follow recover seconds=3600 segment=120` 在当前选窗内观察一小时，每两分钟分段。普通 `visual` 也支持总时长 4–86400 秒；`segment` 可选 4–300 秒。仅报告外观候选。`/pulse listen clock 来源甲 来源乙` 可选 1–4 个已注册时钟，加 `seconds=6` 查看时差、漂移和重新同步情况。

选窗并拖框后，输入 `/pulse follow auto seconds=60`。有过匹配记录的本地视图组可从新选区重新识别，没有可靠匹配就用单框跟随。用 `/pulse stats` 查看实际路线。

已有两张目标样本，用 `/pulse patterns` 查编号后执行 `/pulse follow views 编号甲,编号乙 seconds=12`。希望当前主模型看关键图时，预览拖框后输入 `/pulse follow recover seconds=120 review=hybrid share=images goal=找回原来的蓝色箱子`。目标写在最后。仅共享事件可换成 `share=events`。

`/pulse listen sources` 列出本会话可校时的来源。已打开的普通面板和收件箱可用 `/pulse listen clock local:panel local:inbox seconds=6 resync=each`。一路暂时中断时，其他来源继续；`/pulse listen clock-report` 查看共同末段。进程时差不是音画延迟。

`/pulse follow scene` 多目标场景支持 4–300 秒。`pulse_sense planLive` 只在一次新的结构和文字授权中连读两次，重名或换件时不给出候选。建议不代替独立审批和业务回执。

输入 `/pulse models` 查看 13 条手选路线和 2 种自动采样模式。`/pulse model auto` 只用亮度格；`/pulse model auto-rgb` 允许本机缩略图。自动模式未显示稳定的额外收益，默认关闭。参阅[配置与退出](MODELS.zh.md)。

## 安装与首次使用

需要 Windows x64、交互式桌面、.NET Framework 4.8（含 C# 编译器）、Node.js 22 或以上以及兼容 DSH。验证环境为 DSH 0.3.0-rc.2、Node 24。中文语音另需系统 zh-CN 桌面语音引擎；跟踪外部窗口里的复杂图案需要能通过 `python -I` 导入 NumPy 和 OpenCV。

1. 使用配套的 `dsh-pulse-0.9.1-windows-x64.zip`，核对 SHA-256 后完整解压。[公开附件](https://github.com/ggfgfgf-on/dsh-pulse/releases)以实际发布版本为准。离线包带 JS 运行依赖、QuickJS 和可选采样权重；源码快照需自行安装依赖。
2. 在 DSH 的“插件 → 添加插件”中选择包含 `package.json` 的解压目录。使用本地链接期间保留该目录。
3. 输入 `/pulse`。先选一个自己的测试窗口，点“仅预览所选窗口”。预览不需要 Python。安装视觉依赖后再尝试复杂图案跟踪。

| 想做什么 | 命令 |
|---|---|
| 查看或关闭长期权限 | `/dsh-screen`、`/dsh-screen off` |
| 临时选择窗口或只读整屏 | `/pulse screen` |
| 检查运行条件 | `/pulse dependencies` |
| 打开面板 | `/pulse` |
| 多窗连续任务与进度 | `/pulse flow`、`/pulse flow status`、`/pulse flow stop` |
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

停止不能撤销已经提交给其他程序的操作。普通本地跟随默认不开启麦克风或传图。启用会话模型规划或协作观察后，任务文字和所选证据会交给配置的模型。`share=images` 包含整个选窗的缩图。见[共享范围](SECURITY.md)。

## 来源撤销后的统计

自 preview.6 起，在来源撤销、窗口切换或观察结束后，短时间保留一份脱敏的终态摘要，供 `/pulse stats` 查看本轮结束原因、帧数、跳过数以及同窗记录计数。摘要不保留目标键、实例、框、来源 UUID、应用记录或选择码；新观察开始后立即清除上一轮摘要。

## 核验失败原因码

只读核验失败会附带 `[verify:原因码]`，以便分别处理时钟过期、来源撤销、回执不符、顺序证据异常、超时、取消、绑定变化和其他不可用状态。原因码不含目标键、位置、来源 UUID 或应用错误文本；它不证明业务成败，也不会自动重发操作。`pulse_sense list` 可在同一会话和工作区的 60 秒内查看最近一次中断的 `lastVerificationFailure`。完整定义见 [核验协议](VERIFY.zh.md)。

## 同名、同貌和旁声

需要区分外观相同的对象时，先用 `/pulse listen sources` 查看支持同窗场景的应用。在 `follow scene` 的对象列表后加 `records=来源名`。实例变化时停止跟随；缺少证明时不显示位置。标定双麦克风还可用 `pair=100 front=20` 获取前向声学线索。方向不等于说话人身份，不影响紧急停止。[使用方式与接入要求](SOURCES.zh.md)。

## 核对上次操作

输入 `/pulse verify` 查看当前支持的来源。页面同值只说明此刻相符。支持顺序核验的远端适配器可识别不属于当前请求的回复和来源重启；普通命令遇到旧远端适配器会注明缺少顺序检查。指定 `ordered` 会在不支持时停止核验。只有已注册的应用提供独立回执、且前后复读一致时，才报告该笔操作已生效。遇到超时、换人接管或记录被替换，会停下并说明原因。[使用步骤与适配器约定](VERIFY.zh.md)。支持的本地适配器会自动在一次打开期间读取两次，仍使用 `/pulse verify api 来源名`，无需额外打开窗口或文件。

[交接单操作与限制](GUIDE.zh.md) · [多来源只读核验](VERIFY.zh.md) · [第 63–87 版研究与软件提交对照](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/HISTORY.zh.md)。

## 源码、实验与研究资料

仓库包含插件源码、合成训练的[预读参数](sensor-model.json)和[采样参数](servo-model.json)、[预读生成器](test/train-sensor.js)、[采样生成器](test/run-servo.js)、自绘数值夹具和测试。研究资料和历史研究权重已单独收录在[同仓库的 research 分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research)及配套数据卷，普通安装包不包含这些档案；正式版完整包另附校验锁定的采样组件。详见[内容与适用范围](PROGRESS.zh.md#安装包组成)。

运行 `node experiments/reproduce.mjs` 可在本机用合成数据重建两套参数、核实数值夹具。参见[实验资料清单和复现方式](experiments/README.md)。

**研究入口：** [研究目录、归属与复核](RESEARCH.md) · [v1.0 复核指南](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/README.md) · [历史权重与检查点](https://github.com/ggfgfgf-on/dsh-pulse/blob/research/MODELS.json) · [第 62 版研究归档](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.66)。

## 从源码测试

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

完整测试会编译临时 Windows 程序，部分测试会显示自有测试窗。无需真实用户文档、麦克风录音或模型账户。卸载前输入 `/pulse close`，在插件管理器中禁用或移除，再处理本地目录。

**English.** Pulse is a Windows plugin for DSH. Personal and internal business use, including company-wide deployment and paid work producing independent deliverables, is free. Qualifying noncommercial community projects may reuse and distribute Pulse code with complete matching sources, retained terms and visible credit to **ggfgfgf-on**. Commercial integration and reuse or redistribution outside those permissions require prior written approval. This source tree uses [source-available license 2.1](LICENSE). The [RC3 release](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-rc.3/LICENSE) remains under 2.0. See [examples and attribution](COMMERCIAL.md).
