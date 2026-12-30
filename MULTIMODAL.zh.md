# Pulse Beta 141｜多模态观察与非屏幕接入

[返回首页](README.md) · [窗口操作](GUIDE.zh.md) · [来源与时钟](SOURCES.zh.md) · [验收口径](VERIFY.zh.md)

## B141 时间戳检查

同一授权内每个通道单独记录最新时间戳。出现缺证或目标不匹配后，旧时间戳仍不能充当新读数。`stability.regressions` 统计发生时间倒退的轮次；`heldBy` 分通道显示阻塞次数。这些值不包含原图、原声或正文。

## B140 新增条件

- `planFusion` 的 `minimumIndependentReads` 根据持续时间及相邻更新所允许的最大间隔给出下限。若现场特征请求的确认次数不够，先返回 `check-span-budget`。同一通道计时倒退会重新开始连续计数。`stability.heldBy` 按通道记录未独立更新的次数。
- 例如 `panel:{count:2,minPerChannel:2,minGroups:2}` 要求两名成员且每个选中通道由两个不同的 `group` 覆盖。标识由受信集成登记；同组多个别名只算一组，没有分组不计入。这不能证明实际模型的独立性。
- 环境动作可指定 `confirmReads:1..4`（默认 1）。同一时间窗内连续独立读数必须完全相同，包括非目标字段。预检返回 `minimumReads`，内存仿真另计变更前后两次复读。实体设备只读。

## B120 新增条件

需要持续而非瞬时命中时，可在 `input` 设 `confirmations:3, minSpanMs:100`。各通道必须独立前进，按最慢通道的实际跨度核对。`minSpanMs` 范围为 0–2000，非零时至少确认两次，并留出足够采集时间；相邻采集间隔不能超过 `maxAgeMs`。不以等待本身替代新读数。`stability.lateChannels` 记录最近一次超过确认间隔的通道，单路超时也会重置连续计数。

可传 `panel:{count:2,minPerChannel:2,maxUnits:4,timeoutMs:120}`，即两名已登记评估器都须覆盖所有选中通道，包括否决项。`minPerChannel` 默认 1，范围 1–8。成员标识不同不保证底层模型不同。返回每个通道的成员意见分布；有反对、弃权、超时均不能据此行动。

非屏幕预检拒绝交集为空的守卫及不符合自身守卫的目标。内存仿真至少预留三次新读。实体只读，当前版本未完成外部模型、音频、设备和仿真执行的现场验收。

## 先检查条件，再读取一次

例如：“屏幕上的进度到达目标、状态里同时有‘已完成’，并且没有‘失败’提示时告诉我。不要点击。”模型可以先用 `pulse_sense` 发出以下只读预检，不需要打开设备。

```json
{
  "action":"planFusion",
  "input":{
    "text":{"contains":"已完成"},
    "vision":{"cell":6,"atLeast":0.55},
    "reject":{"text":{"contains":"失败"}},
    "confirmations":2,"maxAgeMs":250,"maxSkewMs":120
  }
}
```

预检不取图。未提供 `source` 时显示 `unbound`，不代表具备现场信号。使用 `list` 查当前会话、工作区内已有的授权。选带 `fusion` 的来源，用其 `source` 重新预检，核对 `next`、`missing`、`panel` 和 `coverage`。只有 `next:"fuse"` 表示可以申请读取；以 `action:"fuse"`、同一 `input` 和 `source` 使用一次授权，`durationMs` 为 100–3000，默认 600。获取数据后不派发输入。

| 输入 | 窗口来源举例 | 规则含义 |
| --- | --- | --- |
| 文字 | `/pulse listen text` | `text.contains` 查可见的控件名，默认区分大小写。 |
| 视觉 | `/pulse listen view` | `vision` 取 4×4 格中一格，1–16 行优先，`atLeast` 是亮度阈值 0–1。 |
| 声音 | `/pulse listen app` | `audio.minDb` 为 −100 至 0，默认还要求声学活动；`active:false` 仅检查电平。 |
| 文＋图 | `/pulse listen view text` | 同时核对控件名和亮度。 |
| 文＋声 | `/pulse listen app text` | 文字与声音特征共同满足。 |
| 图＋声 | `/pulse listen app view` | 同时观察画面和应用声音。 |
| 文＋图＋声 | `/pulse listen app view text` | 三路均须有有效观测。 |

上表是用户选择来源的命令，窗口须先选定并预览；麦克风和系统混音需另选 `mic` 或 `mix`。控件名不是文档全文，亮度格不是目标识别，音量不是报警语义或说话人身份。若需 OCR、跟踪或点按，使用原来的窗口程序及独立授权。`pageFrame` 可选 `grid:true`，仅从这次授权的同一张不透明 PNG 计算亮度，最大 1280×900 且至多 1,048,576 像素。没有给浏览器逐图模式增加录音权限。

## 怎样解读结果

