# Pulse 通用桌面自动化｜当前工作交接

对应[白皮书 v0.53 §3.1.46、§3.2.30、§3.3.7](../pulse-hybrid/REALTIME_AUTOMATION_PLAN.zh.md)。**主模型负责按任务提供、修改和复用能力；Pulse 是它的通用底座。** `pulse_story` 提供可撤销的两秒历史分镜、原尺寸局部、应用声时序、按选区核对的轨迹与历史对象状态；`pulse_sense` 负责按需多模态读取和播报；`pulse_skill` 已接通工作区技能创作、修订、连续观察和限时复查，`pulse_chain` 已接通只读多步组合和建议草稿；预填宿主仅在受控临时表单接通，真实 Office 的生成副本走独立试验，常驻技能写入仍然分离。

**查进度或续做：** 先读[实施总计划](../pulse-hybrid/Pulse_实施总计划.zh.md)或[Excel 总表](../pulse-hybrid/Pulse_实施进度总表_49.xlsx)。沿用 B、A、M、N、R 编号登记变更，按需能力同样必须交付。

## 先读这三点

1. 不按游戏、桌面或仿真环境预写一整套独立智能体。主模型需要能查看已有驱动和技能，按缺口创建或修订实现，读回试跑结果后继续修改。Pulse 提供观察、调度、中断、核验和版本管理。纯画面仍可独立工作，UIA 与文字是可选证据。
2. 用户希望技能能长期保存、编辑、复用、回退。保存的是做法，不能保存上一次的操作许可。熟练度只影响推荐，不改变可操作范围。
3. **恢复要区分三件事：** 重新加载定义、根据当前值跳步、证明崩溃前操作的结果。第三项已用本机独立测试宿主、控制器和业务服务验证三者同时退出后重开。服务换主前，旧请求仍可能生效。无操作号时，即使应用和文件都读到目标值，也不得追认旧动作。

## 已有成果与边界

