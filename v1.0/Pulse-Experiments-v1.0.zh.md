# Pulse 实验报告｜从第 63 版到软件 0.3.4

研究发布 **v1.0** · 2027-01-01 · Windows x64 · 软件基线 [b867819](https://github.com/ggfgfgf-on/dsh-pulse/commit/b8678195477baf99a0af32b060b22fe772e1a32e) · [研究发布页](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v1.0)

本报告回答三个可以独立检查的问题：在途动作什么时候应该停？哪些目标可能在缩图时丢失？出现漏检后，应该怎样保留分母？以下按证据来源拆开候选开发、隔离实测和正式程序回归。越过版本的对照不能合并成一次总测。

[技术白皮书](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/Pulse-Whitepaper-v1.0.zh.md) · [复核脚本](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/verify.py) · [研究包说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/README.md) · [研究时间线](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/HISTORY.zh.md)

## 1　计时不能用回复时间代替送达时间

### A31｜触发结束不等于持有结束

隔离 Windows 消息接收器，普通按住与三键组合申请 420 ms，触发窗口 600 ms。组合按键按 ArrowUp、ArrowLeft、Space 的顺序送达，逆序释放。记录的时长从第一条按下到最后一条松开；三键共同生效的区间可能更短。拖动记录的是全程，不能按 420 ms 的目标评判。

| 手势 | 接收端 ms | 移动点 | 尝试 | 反馈 |
|---|---|---|---|---|
| tap | 422 | 0 | 1 | 1 |
| ArrowUp+ArrowLeft+Space | 432 | 0 | 1 | 1 |
| drag | 731 | 32 | 1 | 1 |

### A32、A33｜延迟回复和丢失回复

0.3.2 在隔离 Edge 页的按下已经生效后扣住驱动回复。停止触发一次松开，`seen=0`，原号保留为待核对。驱动未排空时不能以另一个绑定重发。此处只验证取消，不证明正常持有时间正确。

下一组固定使用接收窗口记录的 `pointerup − pointerdown`。延迟组在按下已生效后扣住回复 310 ms；丢包组不交付按下回复。候选实现与正式包独立运行，单位为毫秒。

| 情形 | 请求 | 0.3.2 | 0.3.3 候选 | 0.3.3 成品 |
|---|---|---|---|---|
| 对照 | 200 | 212 | 209 | 211 |
| 迟回包 | 200 | 527 | 205 | 203 |
| 丢回包 · 短 | 200 | 800 | 208 | 212 |
| 丢回包 · 长 | 1060 | 800 | 1073 | 1066 |
| 丢回包 · 点击 | 0 | 801 | 1 | 0 |

发布说明中 205、208 和 1073 ms 来自候选实测；成品同条件测得 203、212 和 1066 ms。两个批次没有混用。0 ms 是事件时间差四舍五入到毫秒的结果。所有截留回复的动作仍待核对。

### A34｜让按下晚到，而不是让回复晚到

隔离 Edge 页，申请 200 ms，保持按下和松开有序。在提交按下到页面之前人为增加 0、155、245 ms，比较四种条件。下表取成品对照中页面事件的整数毫秒。单元格是**实际观察到的间隔**，不是允许误差。

| 路径 | 无延迟 | 加 155 ms | 加 245 ms |
|---|---|---|---|
| 0.3.3 原版 | 209 | 37 | 1 |
| 0.3.4 派发 | 213 | 36 | 1 |
| 0.3.4 接收 | 213 | 205 | 2 |
| 0.3.4 执行 | 208 | 205 | 未派发 |

旧版三次均返回 `complete`。新派发模式后两次为 `hold-unverified`；接收模式末次为 `hold-mismatch`；整段执行模式末次 `not-sent`。`not-sent` 不等于此前的移动没有发生。四组均无业务成功声明。接收模式使用同一页面的可信事件，整段执行模式使用本机受控适配器；不同页面和驱动需要独立验证。

**复现时差异说明。** [软件发布说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/RELEASES.zh.md)中 155 ms 延迟下的 208 ms 为开发验收单次值。这里固定采用正式包受控对照中的 205 ms。随研究包附带的脚本另跑一轮，逐条保存在 [replay.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/data/replay.json)，不替换原结果。

| 本次复跑 | 0 ms | 155 ms | 245 ms |
|---|---|---|---|
| dispatch | 214 | 47 | 2 |
| receiver | 209 | 211 | 2 |
| executor | 207 | 209 | 未派发 |

### A34｜否决、暂停与清理

应用日志模拟器在松开后 6 ms 给出同号拒绝，同时图像夹具让按钮变色。两种持有时间、相同判断规则；记录的是输入尝试，非已生效写入。

| 版本 | 持有 ms | 尝试 | 接受的反馈 | 结果 | 未决 |
|---|---|---|---|---|---|
| 0.3.3 | 0 | 1 | 0 | `feedback-conflict` | 是 |
| 0.3.3 | 165 | 2 | 2 | `complete` | 否 |
| 0.3.4 | 0 | 1 | 0 | `feedback-conflict` | 是 |
| 0.3.4 | 165 | 1 | 0 | `feedback-conflict` | 是 |

- 暂停组：按住期间暂停，松开后有独立终态出现。旧版等待恢复导致 `finish-timeout`，新版允许收尾，完成终态验读。两版都只派发了一次。
- 预取组：只读来源收到 69 ms 预算且忽略取消。旧版停止到关闭 3308 ms，成品 9 ms，开发验收一次 8 ms。此数是运行器退出时间，不是旧请求物理终结或用户首次响应时间。
- 来源隔离：故障页 A 为 `feedback-timeout`，重绑同一页面受阻；独立目标 B 完成，A 原号仍可检查。没有独立身份的来源不能用来绕过待核对状态。
- Windows 消息：0.3.4 同一夹具把接收窗口的处理延迟设为 60 ms。普通点击占用 68 ms，鼠标长按、空格、三键组合分别为 428、427、429 ms。成对提交并不能让繁忙的目标线程立即处理。

原记录：[actions.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/data/actions.json)。复测：[浏览器 SDK](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/test/sdk.test.js)、[宿主生命周期](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/test/page-lifecycle.test.js)、[原生时限](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/test/action-window.test.js)。

## 2　采样、分镜和跟踪分开计分

### S60｜为什么要保留固定采样对照

复用第 60 版两批各 96 个合成场景。每项策略每批 1248 次读取，共同可评分机会数随场景而变。第一批为修复后重跑，第二批冻结策略后使用不重叠种子。新增和丢失是第二批相对固定策略的逐事件差异。

| 策略 | 首批 | 冻结复验 | 新增 | 丢失 | 净差 |
|---|---|---|---|---|---|
| fixed | 184/367 | 226/374 | 0 | 0 | 0 |
| sync | 212/367 | 220/374 | 66 | 72 | -6 |
| value | 206/367 | 219/374 | 66 | 73 | -7 |
| filter | 196/367 | 202/374 | 69 | 93 | -24 |
| auto | 219/367 | 208/374 | 67 | 85 | -18 |
| auto-rgb | 194/367 | 207/374 | 63 | 82 | -19 |

亮度格自动策略由 219/367 转为 208/374。冻结复验的配对差区间为 −10.88 至 +1.06 个百分点，未显示稳定优势。另有自绘窗口 CPU 候选批次，固定、自动、彩色自动分别 46/87、41/87、40/87。只算命中事件，三者 P95 为 61.373、52.079、52.108 ms；按每次漏检计 300 ms 的平均代价则为 158.815、174.394、176.852 ms。两种口径给出不同的排序。

数据：[sampler.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/data/sampler.json)。区间来自历史报告，脚本复算命中变化，不重建抽样区间。原始公开说明和审计程序见[自动采样对照](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/experiments/auto-sampler/README.md)。

### V32｜运动背景中的单帧提示

三个 8 秒、60 fps 的指纹序列，各 480 帧、上限 12 格，每组 3 次单帧提示。旋转图案、连续滚动、间歇滚动分别从 0、0、1 次入选变为 3、3、3 次。这里检验选帧器面对已有特征的表现，不能推出原始小图案一定能进入特征。

### V34｜从真实像素开始的对照

深灰 1024×576 位图中出现金色方块，前后各一帧空白。左上角 x 为 128 至 142、y 为 80 至 94，步长各 2，交叉得到 64 个位置。每一尺寸都在同一组位置测试。记录中重新编码数均为 64。

| 边长 px | 旧短 | 新短 | 旧长 | 新长 |
|---|---|---|---|---|
| 4×4 | 0/64 | 64/64 | 0/64 | 64/64 |
| 8×8 | 63/64 | 64/64 | 25/64 | 64/64 |
| 12×12 | 64/64 | 64/64 | 59/64 | 64/64 |
| 16×16 | 64/64 | 64/64 | 64/64 | 64/64 |
| 20×20 | 64/64 | 64/64 | 64/64 | 64/64 |

短分镜由 255/320 升至 320/320，长分镜由 212/320 升至 320/320。两模式共享输入，不作 640 个独立事件。测试还检验右下重点区与另一处变化同时出现的情形、像素一致时不重复发出变化提示。见[原生位图用例](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/test/OverviewCheck.cs)。

三段既有窗口历史逐段解码，再等比缩到 1024×640，保留原 30 fps。共 1124 + 616 + 1496 = 3236 帧，按 8 秒段取图，依次入选 55、36、55 格。反应测试中 5 个绿色区间均保留。另两段只记录入选格数，不给出没有标注的准确率。原录屏和应用内容未公开。数据：[story.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/data/story.json)。

### F66｜负结果：一条长序列仍会失去目标

历史候选使用 [VOT-LT 2018](https://www.votchallenge.net/vot2018/dataset.html) 的 carchase 序列。共 9928 帧，第一帧用于初始化；其余 9927 帧中，8659 帧有参考框、1268 帧没有参考框。与标注框的交并比 IoU ≥ 0.5 记命中。原包和重查按 30 Hz 回放，运动延续是在看过结果后对同一序列做的非实时探索，不是留出验证。

| 路径 | 命中 | 有框未报 | 命中率 | 候选段 | 重现命中 |
|---|---|---|---|---|---|
| 原包 | 66 | 8593 | 0.762% | 1 | 0/26 |
| 三帧重查 | 177 | 8482 | 2.044% | 25 | 4/26 |
| 局部运动后测 | 586 | 8073 | 6.768% | 9 | 4/26 |

原包最后一次命中为第 67 帧，第 107 帧停止。三种方法在这批记录中错框和无标注时的出框数均为零。原包报出的 66 个框都正确，但这只说明已报出的样本，不能代表 8659 次有标注的机会。

27 个无标注区间中，最后一个一直持续到结尾，只有 26 次可评重现。两种后测的四次找回分别晚 25、164、372、11 帧。多出 409 个命中帧并未增加可找回的区间。

[tracking.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/data/tracking.json) 提供从第 2 帧开始的分值类别游程和每 900 帧窗口汇总。`verify.py` 展开并逐窗复算，无需图像或标注坐标。原始视频、标注、按帧坐标、训练权重均未打包，不能据此重跑视觉推理。

## 3　从事务到表格

### F63｜七个本地断点与十个传输故障

本地两进程使用独立持久库。各行只复核原操作，不把撤销重试计作写入重发。

| 断点 | 首次查询 | 重送撤销 | 最终记录 | 已写入 |
|---|---|---|---|---|
| before-fence | pending | 是 | no-application | 0 |
| settled-offline | pending | 是 | already-applied | 1 |
| after-fence | stopped | 否 | no-application | 0 |
| settled-first | stopped | 否 | already-applied | 1 |
| partly-written | stopped | 否 | already-applied | 1 |
| cancel-before-send | stopped | 否 | no-reservation | 0 |
| database-replaced | pending | 是 | no-application | 0 |

同机传输组另有十种场景。三笔写入是应用端实际留下的写入，不是重复派发次数。两条仍为未决，不能计作已取消。

| 场景 | 查询结论 | 状态 | 写入 |
|---|---|---|---|
| late-dispatch | missing-receipt | pending | 0 |
| queued-dispatch | no-application | stopped | 0 |
| applied-dispatch | already-applied | stopped | 1 |
| second-step | already-applied | stopped | 1 |
| stop-dropped | no-application | stopped | 0 |
| applied-before-retry | already-applied | stopped | 1 |
| stop-reply-lost | no-application | stopped | 0 |
| owner-changed | owner-changed | pending | 0 |
| lease-expired | no-application | stopped | 0 |
| different-store | no-application | stopped | 0 |

另有 8 个受控订单的建议测试，4 次显式更正。多语言自建页 34 个场景共 50 次读取，11 个候选、23 个放弃、0 次授权操作。合成场景 12 Hz × 300 秒，3600 帧中有 5680 个可见目标机会，找到 5638 次。目标数和帧数不可混算。数据：[field.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/data/field.json)。相关步骤见[现场复核方法](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/experiments/field/README.md)。

### F64 与 F65｜候选数、步骤数与任务数

Excel 自建夹具中 20 次试验为 5 次候选、13 次放弃、2 次来源拒绝。29 次返回读数，0 次写入授权，未另用屏幕画面验证。表格迁移实验另设 4 个 Excel 训练表和 3 个保留表，训练 8 步、验证 6 步，之后 9 个任务采用不同列序。

| 案例 | 应用 | 已执行步骤 | 预测匹配 | 废弃后续 |
|---|---|---|---|---|
| 1 | excel | 2 | 2 | 0 |
| 2 | excel | 2 | 2 | 0 |
| 3 | word | 2 | 2 | 0 |
| 4 | word | 2 | 2 | 0 |
| 5 | word | 2 | 2 | 0 |
| 6 | word | 1 | 1 | 0 |
| 7 | word | 1 | 0 | 1 |
| 8 | word | 2 | 2 | 0 |
| 9 | word | 0 | 0 | 0 |

第 7 个任务里去重直接得到有序表，原本预计仍需另排一次，旧余项被撤下。独立读回推翻预测后再决策。第 9 个冲突案例没有执行，不塞进 14 步的分母。额外的 3 次改口、9 项保护测试和 51 次独立检查单列。数据：[tables.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/data/tables.json)。

## 4　发布验证及证据等级

RC 前 B143 的 5 个受控试用场景全部通过，正式现场样本数为 0。0.3.0 原始标签与后来构建 3 的源码不同，以下版本表在首行明确引用构建 3，不把修正包当作原标签。

| 软件 | 源码 | 测试通过 | 跳过 | 安装包 SHA-256 前 12 位 |
|---|---|---|---|---|
| 0.3.0 构建 3 | [4b30a6e](https://github.com/ggfgfgf-on/dsh-pulse/commit/4b30a6ef4baaf89a3ae2931d3cdc25dc42fa448b) | 不汇总 | — | `9d76efcab00d` |
| 0.3.1 | [18c094a](https://github.com/ggfgfgf-on/dsh-pulse/commit/18c094a0115d0d5b56c29b863accd74920e2d855) | 547/547 | 0 | `ead3faada4b8` |
| 0.3.2 | [e393651](https://github.com/ggfgfgf-on/dsh-pulse/commit/e3936517de9ec70f36bc596389b6062f3038a945) | 560/560 | 0 | `d00b92677a9d` |
| 0.3.3 | [e406ca3](https://github.com/ggfgfgf-on/dsh-pulse/commit/e406ca34012054cd0e5f75d740a7bb57136f7596) | 566/566 | 0 | `bf7fb088d7f4` |
| 0.3.4 | [b867819](https://github.com/ggfgfgf-on/dsh-pulse/commit/b8678195477baf99a0af32b060b22fe772e1a32e) | 573/573 | 0 | `a787e4f0e52b` |

0.3.4 在两个独立工作区使用同一组受控操作，按初始、升级、重启、回退、恢复五阶段各运行 8 次。40 次是重复调用，不是 40 个独立任务。逐文件对比 552 个软件源条目，不含依赖与可选模型；独立部署目录另校验安装清单。

[release.json](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/data/release.json) 含完整摘要、五阶段记录、正式标签绑定及候选时长检查。第 63 版有中断记录；另一次 preview.14 的 CPU 记录只到 61 分钟，不能与别的片段相加。8、24、72 小时连续终点均无此处可报告的通过证据。

## 5　复核范围与引用

运行 `python -I -B verify.py`：核验包内清单，按记录复算上述主要分母、数值和一致性条件。标准库脚本不会打开应用或调用在线服务。它不能证明原始采集没有偏差。独立重跑时按[复现说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/README.md)选择本机浏览器或 Windows 原生测试，保留失败，重新报告设备、时钟与样本量。

引用：ggfgfgf-on，Pulse 实验报告：从第 63 版到软件 0.3.4，研究版 v1.0，2027-01-01，[研究发布页](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v1.0)。研究许可与程序发行许可分列于[发布说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/README.md)。
