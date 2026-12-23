# Pulse 动态控件预检 01

Windows 交互式桌面、.NET Framework 4.x 与 Node 22+。本目录执行 `node bench.mjs verify main` 从既有日志复算，`node bench.mjs run fresh` 在新目录编译实测。不会枚举其他窗口，测试进程只绑定自己启动的 WinForms 子窗口。保留相邻 dsh-pulse 源目录。

固定种子 9123，30 个延迟组，每组两档按随机顺序执行三种情形，均复用原生 Window.cs 的 Read/Commit。125/20 ms 是本台读取失败后的休眠，不是实际读周期，也不是直接切换插件配置。绑定目标后禁用，定时再启用；按同机 QPC 从 Enabled=true 返回至子窗 Click 回调，另等 35 ms 用测试管道取子窗计数和文本。派发前重查身份和有效性。无真实模型、语音、人工等待或物理显示计时。

|休眠|正确|≤50 ms|启用至回执 P50/P95 ms|发现至回执 P50 ms|等待期读取|
|---|---|---|---|---|---|
|125 ms|30/30|8/30|77.16 / 133.05|16.24|60|
|20 ms|30/30|26/30|38.91 / 50.98|16.27|111|

两档各 30 次同名替换（隐藏旧按钮并改另一个按钮名称）和 30 次预先取消均未触发。负例不做轮询；停止在调用 Commit 前注入，只验证取消检查，不测并发中断或已发出操作撤回。测试侧回读不等于插件自行确认业务成功。样本量仅供预检；读取次数不等于 CPU 用量。下一步对照事件唤醒加低频轮询，加入异步取消与多应用验收。

首批 main 中文异常字符串编码损坏，计时和数值不受影响。推荐 `node utf8.mjs fresh2` 在新子目录实测并复算；既有复测用 `node replica/bench.mjs verify main`。同种子复测 20/125 ms 两组 P95 55.91/134.78 ms，50 ms 内 25/30 与 9/30，读取 106/60。复测拦截原因为控件已变化、操作已过期。两批不合并。

## 纯画面与可选结构化证据

[纯视觉定位](../dsh-pulse/results/CANVAS.zh.md)在无控件、无文字的自绘窗口中测试首次框选、平移与失效撤框。[WinForms 列表范围对照](scope/README.zh.md)只评估结构化证据适用时的完整性。两组任务和分母不同，不合并。

[无字动态配对预检](motion/README.zh.md)在同一份连续动画上比较固定与多尺度跟踪器，含逐帧复放和稀疏采样敏感性。它不依赖 UIA、OCR 或主模型，未修改面板执行路径。

[实时采样与中断预检](scheduling/README.zh.md)改用真实应用时钟和在线取帧，逐回合对照固定 145 ms、固定 32 ms 与 32–48 ms 自适应。分别统计漏采、迟到框、停止和撤销时间。

[发布前复核与重定位预检](freshness/README.zh.md)固定请求周期，对照直接发布、局部重取及先撤再定位，按应用时钟区分正确、偏离、无框三个时间段。另有选区外同形物与缩放提前终止对照。

[全图竞争与速度记忆预检](competition/README.zh.md)对照确认帧全局检查、速度更新和标记超时，并区分“图中已经出现竞争目标”与“拿到的仍是变化前的图”。

[窗口帧时钟与事件唤醒](frameclock/README.zh.md)在自有窗口对照 PrintWindow、WGC 轮询、事件唤醒和最新帧缓冲，检测静止回调、同窗干扰与读取积压。

[WGC 在线闭环预检](online/README.zh.md)把真实事件和定位接在同一个回路中，对照直接发布、版本核对、提前撤框，并以另一批真实计算压力样本检查过载时的无框问题。

[高负载局部定位与全局竞争检查](fastvision/README.zh.md)对照双倍全图、原尺寸全图和同帧分工方案，区分发框时已偏离与目标随后移走；另测细网格在不同采样相位的漏检。

[动态有效期预检](validity/README.zh.md)在自绘窗口比较固定 75 ms、固定 12 ms 与动态时限，另用相同轨迹拆分提前撤销消除的偏离与损失的正确时间。