|模块|已验证|仍未证明|
|---|---|---|
|主模型编写只读扩展|在真实插件中修订适配器并重绑技能，36 个新布局符合预期；新进程复用和回退通过。|单次 JSON 处理的首轮结果不代表实时观察。|
|主模型编写连续观察|自绘 WGC 宿主 144/144：72 个轨迹判断正确，72 个异常或停机回合无旧输出。相同末帧清空记忆时 18/72 正确。|当时面板仅开放 `delta` 和 `workMs`，本轮未采集用户窗口。观察单次最长 3 秒，无跨次自动续跑、业务写入或鼠标派发。|
|多模态输入与调度|接通独立文字、亮度、应用音、时钟和本地播报。Duplex 与固定 80 ms 各 120 回合均通过；已验证主模型可只选亮度。|应用按进程树隔离，窗口内其他标签页不能单独归因。用户混音、麦克风、真人双向语音和原生模型待实测。|
|声音分类|本机 YAMNet 及可选小词表，独立留出 48/50。|警报 4/5，敲击 6/7，不可用提示音认定业务成功。|
|0.1 单技能、0.2 连招|SQLite 存版本；模拟表单按唯一 ID 核对或预填 note、label。子技能改版会阻断原连招。单技能可删除；连招支持禁用和恢复旧定义。|连招未接 Windows UI Automation（UIA）。旧定义回退不能撤回已写入的数据，也不代表已完成业务恢复。|
|0.3 示范草稿|按动作、字段和顺序合并；至少 3 次声明成功、跨 2 个会话才提议。草稿默认不启用。|UUID 去重和自报 readback 不能证明任务相同、业务成功或用户许可。不同应用的相同步骤不能据此共用技能。|
|0.4 独立执行账本|先提交意图，释放写锁后再调用测试回调；所有计划步骤的最新尝试均已核验才允许结束。|基础接口仍接受调用方给出的对账结论与退出状态。|
|0.5 隔离联测|复用连招定义和版本校验，按操作 ID 绑定执行。宿主核实旧执行者状态，独立回读模拟应用的持久回执、触发器事件及终值。|进程探测和同步 SQLite 应用不能代表真实应用的异步请求。摘要仅用于关联，尚未实现可信签发。|
|43 双应用实测|真实 Excel 和 Word 临时副本共 126 个任务，18 次进程硬退出，12 次独立核实并恢复，6 次无证据保留未决。|源文件、确认和重启由试验生成与控制；未验证真实多人应用及异步后台保存。|
|44 在途恢复|144 个任务，停后继续核实旧步骤；18 次停后落盘、6 次仅回执迟到。30 次控制器硬退出，24 次独立核实后完成。|执行方受理与授权由试验宿主控制；未接入真实用户文件或远端服务。|
|45 三进程接管|112 项正式任务、116 轮三进程退出、312 个业务变化，另两组各 12 次竞争和部分接管。|仅含本地夹具，未测实机断电、远端幂等凭据和真人确认。|
|46 HTTP 重连|八步任务 144 项，152 轮重开，16 个已过保留条件的任务保持未决。先服务登记后本地激活，另测 12 次在线旧主。|本机回环，服务明确支持操作号和持久步号。跨机、人工重新许可和实际外部业务待验。|
|动态 UI 预检|自建 WinForms 按钮，经现有 Surface.Read/Commit。20 ms / 125 ms 两档各 30 次启用均正确，P95 为 50.98 / 133.05 ms；同种子复测 55.91 / 134.78 ms。|两次 20 ms 方案都未达到 P95 ≤50 ms 的建议值。只验证预先取消、同名替换；没有测执行中的停止、多应用、主模型或人工确认。|
|纯视觉面板|自绘无字客户区第三批：180 次初选、360 次平移及 180 次干扰撤框均符合预期。仅验候选，模型回程用模拟回复。|同尺度小样本不能证明对象语义；尚未验收真实视觉模型、持续动画、跨应用或写操作。|
|无字动画离线对照|另在自有动画窗采 150 条轨迹；相同像素逐帧回放时固定模板通过 90 条、时序候选 150 条。遮挡后只在明确重选时恢复。|按 145 ms 模拟抽样候选仅通过 28 条；尚未接入面板，真实模型与跨应用待验收。|
|独立时钟实时采样|三种策略各 270 回合，固定 145 ms、32 ms、自适应分别严格通过 90、118、117。自适应少取 8.32% 的帧（对固定 32 ms）。|仍有迟到旧框；在途停止和阻塞过期均按预期撤销。未接入默认面板。|
|发布前视觉复核|固定 32 ms 三策略各 270 回合；先撤框再定位的严格通过为 161/270，偏离时间少于直接发布，但无框更多。|局部不变无法证明全图唯一；单独缩放复测中重复帧复用使偏离增加。两者均未接入默认面板。|
|全图竞争与独立速度更新|1,080 个实时回合中，速度分离组完整位置覆盖 261/270，正确时间 68.40%。独立框外竞争对照中，全图检查及时拦截三类副本。|仍有 24 次风险后发框；固定 50 ms 有效期降低了正确时间。未接入面板。|
|独立窗口帧时钟|WGC 事件唤醒及时交付 1,511/1,650 次变化；阻塞恢复首读 30/30 最新，停止后未发布旧帧。|调用 PrintWindow 可能改变 WGC 到达行为。真实像素的离线计时重放及时定位 858/1,440，未接到默认面板。|
|WGC 联机预检|同一个自绘窗口中实际匹配、撤框和停止，990 回合三组分别通过 240/330。提前撤框降低偏离，未延长正确标记时间。|真实计算压力下，版本保护会造成持续无框。重新打开同进程会话要用已测试的 SessionCamera，未升级默认面板。|
|快速搜索与框外竞争|同频 990 回合，16 ms 重绘时局部精搜＋全图否决及时命中 617/750，原尺寸全图 501/750，双倍全图 1/750。|快速方案的偏离时间仍占 46.08%；网格降采样有误发，独立分流复测 180 回合，未替换默认后端。|
|动态有效期|13 类 1,170 回合，高速组动态时限偏离 14.07%，固定 75 ms 偏离 44.03%。原生接口在定时器未清理时也按期失效。|动态时限高速无框 59.58%；发布时仍可落后于应用。只读预检，未换默认面板。|
|模型首框只读交接|1,530 回合，连续复核应接续 150/150、负例误接 0/360；只看首尾误接 60/360。|真实单框解析器＋模拟回包，首帧后 200 ms 时限；不能排除唯一对象选错或采样前发生的替换。未接入默认模式。|
|秒级预跟踪与真实 Flash|234 个脚本回合全部通过；12 次官方图像响应中 7 次有效，5 个正例接续，2 个风险明确拦下。|5 次原格式未通过，另 6 张静态新图不能当作实时改善。仅自绘窗，复杂背景、不可见替换与语义误选未解决。|
|只读 UIA 身份对照|自有 WPF 窗口五类各 30 对。持续核对编号 150/150 正确匹配或暂停；仅核对控件键 90/150，重复编号、原位复用各误匹配 30 次。|夹具通过 HelpText 和 ItemStatus 暴露合成编号和变更序号。未向控件派发操作，未接入主模型或真实应用。|
|面板只读记录核对|手选目标，在请求前和模拟模型返回后按窗口、控件、所属行、业务编号与版本重查。无充分证据时暂停，不生成确认项。|仅测自有 WPF 窗口和约定标记。没有验证任意应用提供的编号、真实模型判断或 UIA 写入。|
|无专用标记的标准表格|自有 WPF DataGrid 按列标题和行容器关联编号与值，25 个固定场景：3 个正确预览、21 个暂停、1 个停止。|仅核对指定两列；依赖已知总行数。不能从当前页证明后台完整性。|

