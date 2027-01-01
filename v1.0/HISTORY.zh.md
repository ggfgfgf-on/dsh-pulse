# 研究版次与软件版本对照

Pulse Research v1.0 · 2027-01-01 · [研究发布页](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v1.0) · [实验报告](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v1.0/v1.0/Pulse-Experiments-v1.0.zh.md)

## 研究稿 63–87

原研究分支最近的独立发布为 [v0.66 · 第 62 版](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.66)，其软件参照是 preview.12。下表的候选稿号从存档标题逐条取出；带 preview 的程序只是当时的本地基线，不代表 GitHub 有同名发布。

第 63 版兼有 preview.12 对照与 preview.13 候选记录；64–66 的部分试验复用 preview.14。第 67–85 版和第 87 版主要按设计变化整理，不能由代码存在推导出现场通过。第 86 版有 preview.35 的本地包与使用说明，无独立编号白皮书可供核对。第 87 版的开发计划以 preview.36 为基线，候选稿后续增加了 Beta 141 的说明。

表末列是**当前软件中可交叉核对的对应模块**，不是历史候选源码的永久地址。早期未发布稿仅提炼技术结论与证据边界，不向外分发个人目录、内部界面、完整日志或第三方素材。

| 版次 | 候选稿 | 相关软件 | 议题 | 记录 | 限制 | 0.3.4 对照 |
|---|---|---|---|---|---|---|
| 63 | v0.67 | preview.13 | 业务回执、撤销与改口 | 两进程七类断点；同机网络十类停止与重连；多语言控件只读复核。 | 未验证外部业务或断电。候选耐久记录发生中断。 | [README.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/experiments/field/README.md) |
| 64 | v0.68 | preview.14 | 结构读取与 Excel 时限 | 把读取和截止时间分开；20 组测试中给出 5 个候选。 | 没有授权输入，也未用屏幕画面独立确认。 | [README.zh.md](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/experiments/sheet-labels/README.zh.md) |
| 65 | v0.69 | preview.14 | Excel 到 Word 的表格规划 | 9 个任务中实际执行的 14 次变更，有 13 次下一状态预测匹配。 | 试验代码负责实际变更，预测不授予写入权。 | [field.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/test/field.test.js) |
| 66 | v0.70 | preview.14 | 实拍长时定位 | 保留原包停止、重查、探索性运动三条路径和完整分母。 | 只测一个公开序列；未通过长期定位验收。 | [visual-recovery.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/test/visual-recovery.test.js) |
| 67 | v0.71 | preview.15 | 连续清单与外观重找 | 按已确认的字段组织多步，重现物体先做候选复查。 | 候选相似不能替代身份确认。 | [FlowPlan.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowPlan.cs) |
| 68 | v0.72 | preview.16 | 示范中间状态 | 同一控件反复变化时分别记录步骤，保留转填所依赖的中间值。 | 只比较起止两次读数会丢失过程。 | [FlowLesson.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowLesson.cs) |
| 69 | v0.73 | preview.17 | 非文本状态与续做 | 复读勾选、选择和数值状态；已发未决项先核对。 | 只能从可证明的前缀继续。 | [FlowRemainder.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowRemainder.cs) |
| 70 | v0.74 | preview.18 | 跨页重读 | 切页后重新定位，先生成下一页预演。 | 上页坐标与旧许可不能直接转用。 | [FlowPages.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowPages.cs) |
| 71 | v0.75 | preview.19 | 多窗口、列表与另存 | 明确来源、目标和文件结果，重名时要求重新确定。 | 代码路径未证明任意软件另存成功。 | [FlowSaveAs.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowSaveAs.cs) |
| 72 | v0.76 | preview.20 | 语音更正与来源漂移 | 更正未派发部分，来源漂移时停止沿用旧值。 | 未建立真实口音与回声条件下的正确率。 | [FlowCorrection.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowCorrection.cs) |
| 73 | v0.77 | preview.21 | 同貌与示范偏差 | 外观重现重新建候选，比较动作与预期差异。 | 遮挡后身份需要独立证据。 | [visual-tracks.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/authoring/visual-tracks.js) |
| 74 | v0.78 | preview.23 | 网页到原生窗口 | 把网页来源、控件变化、业务回执分开核对。 | 只有安装和页面状态不能证明业务落账。 | [FlowHybrid.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowHybrid.cs) |
| 75 | v0.79 | preview.24 | 跨应用原号绑定 | 网页行和后续字段绑定同一任务，逐项读取。 | 目标换件后必须刷新。 | [FlowBinding.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowBinding.cs) |
| 76 | v0.80 | preview.25 | 多行跨窗转填 | 按行重新核对字段与余项，再继续清单。 | 不能从一行外推下一行的成功。 | [FlowColumns.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowColumns.cs) |
| 77 | v0.81 | preview.26 | 本机待办登记 | 区分字段一致、已登记和实际办结。 | 只有接收应用能提供办结证据。 | [InboxStore.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/InboxStore.cs) |
| 78 | v0.82 | preview.27 | 改口后的依赖链 | 重算尚未实施的转填链，排除在途操作。 | 旧语音事件不得推进新清单。 | [FlowSpeechGate.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowSpeechGate.cs) |
| 79 | v0.83 | preview.28 | 局部遮挡 | 歧义仅冻结受影响目标；保留仍有依据的其他轨迹。 | 不能由模拟外观推断真实身份。 | [visual-tracks.test.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/test/visual-tracks.test.js) |
| 80 | v0.84 | preview.29 | 网页示范和迁移 | 把导航过程与来源提示保存为可复核技能。 | 新布局、新页面都要重读。 | [FlowWebLesson.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowWebLesson.cs) |
| 81 | v0.85 | preview.30 | 多路来源重同步 | 来源可分别重建，只在共同时间区间比较。 | 断线前后的片段不可直接拼接。 | [clock-series.js](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/authoring/sense/clock-series.js) |
| 82 | v0.86 | preview.31 | 异名字段选择 | 候选编号限制主模型的角色，结合本地字段匹配。 | 模型选择不能替代原页面复核。 | [FlowRolePlan.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowRolePlan.cs) |
| 83 | v0.87 | preview.32 | 备份与版本切换 | 区分技能副本、未完成任务与回退目录。 | 回退包不撤销外部写入。 | [FlowMigration.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowMigration.cs) |
| 84 | v0.88 | preview.33 | 跨页归集与嵌套弹窗 | 携带原号归集分页结果，按当前窗口和弹窗重新核对。 | 弹窗关闭本身不等于保存成功。 | [FlowBundle.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowBundle.cs) |
| 85 | v0.89 | preview.34 | 列表行名与同名字段 | 从实际可见的行名定位，保留原任务上下文。 | 同名仍不唯一时不自行选择。 | [FlowList.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowList.cs) |
| 86 | 无独立稿 | preview.35 | 引导与逐行配对 | 从 preview.35 候选包确认原生表格多列配对、列表与引导入口。 | 未找到独立第 86 版白皮书；不补造 v0.90 或测试成绩。 | [FlowGuideScan.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowGuideScan.cs) |
| 87 | v0.91 | preview.36 | 接手、改道和跨记录 | 按前缀和新观察重新规划；保留多源时差区间及改道限制。 | 实施基线为 preview.36；候选稿后续注记到 Beta 141。 | [FlowHandoff.cs](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/native/FlowHandoff.cs) |