[首框只读交接](handoff/README.zh.md)用真实单框解析器和本地模拟响应，比较整图不变、首尾复核和保留等待期间观察的三种规则，验证中途歧义、坐标移动、停止与尺寸变化。

[长等待与真实 Flash 预检](longwait/README.zh.md)在本地跟踪有限个初始图形。秒级模拟与官方图像请求分开计分，另提供不联网的重放和故障检查。

[主模型编写只读扩展](authoring/README.zh.md)验证了工作区技能目录、代码试跑、反馈修订、依赖重绑、跨进程复用、回退与 36 个新布局。输入为模拟观察，不要求开窗。

[可编程连续观察](streams/README.zh.md)使用一次 `watch` 消化多帧，测试窗口由 WGC 单独绑定。144 回合中，72 次轨迹判断正确，另 72 次按预期暂停或取消。可离线核对同网格的记忆对照。

[声音、文字和亮度的联合观察](multimodal/README.zh.md)覆盖两进程同音、停止、应用切换、离线分类、主模型动态选通道、真实语音播报与原生音频适配器。Duplex 与固定节奏的受控验收均为 120/120，声音语义准确率另计。

[P0 真实短时读回、音源时钟与声音留出](p0/README.zh.md)：等预算 3 批 × 104 回合，配对比较固定、液态、Duplex；另有独立 270 条声音盲测。

[05 声文前兆的贡献与失效](precursors/README.zh.md)：旧流回放、八路配对、主模型撤回候选、同任务换色复验。按已到达证据选帧，分别记录补到和反向漏掉的目标。

[06 短时分镜与历史回看](storyboard/README.zh.md)：WinForms 面板、主模型图像附件、单格放大和切窗清理。分别计量实时命中、事后补回、未入图和主模型误读。

[07 原尺寸历史局部与声音时序](story-detail/README.zh.md)：两批各 32 段受控窗口；同一历史格的像素保真、应用进程树事件与错误关联分别核对。

[08 跨帧历史轨迹](story-track/README.zh.md)：比较只看拼图格和检查中间帧，两批共 64 段；分列正常运动、可见断点和像素不可区分的原位替换。

[09 轨迹状态与预测](story-state/README.zh.md)：两批共 64 段，位置和速度按已采完的画面估计，核验未胜过匀速基线，保留全部反例。

[10 动作条件推演](world-action/README.zh.md)：同一受控初态分四种动作，逐支取图和回执，800 条留出路径。误差优于假设立即生效，未胜单系数模型。

[11 单时延估计与独立核验](world-simple/README.zh.md)：两批 720 次操作请求，明确量化初态、观察和回执的贡献。可直接打开[离线回放](world-simple/replay.html)。

[12 限时复查与未决交接](review-loop/README.zh.md)：576 次操作请求、五种等待策略；另测 36 对按请求读取的物理次数。可打开[复查实验室](review-loop/replay.html)。

[13 多假设记忆与独立对账](outcome-memory/README.zh.md)：两批 768 个模拟请求，独立对账核实 430 条早期未决。可查看[概率回放](outcome-memory/replay.html)。

[14 分应用经验与独立对账](experience-check/README.zh.md)：两批 40 条时间线，5,035 条有效反馈进入受控经验库，真实业务效果另验。

[15 结构化来源与旧模型复核](field-integration/README.zh.md)：真实 Edge 目标跟踪、工作区核验统计、动作后果估计、声学回放与多步相位预测。见[逐项进展](../pulse-hybrid/Pulse_重点表速览_15.html)。

[16 只读技能链与示范](skill-chains/README.zh.md)：[独立入门示例](skill-chains/quickstart.mjs)与[配对判定](skill-chains/paired.json)。无单次授权和可信独立记录不学习。

[17 优化与候选取舍](candidate-review/README.zh.md)：28 项判断、两批新周期事件和 197 条公开录音；独立测试表单预填含 12 类恢复与异常。

[18 实时窗口与声音补检](live-advisors/README.zh.md)：独立 Studio 采集、分组配对计分、双速计时与连续音频特征复验。