轮询数字是失败后的休眠时间。计时从控件启用返回到按钮 Click 回调；两次同种子数据分开报告。两批各自 20 ms / 125 ms 组在 50 ms 内完成 26/30、8/30 和 25/30、9/30。不得把这些数字解释成完整任务耗时。

## 必须先解决的问题

|优先级|具体风险|进入下一阶段的验收条件|
|---|---|---|
|P0 重复或遗漏操作|旧 `combo.execute()` 仍在事务内更新内存表单。0.5 在账本事务外调用模拟应用；不能据此推断外部提交只执行一次。|继续绑定稳定业务操作 ID、版本、任务代次、目标与参数。真实应用必须另有业务证据。|
|P0 错对象或过期授权|同名按钮、虚拟列表复用、账户切换、计划改口可能使之前的定位失效。确认布尔值没有绑定具体计划，释放数据库锁之后也可能发生变更。|每次调用重新确认应用和版本、窗口所属进程、本次控件身份、业务记录 ID、旧值及权限。派发前核对当前代次与版本，变更即停。停止后不得新增旧代次派发，已发动作单独对账。|
|P0 误把声明当事实|演示方提供成功标记；独立账本的 reconcile 也由调用方声明结果。来源真实不等于业务结果正确。|隔离采集、执行和评分。可信测试宿主记录来源和步骤关联，独立读取目标应用的最终状态，关联当前执行、目标和回执。外部声明只供审阅，不计晋升分。拒绝证据缺失、过期或串任务的记录。|
|P0 动作仍可能在途|0.5 遇到 `dispatching` 先检查派发进程。进程退出后，异步应用仍可能在处理请求。|无法确认退出则维持未决；不能凭超时或进程退出断定未生效。后续须验证迟到的应用回执。|
|P1 经验固化错误|重排后同名记录、历史版本成功或同一场景反复练习会抬高熟练度。|按应用版本、任务语义、布局、技能版本分组；记录失败、纠正和未决，留出新场景验证。用户明确修改优先，连续失败降级，禁止自动扩大权限。|
|P1 持久化隐私|技能名、库、备份与导入文件可能保留个人信息。摘要不等于匿名。|只留核验必要的最少数据；定义存储权限、保留期、清除和备份规则。不得保存授权、凭据、原始业务值、截图或长期复用的窗口句柄。|
|P1 重试预算|0.4 只有单次派生限制；0.5 在同一操作内跨步骤累计次数和时间。|只有应用明确拒绝、无写入且旧值一致的 `set_value` 可重新确认后重试。最多 2 次，首次绑定后 60 秒内，退避 250/500 ms。|

## 崩溃后的判断规则

例如“预填备注 → 保存”：进程在保存之后、记录回执之前退出。重启时表单上看见备注，只能证明当前显示值，不能证明保存已落盘。先核对目标记录的持久状态和应用回执；无法区分时停在待核对，不再点保存。

|记录|处理方式|
|---|---|
|无意图或 prepared|不自动派发；重建任务上下文、重新验证版本和授权。|
|dispatching|可能尚未执行，也可能已经生效。先确认旧执行者不再运行，再对账，不能因等待超时就重试。|
|awaiting_verify / uncertain|收到调用返回也不算成功。只做独立回读；信息不足时暂停并说明未决步骤。|
|not_applied|不算完成。仅明确证明未生效且动作本身可安全重试时，重新确认后显式创建有来源的尝试。发送、提交、删除等不自动重放。|
|verified|只认可同一任务和目标下经独立核实的步骤。恢复时复查前置条件；全部必需步骤通过才结束。|