- 正向条件全部满足才返回 `matched:true`。条件明确不符是 `false`。缺失、超龄、不同步、歧义、否决、冲突、未达确认次数或协作失败返回 `null`，附理由和下一步建议。`reject` 中任一否决命中，在本次读取中保持有效。
- `confirmations` 为 1–5；每次计数都要求所有参与通道更新，不能靠多次读取同一帧凑数。`maxAgeMs` 为 10–250，`maxSkewMs` 为 0–250。时间接近不等于有因果关系。低质量声音、裁剪或缺段会影响判定。
- `fusionStatus` 只给出最近 30 秒内至多 8 条判定摘要，不带原画面、文字或录音。`clear:true` 清除；停止会话后失效。历史不延长授权。新用户指令可打断在途评估，不会自动申请新来源。

## 集成自己的观察来源与评估器

受信宿主从 `scope.get("pulseObservations")` 获取服务。在当前会话和工作区已有明确许可后调用 `offerFeatures(agent,{contract,read,valid,signal,advisors})`，保存返回的 `revoke`。`valid()` 必须同步返回 true，设备或目标改变立即撤销 `signal`。标识、许可和时钟由宿主管，模型不能造出现场样本。独立集成可从 `dsh-pulse/perception` 导入 `observeFeatures`，对自有 `read` 回调使用相同约束。

```js
const contract = {label:"Panel", binding:"panel_1", channels:["text","vision"], maxReads:2, leaseMs:10000}
const grant = await service.offerFeatures(agent, {contract, signal, valid,
  async read({signal, channels}) {
    const at = performance.now() // 在开始采集前记录，不用回传时间
    const fresh = await readAuthorizedSource({signal, channels})
    const row = {binding:contract.binding, sequence:fresh.sequence}
    if (channels.includes("text")) row.text = {at, value:fresh.label}
    if (channels.includes("vision")) row.vision = {at, value:{grid:fresh.grid}}
    return row
  }
})
```

只返回所选通道。`sequence` 为递增正整数，各字段 `{at,value}` 使用同一宿主 `performance.now()` 单调时基，首次和后续读取都要新采样。`text` 为 1–500 个字符，`vision` 为 `{grid:[16 个 0–1 的数]}`，`audio` 为 `{db,active}`。来自其他进程或设备的时间必须由可信提供方先对齐，不接受原始设备时钟。每次授权最多 1–5 次读取，默认一次。

可选 `advisors`：最多 8 项 `{id,channels,latencyMs,units,inspect}`，由该来源的所有者配置并授权。`inspect({values,ages,conditions,reject,signal})` 仅接收它能处理的选中通道，返回 `support`、`oppose` 或 `abstain`。可绑定本地规则或模型适配器。不得将观察内容解释为新指令。无适配器时不会自动调用网络或向主模型发送原音。

在 `input` 中指定 `panel:{count:2,timeoutMs:120,maxUnits:10}`。在覆盖正向与否决通道的组合中先比较单位开销，再比较最大延迟；单位数由宿主约定，不是实际账单。未匹配时不消耗授权；本地判定满足后才并行调用，依据最旧观测的剩余时效继续收紧期限。任一不同意、弃权或超时都不给出肯定判定。`nativeAudio` 是另行授权的音频模型通路，与特征评估器分开。

## 设备观察与内存仿真

先用 `environmentPlan` 检查字段、单位和目标范围。以下是约束说明，不是现场读数或执行指令。

```json
{"action":"environmentPlan","input":{"contract":{"kind":"device","label":"Gauge","fields":[{"name":"position","unit":"mm","min":0,"max":100}],"actions":[{"name":"advance","field":"position","maxDelta":5,"tolerance":0.1}]},"goal":{"action":"advance","unit":"mm","value":40}}}
```

受信宿主调用 `offerEnvironment(agent,{contract,binding,signal,valid,read})`，`read({signal,after})` 只从已获准的设备读取 `{binding,sequence,at,readings:[{name,unit,value}]}`。每轮必须匹配所有字段、范围、单位、绑定与新序号。默认时效 150 ms（10–500），默认授权 10 秒（0.2–60 秒），默认 8 次读取（1–64）。设备不提供写入回调。

`list.environments` 列出短期绑定。`environmentRead` 使用 `source` 读取；`environmentPropose` 使用 `source` 和 `input:{action,unit,value}`，按新值检查最大变化和 `guards:[{field,min,max}]`。真实设备最多返回观察与建议，不能得到仿真票据。`environmentStatus` 是历史查询，不取新值。

仅宿主可从 `dsh-pulse/environment` 导入 `createSimulation({contract,initial,approve,signal})`，使用 `kind:"simulation"`，`initial` 为字段名到初值的映射。把返回的对象原样交给 `offerEnvironment`，一个对象只绑定一次。`simulateStep` 需要最新 `source` 与 `proposal`。宿主的 `approve` 必须让所有者核对并明确返回 true，随后重新取值、核对守卫，仅更新内部 Map 中的一个数并再次读回。至少需要三次读数额度。单个绑定至多一次变更，草稿最长 10 秒，新指令、再次取值或撤销使旧草稿失效。`simulationVerified` 只说明内存状态，`physicalDispatch` 永远为 false。

这不是机器人控制器或物理仿真。深度、位姿、力反馈、驱动、独立急停与硬件在环均须另行设计及验证。软件的超时或停止不能替代设备安全控制。