[19 自动采样与区间定位](auto-observe/README.zh.md)：主试验、增加确认、提示校时和语音窗口各自独立评价。[本地交互对照](../pulse-hybrid/Pulse_重点表速览_19.html)。

[20 自动找格与局部降噪](feedback-loop/README.zh.md)：主试验和换位补充实采，独立新声音与逐例边界。[交互复盘](../pulse-hybrid/Pulse_重点表速览_20.html)。

[21 外观复核与操作回读](object-feedback/README.zh.md)：六类真实窗口分镜、应用历史及 168 组临时事务，另有 448 条新录音。[按场景复盘](../pulse-hybrid/Pulse_重点表速览_21.html)。

[22 连续跟踪与同窗记录](continuous-evidence/README.zh.md)：四批 96 个片段、224 条新录音、64 次 Edge 和 144 组受控双库。[三种算法看同一帧](../pulse-hybrid/Pulse_重点表速览_22.html)。

[23 实时观察与遮挡重认](live-continuity/README.zh.md)：48 段自绘窗口、持续背景抑制和长短期历史模拟。[逐帧回看](../pulse-hybrid/Pulse_重点表速览_23.html)。

[24 纯视觉观察](screen-first/README.zh.md)：无控件窗口、可选 UIA、运行时择尺、长时预算、独立画布读回和双路声音实验。[逐帧复盘](../pulse-hybrid/Pulse_重点表速览_24.html)。

[25 多目标与性能](visual-discovery/README.zh.md)：8 轮新进程、同帧重放、中文色形与文字、同窗复查和 16 组受控画布输入。[离线速览](../pulse-hybrid/Pulse_重点表速览_25.html)。

[26 原生快速查找](fast-preview/README.zh.md)：进程、传输、实际反馈率、位置变化与撤销保护。[四档对照](../pulse-hybrid/Pulse_重点表速览_26.html)。

[27 自动调速和采集](adaptive-preview/README.zh.md)：四档尺寸、三条接口、调速取舍、一分钟运行与 120 组原生动作回读。[时间线复盘](../pulse-hybrid/Pulse_重点表速览_27.html)。

[28 窗口帧事件](event-wake/README.zh.md)：8–100 毫秒短闪、两批实采、十轮各一分钟和独立退回测试。[逐次及时率](../pulse-hybrid/Pulse_重点表速览_28.html)。

[29 D3D11 直接读回与选区](direct-readback/README.zh.md)：600 次曝光、同帧逐字节核对、偏移选区、初筛代价和终版实窗复测。[逐次复盘](../pulse-hybrid/Pulse_重点表速览_29.html)。

[30 持续重绘与本地规则](reaction-window/README.zh.md)：多尺寸、短间隔、工作区换版、撤销和应用标记回读。[逐次核对与合成回放](../pulse-hybrid/Pulse_重点表速览_30.html)。

[31 同帧、顺序与参照质量](frame-integrity/README.zh.md)：384 次有效目标、192 次干扰和 9 窗终版复验。比较局部纹理的作用、误拒绝与盲区。[逐次核对与顺序回放](../pulse-hybrid/Pulse_重点表速览_31.html)。

[32 示范图案与多处参照](visual-exemplar/README.zh.md)：从 540p 预览建立样本，在独立宿主重新使用。实测 24 个主测窗口，另列 6 个边界和 9 个复验窗口。[位移、干扰与 960 组原生合成检查](../pulse-hybrid/Pulse_重点表速览_32.html)。

[33 颜色、边缘、跨帧复查与恢复](visual-recovery/README.zh.md)：两批主测、三个旧例和 14 窗终版复验，核对误报及等候代价。[逐帧交互复盘](../pulse-hybrid/Pulse_重点表速览_33.html)。

[34 自适应等待和连续疑似](adaptive-review/README.zh.md)：四路配对、两个预算、连续过渡、跨会话和停止边界。[十二档重放与真实回读](../pulse-hybrid/Pulse_重点表速览_34.html)。

[35 历史选择与新窗验证](policy-learning/README.zh.md)：15 个历史窗，255 组候选，三种任务偏好，独立新窗口检验。[任务代价与逐次回读](../pulse-hybrid/Pulse_重点表速览_35.html)。