## 可复核证据与下一步

- 离线回归 **73/73**：原 42 项、独立账本 12 项、联合故障测试 19 项。工作区根目录运行 `python -B -m unittest discover -s pulse-motor-memory`；仅跑联测则在本目录运行 `python -B -m unittest -v test_rehearsal`。
- `note → label` 每步各注入意图前后、动作前后、账本回执前后六个子进程硬退出点，共 12 个场景。动作前退出的 2 例缺少业务证据，保持未决且不补写；其余 10 例经必要的对账与重新确认后完成，逐例核对目标、写入次数及终值。
- 另测旧执行者仍在运行、停止与新代次、子技能改版、目标替换和歧义、权限漂移、回执丢失或串步。前置回执在准备后或应用落笔前消失时，阻断后续写入。重试时间边界用模拟时钟验证，另起进程验证累计次数。
- [只读对照](../pulse-ui-lab/readonly/README.zh.md)：在 `pulse-ui-lab/readonly` 运行 `node bench.mjs verify paired02` 和 `node test-score.mjs paired02`。业务复核组有 60 次正确匹配、90 次正确暂停；应用事件至正确稳定读数 P95 36.887 ms（n=150）。13 项离线评分负例通过。
- [只读记录核对](../dsh-pulse/README.md)：在 `dsh-pulse` 运行 `node --test test/record.test.js`。4 项协议测试及 1 项 Windows 联测，后者检查 16 个具名暂停原因，另验停止、换选和退出后的迟到回复。完整插件测试 `node --test test/*.test.js` 为 34/34（含视觉测试）；与历史 150 对只读预检、73 项 Python 回归分别计数。
- [无标记 DataGrid 报告](../dsh-pulse/results/GRID.zh.md)：在 `dsh-pulse` 运行 `node test/grid-evidence.js verify results/grid-v1.json` 复算，`node --test test/grid.test.js` 重测。正式批次没有输入或滚动变化；不要调用 `GridPattern.GetItem` 枚举屏外单元格。
- [非文字视觉定位与复现](../dsh-pulse/results/CANVAS.zh.md)：在 `dsh-pulse` 运行 `node visual/host.js` 本地试用，`node visual/bench.js verify ../results/canvas-v3` 复算。视觉入口不等 UIA 成功；拖框跟踪不读取文字。
- [列表范围辅助对照](../pulse-ui-lab/scope/README.zh.md)：仅凭可见计数 420/600 满足全量证据条件；合成独立清单复核 600/600，其中 540 次为暂停。此清单不是通用视觉任务的先决条件。
- [无字动画与安全重选](../pulse-ui-lab/motion/README.zh.md)：在 `pulse-ui-lab/motion` 运行 `node score.mjs verify motion01` 复算或 `node score.mjs replay motion01` 重放像素。候选不是已安装功能，普通视觉面板仍用固定模板。
- [纯视觉实时采样与回放](../pulse-ui-lab/scheduling/README.zh.md)：在 `pulse-ui-lab/scheduling` 运行 `node score.mjs verify online01` 复核并用 `python -I -B audit.py online01` 重放 6,944 个采集结果。第 410 号回合有一次启动越界，已在新版本修复并单独短测。
- [发布前复核实验](../pulse-ui-lab/freshness/README.zh.md)：在 `pulse-ui-lab/freshness` 运行 `node score.mjs verify fresh01`、`python -I -B audit.py fresh01`，另用 `node zoom-score.mjs zoom01` 核对独立缩放复测。
- [全图确认与速度记忆](../pulse-ui-lab/competition/README.zh.md)：在 `pulse-ui-lab/competition` 运行 `node score.mjs verify global01` 与 `python -I -B audit.py global01`。独立竞争、背景变化与实采风险分开计数。
- [窗口采集预检](../pulse-ui-lab/frameclock/README.zh.md)：在 `pulse-ui-lab/frameclock` 依次执行 `python -I -B score.py clock01`、`python -I -B wake_score.py wake01 clock01`。独立采集和同窗干扰分开报告，图像及时交付与定位回放不得混用。
- [WGC 在线闭环与压力复测](../pulse-ui-lab/online/README.zh.md)：在 `pulse-ui-lab/online` 执行 `python -I -B evaluate.py online01` 与 `python -I -B audit.py online01`；高负载另用 `python -I -B overload.py score stress01`。尺寸失效和重开自检用 `python -I -B native_check.py`。
- [快速搜索与相位保护](../pulse-ui-lab/fastvision/README.zh.md)：在 `pulse-ui-lab/fastvision` 运行 `python -I -B assess.py fast01`、`python -I -B replay.py fast01`，另运行 `python -I -B verify_phase.py score phase01`。主批次与补充批次分别计数。
- [标记动态有效期](../pulse-ui-lab/validity/README.zh.md)：在 `pulse-ui-lab/validity` 执行 `python -I -B assess.py life01`、`python -I -B replay.py life01`；同轨迹诊断用 `python -I -B same_stream.py life01`。原生到期自检为 `python -I -B native_check.py`。
- [模型首框交接](../pulse-ui-lab/handoff/README.zh.md)：在 `pulse-ui-lab/handoff` 运行 `python -I -B assess.py bridge01`、`python -I -B replay.py bridge01`、`python -I -B attribution.py bridge01`；真实尺寸故障另运行 `python -I -B build.py fault`。
- [长等待复核](../pulse-ui-lab/longwait/README.zh.md)：在 `pulse-ui-lab/longwait` 运行 `python -I -B assess.py sample01`、`python -I -B audit.py sample01`；改为 `model01` 可离线复核已经获取的官方 Flash 样本。`flash` 采集和静态探针 `send` 会实际调用服务，普通复算无需联网。
- [主模型编写扩展验收](../pulse-ui-lab/authoring/README.zh.md)：模型从 `pulse_skill` 的 `list` 开始。独立复核在 `pulse-ui-lab/authoring` 运行 `node replay.mjs`，不会修改工作区的正式能力库。
- [带记忆的短时观察](../pulse-ui-lab/streams/README.zh.md)：`pulse_skill` 的 `list` → `watch`。面板一次性来源需用户在采样预览后输入 `/pulse observe`；若已有普通面板，先 `/pulse close`。无来源用 JSON 回放，切勿拿回放结果充当现场证据。
- [多模态验收](../pulse-ui-lab/multimodal/README.zh.md)：先 `pulse_sense list`。双进程同音回归运行 `node verify.mjs duplex01.json` 和 `node verify.mjs fixed01.json`。`node historical.mjs` 用前版快照核对旧表格与模块清单。
- [P0 实机验收](../pulse-ui-lab/p0/README.zh.md)：R01 已有三批各 104 回合和四策略面板时钟对照。R02 已验进程树与故障注入，用户麦克风与混音未采。R03 新集 195/270，逐类召回未过门槛，未换线上词表。
- [05 声文前兆与策略选择](../pulse-ui-lab/precursors/README.zh.md)：旧 Sync 覆盖 78→90/100，但新窗两次均净少 2/1,024。回退规则与按明暗择优均未上线。下一轮在同预算内按目标身份区分紧邻事件；独立采集各策略请求的帧，重测负载与通道缺失。
- [06 分镜](../pulse-ui-lab/storyboard/README.zh.md)：正式入口 `/pulse story`，主模型通过 `pulse_story list → sheet → zoom` 回看。不要把 `historical` 作为实时状态。继续做连续目标身份与小字单格核验；当前按需采集两秒，不是全程录制。
- [07 原图与应用声](../pulse-ui-lab/story-detail/README.zh.md)：`/pulse story detail app` 在主动选窗后生效。主模型从同一格取原图局部。`near` 只代表时间相邻，`incomplete` 必须报缺测。下一步优先核对同形目标、滚动、音源切换和预算达限。
- [08 历史轨迹](../pulse-ui-lab/story-track/README.zh.md)：`/pulse story track` 只返回历史外观，未做业务身份认证。下一步核对跨应用同形替换、重排和独立编号；中断后重选不能补上过去的空白。
- [09 对象状态与预测](../pulse-ui-lab/story-state/README.zh.md)：`track` 返回本段临时编号；`state` 按已完成帧查询，估计与后帧核对分列。未过匀速基线门槛，不进入实时执行。
- [10 动作分支](../pulse-ui-lab/world-action/README.zh.md)：应用内四种动作逐条复位运行。`pulse_skill probe` 可以复现只读估计。N18 仅实验，后续单时延实验另列。
- [11 单时延与回执](../pulse-ui-lab/world-simple/README.zh.md)：用 `node example.mjs lateMissing reverse --compare` 复现未见效果但随后生效的案例。[离线交互](../pulse-ui-lab/world-simple/replay.html)覆盖 54 种组合。未决不自动重试。
- [12 限时复查](../pulse-ui-lab/review-loop/README.zh.md)：正式 `pulse_skill review` 可用，先看[入门样例](../pulse-ui-lab/review-loop/example.json)和[回执示例](../pulse-ui-lab/review-loop/receipt.json)。只读交接不证明任务成功。
- [13 多假设状态与对账](../pulse-ui-lab/outcome-memory/README.zh.md)：`node example.mjs first 5 1 --audit` 先看当时的估计再读独立记录。[交互回放](../pulse-ui-lab/outcome-memory/replay.html)可比较相同早期提示。
- [14 经验学习与换版](../pulse-ui-lab/experience-check/README.zh.md)：[重点表速览](../pulse-hybrid/Pulse_重点表速览_14.html)。只在隔离试验中记录分组权重，不将概率当回执。下一步在非模拟来源验证换版标识与无提示漂移。
- [15 统一观察和核验恢复](../pulse-ui-lab/field-integration/README.zh.md)：已在隔离 DSH 宿主对真实浏览器、适配器与重启进行验证。`/pulse listen sources` 查看已加载宿主是否支持。版本切换不继承权限；没有独立事务凭据不续写统计。
- [16 只读技能链与独立示范](../pulse-ui-lab/skill-chains/README.zh.md)：`node quickstart.mjs` 复现两步组合。先核身份，再核状态。复用的是方法，现场每次重新授权。下一步在独立业务接口上验证真实凭据和多目标范围。
- [17 未替换方案与受控连招](../pulse-ui-lab/candidate-review/README.zh.md)：[双库预填](../pulse-ui-lab/candidate-review/prefill.py)只对本轮创建的测试表有效，错对象、未决、首步后退出分别验收。真实执行仍受 §3.4 限制。
- [18 实时策略](../pulse-ui-lab/live-advisors/README.zh.md)：加载新版插件后，`/pulse periodic precise` 与 `/pulse event precise` 只改预览间隔。先核实 `pulse_sense list` 的 `liveAdvisors`，回放补检与现场识别分开。
- [19 自动选路与语音定位](../pulse-ui-lab/auto-observe/README.zh.md)：加载后看 `liveAdvisors` 中 `auto`。选择的是发生反馈的格子。相关提示只记录，回放可试算；发布前需分开验证真实任务和信噪。
- [20 自动找格与噪声](../pulse-ui-lab/feedback-loop/README.zh.md)：`/pulse discover precise` 只控制预览建议。换位快退没有过实测保护线。已有回放中可显式选增强，保持原分类。
- [21 分镜外观复核](../pulse-ui-lab/object-feedback/README.zh.md)：`/pulse story inspect` 后使用 `list → sheet → compare`。视觉连续不等于业务身份。可信 API 的 `history.strategy` 不授予执行权限，双库写入局限于模拟应用。
- [22 连续跟踪与同窗应用记录](../pulse-ui-lab/continuous-evidence/README.zh.md)：`/pulse story motion [api 名称]` → `list` → `sheet` → `motion`。历史日志只能中止，不能授予动作。临时双库回读必须单独核对业务实例、权限、执行期限和变更结果。
- [23 实时跟随](../pulse-ui-lab/live-continuity/README.zh.md)：`/pulse follow [uia] 左,上,右,下` 复用选窗预览，`pulse_follow` 只查询。失联不提供位置；重新对应后另起一段。任务交还时优先看在途结果、标记稳定性及样本时效。
- [24 无控件视觉与操作依据](../pulse-ui-lab/screen-first/README.zh.md)：以画面为始，拖框后 `/pulse follow visual`，仅按需开启 UIA。重现后另起未确认候选，未决不重复提交。
- [25 多目标与开销](../pulse-ui-lab/visual-discovery/README.zh.md)：`/pulse follow find` 选色形、方位或唯一文字；`again` 仅同窗再次查找。小块先走 CPU，端到端优先核对采样和启动。
- [26 实时性能](../pulse-ui-lab/fast-preview/README.zh.md)：不同颜色的目标可在 `/pulse uniform precise` 预览上用 `follow fast`，默认 30 档 4 秒。先看反馈率、变化等待、丢失和 CPU，再决定是否使用 60 档。
- [27 自动调速与回读](../pulse-ui-lab/adaptive-preview/README.zh.md)：同一快速入口使用 `fps=auto`。静止退档、运动提速、慢窗限速。若首帧起动敏感，优先比较固定 60。
- [28 短闪与时效](../pulse-ui-lab/event-wake/README.zh.md)：`/pulse flash 红色圆形` 以窗口帧事件唤醒，只计明确消失后的唯一出现。若看重图案消失前的反馈，短于 33 ms 的样本优先对照固定 60。
- [29 直接读回和范围](../pulse-ui-lab/direct-readback/README.zh.md)：`source=direct` 明确启用；整窗优先核对短时反馈，局部用于限定候选。先等待首帧，触边不计。直接整窗本机反馈中位数 4.39 ms，P95 19.57 ms。
- [49 公开个人版](../pulse-ui-lab/verified-handoff/README.zh.md)：`/pulse verify` 先查询当前核验能力。公开源码在独立的个人仓库，主研究目录和内部权重不随包发布。只有注册且声明核验能力的适配器才能给出真实回执。
- [48 发布审阅和接管](../pulse-ui-lab/release-readiness/README.zh.md)：诊断包与内部插件分别验证，尚未授权开源。接管时不能单靠内容版本排除旧写；在实验目录执行 `python -I -B verify.py` 复核保留材料。
- [47 同值和归属](../pulse-ui-lab/unreceipted/README.zh.md)：`outcomeProbe` 已在隔离宿主验证；当前常驻工具列表未提供。先运行 `python -I -B proof.py` 复核，不启动 Office。未决步骤不得重发，采纳只更新当前基准，下一步另行核对。
- [46 断线与重连](../pulse-ui-lab/network-recovery/README.zh.md)：当前可用 `pulse_rule networkProbe` 只读分析显式合成快照；逾期结果、误匹配和交接未确认不能重发。
- [45 重启接管](../pulse-ui-lab/durable-takeover/README.zh.md)：`pulse_rule` 的 `takeoverProbe` 可试跑显式合成断点，`prefix` 和 `next` 不签发写权限。在实验目录用 `python -I -B proof.py` 复核全部正式结果。
- [44 异步任务](../pulse-ui-lab/async-recovery/README.zh.md)：`receiptProbe` 只接受合成事件，不授权、不重发。`python -I -B proof.py` 复核所有正式轨迹，无需启动 Office。
- [43 双应用核验](../pulse-ui-lab/application-proof/README.zh.md)：先运行 `python -I -B proof.py` 审核已有证据，无需启动 Office。新时钟显式选择 `pace=even`，可在同一预览中提前 20 秒内用 `/pulse prepare scene`。
- [42 时间条件与试跑](../pulse-ui-lab/temporal-events/README.zh.md)：先确认靠近与区域进入，再累计有效停留；`pulse_rule eventProbe` 可作合成点单帧漏采诊断。时间规则仅给本轮只读提醒，不修改真实写入门槛。详见[进度与竞品](../pulse-ui-lab/temporal-events/PROGRESS.zh.md)。
- [41 多对象场景](../pulse-ui-lab/visual-scene/README.zh.md)：用户预览后显式发起 `/pulse follow scene`，空格分组、逗号分外观，`pulse_follow` 读取当前可见候选、空间关系和本轮历史。失效时撤框。当前会话未重载。
- [40 多视图外观重找](../pulse-ui-lab/appearance-bank/README.zh.md)：用户先用 `/pulse learn badge view` 保存外观，`/pulse patterns` 查编号，再显式启动 `/pulse follow views`。只有外观候选，不是业务身份。当前会话未重载。
- [39 纯视觉多目标](../pulse-ui-lab/visual-tracks/README.zh.md)：用户精确预览后可用 `/pulse follow tracks 红色方块 count=2`。只读当前编号和重现候选，不能确认身份。未重载当前会话。
- [38 逐帧位移和应用实例](../pulse-ui-lab/identity-memory/README.zh.md)：`association:motion` 只核对外观连续性。`record` 还要求用户显式指定兼容应用来源。没有可用来源时不推断身份，旧接口继续独立使用。
- [37 多示范与短期阶段记忆](../pulse-ui-lab/stage-memory/README.zh.md)：仅适合前奏顺序已知的任务。`pattern.stages` 允许终态备选和一次短空白。当前会话未装载，先检查 `pulse_rule list` 是否含阶段说明。
- [36 起始时钟与换档门槛](../pulse-ui-lab/context-policy/README.zh.md)：新版显式 `contextProfile` 使用 13 帧估计，当前 12 项均不换档。新接口已在独立宿主验证，接续时先查实际宿主能否接收 `context:true`。
- [35 代价学习与未见任务验证](../pulse-ui-lab/policy-learning/README.zh.md)：直接调用 `pulse_rule recommend` 查询少漏、均衡或少扰的历史建议。当前宿主实查通过，未更改已有默认。少漏的独立新窗口差值跨零。
- [34 等待预算和连续疑似](../pulse-ui-lab/adaptive-review/README.zh.md)：预算只影响首个清晰起点；14 ms 有速度收益也有干扰损失，较长过渡需复查。先检查实际宿主是否已支持 `pattern.adaptive`。
- [33 细节与时序复查](../pulse-ui-lab/visual-recovery/README.zh.md)：细节需用户在框选后明确追加 `detail`。主测 16 ms 组有损失，残缺首帧复验 23/48；同一记录重放分开统计。当前宿主应先核对 `detailedPatterns` 是否可用。下一步检查多个疑似帧、活动条件时限和更广区域的有效性。
- [32 预览图案示范](../pulse-ui-lab/visual-exemplar/README.zh.md)：模型按编号引用本地轮廓，最多两处参照。主测双参照完成 96 次确认，另有 7 次干扰；终版三尺寸确认 47/48。宿主须先支持 `/pulse patterns`。优先核实帧内时序和不确定后的恢复。
- [31 组合规则与局部参照](../pulse-ui-lab/frame-integrity/README.zh.md)：按相同任务计，干扰通知 34→6，仍有 2 条组合通知来源不清。终版三尺寸顺序 18 次确认、30 次反例无通知；规则只提示。先看 `pulse_rule list` 的说明中是否有 `pair` 和 `anchor`。工作区插件已验，交付时原会话尚未加载新接口。
- [30 本地反应规则](../pulse-ui-lab/reaction-window/README.zh.md)：`pulse_rule` 负责定义与合成试跑，`/pulse rules` 给出用户专属版本命令。默认直接读回，`rapid` 明确请求短间隔。主测 484 次通知中 435 次有完整应用确认；先核对原帧，不用后续回执补齐。
- [下一步检查](../pulse-hybrid/MULTIMODAL_CHECKPOINTS.zh.md)：补事件分类弱项，用合适的独立设备验证实麦、混音、回声和音频模型路由；不要继承上轮来源许可。
- 单框与有限候选的同图比较保留为后续专项。未能确认身份时重选，不自动重发。真实应用和写入按 §3.4 分开验收。
- 动态预检历史日志可在 `pulse-ui-lab` 中用 `node bench.mjs verify main` 和 `node replica/bench.mjs verify main` 复算。World、Value 保留为研究线索；Duplex 只做可选采样，预测与历史成功率不能替代当前回读。
- 旧 Hybrid 为独立冻结实验，576 次测量不支持混合模型替代 GRU。逐帧模型重放、正式报告、归档与清洁目录验证仍单列，沿用该实验的暂停约束。

## 文件入口

- [白皮书与验收门槛](../pulse-hybrid/REALTIME_AUTOMATION_PLAN.zh.md) · [原型试用说明](README.zh.md) · [动态控件预检](../pulse-ui-lab/README.zh.md)
- [单技能](motor.py) · [连招](combo.py) · [草稿提取](drafts.py) · [独立账本](ledger.py) · [退出测试](test_ledger.py) · [测试子进程](crash_worker.py)
- [联合执行器](rehearsal.py) · [模拟应用与独立回读](sim_form.py) · [联合故障测试](test_rehearsal.py)
- [主模型调用](../dsh-pulse/planner.js) · [控件校验](../dsh-pulse/native/Window.cs) · [旧实验交接](../pulse-hybrid/HANDOFF.md)
