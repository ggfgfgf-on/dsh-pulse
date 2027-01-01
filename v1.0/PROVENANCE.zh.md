# 研究材料来源与数据字典

发布：`research-v1.0`。软件：`v0.3.4`，提交 `b8678195477baf99a0af32b060b22fe772e1a32e`。下表把**原始观测**、**从当时报告摘出的统计**和**本次重新计算**分开。

| 数据文件 | 来源与内容 | 本包可以复核什么 |
|---|---|---|
| [release.json](data/release.json) | 0.3.0 构建 3 清单、0.3.1–0.3.4 验证记录、B143 试用与五阶段安装记录 | 安装包摘要、回归数量、步骤顺序、样本边界。 |
| [goals.json](data/goals.json) | 原 20 项方向和优先级，结合本次证据重新判定范围 | 逐项查软件固定标签；等级为编辑判断，不能求平均完成率。 |
| [modalities.json](data/modalities.json) | 0.3.4 多模态说明及接口定义 | 7 种非空组合和参考入口；不是 7 套模型跑分。 |
| [editions.json](data/editions.json) | 24 份有编号候选稿及 preview.35 的现存发行说明 | 63–87 共 25 条；缺少的独立稿用 null 表示。 |
| [versions.json](data/versions.json) | 公开软件仓库的里程碑提交 | 软件开发、候选、正式版本的引用。 |
| [field.json](data/field.json) | 第 63 版的多语言页面、局部停止、断线、改口与生成场景 | 不含原文字、订单和连接标识；按行重算拒绝与未决。 |
| [tables.json](data/tables.json) | 第 64 版 Excel 及第 65 版跨应用表格试验 | 仅保留枚举状态与读数；重算已执行的步骤。 |
| [tracking.json](data/tracking.json) | 第 66 版的逐帧 IoU 计分类及 12 个窗口的原始汇总 | 恢复类别、命中率、可评价重现次数和延迟；不含坐标、图像或标注。 |
| [sampler.json](data/sampler.json) | 第 60 版固定与自适应采样历史对照，作为后续分镜设计依据 | 检查分子分母与配对净差；区间与代价取原报告值。 |
| [actions.json](data/actions.json) | 0.3.1–0.3.4 发布时留存的隔离窗口和浏览器实验 | 确认回包延迟与投递延迟不同；不同测量不拼接。 |
| [story.json](data/story.json) | 0.3.2 局部短闪、0.3.4 真实像素合成与录屏索引汇总 | 核对 320 个位置与 3,236 个输入帧；录像不在包内。 |
| [replay.json](data/replay.json) | 本研究版随附脚本在已核验的 0.3.4 包上独立复跑 | 9 个事件序列；不替换既有发布记录。 |

## 处理规则

- 采用字段白名单。实验保留案例顺序、匿名类别、计数、相对时间与状态枚举；不含帐号、原始单元格、个人路径、实例号、进程号、截图或音频。所有输入均来自历史受控实验或公开来源的派生统计。
- 表格预测只按实际落地后的独立读回状态编码。`match` 比较 `predicted` 和 `observed`。网络记录 `writes` 是已落地写入数，不是恢复重发数。
- 计时事件为同页首个输入事件的相对毫秒。`releaseAt` 或 `dispatchMs` 若出现，仅表示本机时刻；设备与接收端不同钟域的绝对值不能直接相减。`actions.json` 中 `v033.candidate`、`package` 是两轮；`v034.requestDelay` 选成品对照。
- 跟踪输入为 [VOT-LT 2018](https://www.votchallenge.net/vot2018/dataset.html) 的 [carchase 序列目录](https://data.votchallenge.net/vot2018/longterm/description.json)。只发布派生计分记录，不分发原始素材。`sourceLogSHA256` 对应实验中保留的观察日志；前两路来自同一份日志。H=命中，M=有框未报，N=无框未报，W=框不匹配；本批未发生无标注时出框。按顺序展开 `[类别, 连续帧数]`。
- 软件许可、模型和第三方来源：[正式版来源](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/SOURCES.zh.md)、[依赖声明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/THIRD_PARTY_NOTICES.md)、[研究署名](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/ATTRIBUTION.md)。原研究分支的 `INDEX.json` 和 `restore.py` 仅覆盖旧数据卷，本次用独立 `FILES.sha256`，不改旧摘要。

## 证据上限

校验摘要可查文件是否一致；计分复算可查分母和状态条件；重跑可查当前机器是否出现类似行为。三者均不自动提供独立第三方验证。试验未覆盖现场业务误操作概率、实际物理设备稳定性或长期 SLA。