[36 情境选择和保留基线](context-policy/README.zh.md)：三批 54 窗、独立边界与补测 23 窗，核对真实漏失与离线估计。[按帧距和任务偏好检查](../pulse-hybrid/Pulse_重点表速览_36.html)。

[37 多示范与阶段记忆](stage-memory/README.zh.md)：36 个主测窗，独立验证跨轮残留、同貌替换和遮挡越级。[逐帧交互复盘](../pulse-hybrid/Pulse_重点表速览_37.html)。

[38 对象关联与身份未知](identity-memory/README.zh.md)：区分同位、逐步移动和实例核对，复验滞后与复用旧标识。[旧误报与本版逐帧复盘](../pulse-hybrid/Pulse_重点表速览_38.html)。

[39 同色多目标轨迹](visual-tracks/README.zh.md)：同一输入比较位置、预测和纹理检查，单列替身误续与未报位置。[逐帧查看](../pulse-hybrid/Pulse_重点表速览_39.html)。

[40 复杂外观重找](appearance-bank/README.zh.md)：多视图、旋缩、长遮挡、储存回退和后端成本，另列修订后实测。[原始自绘帧复盘](../pulse-hybrid/Pulse_重点表速览_40.html)。

[41 多对象场景](visual-scene/README.zh.md)：命名对象、独立状态、竞争撤框、部分遮挡和同帧关系。[逐帧对照](../pulse-hybrid/Pulse_重点表速览_41.html)。

[42 时间事件](temporal-events/README.zh.md)：靠近后入区、停留与遮挡；量化按时提示、错报、漏报与中断。[逐帧复盘](../pulse-hybrid/Pulse_重点表速览_42.html) · [竞品与愿景](temporal-events/PROGRESS.zh.md)。

[43 双应用核验](application-proof/README.zh.md)：真实 Excel 与 Word 生成副本、重启对账、停止、显式预热和相同读取预算的配对试验。[交互复盘](../pulse-hybrid/Pulse_重点表速览_43.html)。

[44 在途与改口](async-recovery/README.zh.md)：独立执行者、三步分支、控制器硬退出、合成口令和视觉首响；[查看第 100–102 页](../pulse-hybrid/Pulse_重点表速览_44.html)。

[45 三进程接管](durable-takeover/README.zh.md)：本地宿主、控制器、独立库存服务全部退出，重新核查凭据与持有权。[对照第 103–105 页](../pulse-hybrid/Pulse_重点表速览_45.html)。

[46 断线与重连](network-recovery/README.zh.md)：独立 HTTP 服务与断线代理、服务端条件换主、回执保留期、八步重开和语音压力。[第 106–108 页](../pulse-hybrid/Pulse_重点表速览_46.html)。

[47 同值与归属](unreceipted/README.zh.md)：没有操作号的 Excel 与 Word 生成副本、交还和重开、任务依赖与列名修订、原生视觉启动及叠声。[第 109–111 页](../pulse-hybrid/Pulse_重点表速览_47.html)。

[48 发布审阅与晚写](release-readiness/README.zh.md)：开源许可和包边界、干净目录复现、独立挂载、旧进程延迟提交与版本比较。[第 112–114 页](../pulse-hybrid/Pulse_重点表速览_48.html)。

[49 公开个人版与真实核验](verified-handoff/README.zh.md)：用户命令、独立业务流水、浏览器可见性、Office 生成副本和版本时效。[第 115–117 页](../pulse-hybrid/Pulse_重点表速览_49.html)。

## 后续预检：只读 UIA 目标身份

[WPF 只读对照与复现说明](readonly/README.zh.md)独立于上述 WinForms 点击实验。五类各 30 对，唯一有效批次为 [readonly/paired02](readonly/paired02/summary.json)。持续核对业务编号的候选策略通过 150/150；仅重查控件键的对照策略通过 90/150，在重复编号和原位复用时各误匹配 30 次。测试窗记录输入事件 0 次。业务复核组事件到正确稳定读数 P95 为 36.887 ms，不能与点击回执时间合并。