## 软件里程碑

以下是与研究主题有关的 25 个公开提交锚点，并非所有提交或发布清单。开发版、候选版和首发修正构建沿用原记录称谓。已发布软件标签中，0.3.0 首发与构建 2、3 的差异保留。

| 阶段 | 固定提交 | 重点 | 证据变化 |
|---|---|---|---|
| Beta 30 | [19db55b](https://github.com/ggfgfgf-on/dsh-pulse/commit/19db55bc8e1cac0d7590033e8705f523a5671b3e) | 窗口内执行与恢复 | 固定目标和范围，保存原号。 |
| Beta 35 | [08a6cc9](https://github.com/ggfgfgf-on/dsh-pulse/commit/08a6cc907b9f6c9632ea1a68dc1d2522a730e329) | 阶段证据与时钟拆分 | 将读图之前的等待与实际取图区分。 |
| Beta 40 | [d19c5ef](https://github.com/ggfgfgf-on/dsh-pulse/commit/d19c5ef41c0694323918af75af8363c50ab7b623) | 有界预取与阶段交接 | 诊断时效、退让和证据覆盖。 |
| Beta 45 | [2b8ae19](https://github.com/ggfgfgf-on/dsh-pulse/commit/2b8ae194d9011674412c4928bc0e5b034fda26e1) | 外部帧与局部反馈 | 坐标基于原始图像，响应按环节计时。 |
| Beta 50 | [2beeb71](https://github.com/ggfgfgf-on/dsh-pulse/commit/2beeb710126808bc369814b26fbd08e978d2d445) | 视觉分支与余项 | 有条件地生成未发步骤草稿。 |
| Beta 85 修订 2 | [17529d7](https://github.com/ggfgfgf-on/dsh-pulse/commit/17529d71e7e8a1482d1a0cfc0b5ca12a7aabcbd6) | 取图隔离与可视交接 | 分离读取与核验，保留交接约束。 |
| Beta 100 | [609db6e](https://github.com/ggfgfgf-on/dsh-pulse/commit/609db6e80ba796eb80f4e7560773eeed10061649) | 感知组合与设备只读 | 保护条件与多源复核；设备无写入通道。 |
| Beta 120 | [c52e68c](https://github.com/ggfgfgf-on/dsh-pulse/commit/c52e68cbe961e6a48aaaa2988022fb1609275072) | 轨迹恢复、终态复读 | 区分变化、候选重获和任务结果。 |
| Beta 120 修订 3 | [36bfeec](https://github.com/ggfgfgf-on/dsh-pulse/commit/36bfeecfa97452b61dec64b5eca3b9053287fc12) | 工具兼容性 | 数组唯一性留给本机验证。 |
| Beta 140 | [9442a10](https://github.com/ggfgfgf-on/dsh-pulse/commit/9442a10cb27b4faa8ec8c54e1a5ffa474b6b0c3f) | 时效与任务结果 | 输出局部反馈及业务证据。 |
| Beta 140 修订 5 | [76d2bad](https://github.com/ggfgfgf-on/dsh-pulse/commit/76d2bad760420da9281dd398a2b0bd47e01d7214) | 采集背压与内存供图 | 拒绝旧帧，控制投机读取。 |
| Beta 141 | [908786b](https://github.com/ggfgfgf-on/dsh-pulse/commit/908786bcc59aed29552254e12d6536bfef4a080b) | 小区取图与重获 | 核对恢复请求与实际采纳。 |
| Beta 141 后续 | [d0f8d03](https://github.com/ggfgfgf-on/dsh-pulse/commit/d0f8d030696d38788cb0a4f573c003e9f33faabe) | 本地修订汇入 | 统一局部反馈、交接延续与恢复核验。 |
| Beta 142 开发 | [0103a74](https://github.com/ggfgfgf-on/dsh-pulse/commit/0103a742c90d8b0ecc9d87b96b929b52e72c0db8) | 环境规划 | 读数、建议与内存仿真分开。 |
| Beta 143 开发 | [5cfd98b](https://github.com/ggfgfgf-on/dsh-pulse/commit/5cfd98b5e3d6b80e118f17ff0504e16966e0ccbc) | 浏览器 SDK | 本地回调与指令程序共享页面约束。 |
| RC1 | [ea6a65b](https://github.com/ggfgfgf-on/dsh-pulse/commit/ea6a65be56c0c4c2500e03639f986c2ee0dd9f13) | 冻结功能范围 | 以合成订单和自有工作簿进行试用。 |
| RC2 | [5f91af4](https://github.com/ggfgfgf-on/dsh-pulse/commit/5f91af4c4b765c64ce5af6567b402eb5e3c37bc8) | 只读桌面 | 增加整屏只读与依赖检查。 |
| RC3 | [87a9396](https://github.com/ggfgfgf-on/dsh-pulse/commit/87a9396b1edd2e8700e458c70559ec308ecdc2eb) | 持久共享选项 | 独立权限档位与桌面工具。 |
| 0.3.0 | [f1c43a1](https://github.com/ggfgfgf-on/dsh-pulse/commit/f1c43a1e944f4e87500500ad69c72537f8355dd3) | 首个正式基线 | 连续分页分镜、桌面工具和本地 SDK。 |
| 0.3.0 构建 2 | [2184468](https://github.com/ggfgfgf-on/dsh-pulse/commit/218446843411ef55d5bb5aba4a4b6bc9b4592fa6) | 命令修正 | 修正分镜命令变量引用。 |
| 0.3.0 构建 3 | [4b30a6e](https://github.com/ggfgfgf-on/dsh-pulse/commit/4b30a6ef4baaf89a3ae2931d3cdc25dc42fa448b) | 动作尾段和旧帧 | 为持有与反馈预留时间，修正同步停止。 |
| 0.3.1 | [18c094a](https://github.com/ggfgfgf-on/dsh-pulse/commit/18c094a0115d0d5b56c29b863accd74920e2d855) | 触发与收尾 | 已承诺动作在批准预算内完成。 |
| 0.3.2 | [e393651](https://github.com/ggfgfgf-on/dsh-pulse/commit/e3936517de9ec70f36bc596389b6062f3038a945) | 回执与分镜 | 驱动等待有界，保留未决；局部瞬变优先。 |
| 0.3.3 | [e406ca3](https://github.com/ggfgfgf-on/dsh-pulse/commit/e406ca34012054cd0e5f75d740a7bb57136f7596) | 派发时钟 | 把长按计时和回包等待分开。 |
| 0.3.4 | [b867819](https://github.com/ggfgfgf-on/dsh-pulse/commit/b8678195477baf99a0af32b060b22fe772e1a32e) | 接收端与证据冲突 | 接收端时长、冲突否决、隔离和缩图前小区域检测。 |

## 版本引用

- 本次研究版本为 `research-v1.0`，软件固定在 `v0.3.4`。研究资料新增不会改写已经发布的安装包。
- 第 87 版公开整理可从[原始软件标签](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.4/WHITEPAPER.zh.md)查看，研究版 v1.0 以这些目标为索引，重写实测与结论。
- [第 62 版研究快照](https://github.com/ggfgfgf-on/dsh-pulse/tree/research-v0.66)与[第 50 版数据卷](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.54)继续按当时的索引和许可复查。
