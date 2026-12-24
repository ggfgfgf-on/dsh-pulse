# Pulse · 同窗记录与声音方向

两项都是可选的只读核对。普通外观跟随和 `/pulse stop`、Esc 停止的行为不变。任一候选都不能代替操作许可。

## 多个图形很像：先确认应用能提供同窗记录

1. 在 DSH 输入 `/pulse listen sources`。只有列在“可核对同窗场景”的来源才支持这一模式。普通网页、通用读表或有业务流水的接口不一定有此能力。
2. 输入 `/pulse uniform precise`，选择自己要观察的窗口并仅预览；拖框后分别用 `/pulse learn star view`、`/pulse learn leaf view` 保存外观，再用 `/pulse patterns` 查完整编号。
3. 输入下面的命令。把示意编号换成你的两个完整编号，把 `roster` 换成上一步列出的同窗来源。`star` 和 `leaf` 也要是该应用约定的记录别名，不能只按位置命名。

```text
/pulse follow scene star=star@完整校验码 leaf=leaf@完整校验码 records=roster pace=even seconds=4 when=star与leaf持续靠近后，star进入区域(460,250,630,750)并停留300毫秒
```

`records=` 放在所有对象之后、`pace` 和 `seconds` 之前。可以省略后面的节拍、秒数与条件。不给 `records` 时仅看外观。明确要求了记录但无法核对时，不降级为纯视觉。

- 记录匹配：当前候选才可用于显示和计算关系。`pulse_follow` 的 `scene.records.current` 显示 `matched`，返回的是当前观察线索，不是永久身份。
- 数据缺失、重复、时效不足或遮挡：整组撤框并中断计时；恢复后必须重新积累。
- 实例、容器或代次改变，或来源失效：结束本轮。核对新对象后重新选择来源。观察中用 `/pulse stats` 查计数。来源注销会终止观察；60 秒内 `/pulse stats` 仍可查脱敏计数，不能取回位置或继续观察。
- `/pulse stop` 或 Esc 停止。切换来源时不沿用旧位置。没有可信应用记录时，仅凭相同像素不能识别替换。

## 双麦克风：限制可选解释路径

只在已知双麦顺序、间距和朝向的设备上使用。`/pulse listen mic pair=100 front=20` 为本会话开放一次输入来源，建议让模型读取 `pulse_sense sample` 的 `mode:"window"`，四个完整活动块至少需 64 ms；过短或静音会给出证据不足。间距范围 80–300 mm，`front` 为 10–45 度整数半角；角度换算成 16 kHz 下的离散延迟档，并非精密测角。

`audioHistory.front.status` 取值：`front`（与前向时差相容）、`off-axis`（侧向）、`mixed`（方向冲突）、`duplicated`（左右声道疑似相同）、`uncertain`（不能判定）或 `insufficient`（质量或样本不足）。这是整段历史观察，不识别说话人或具体词。双麦也无法仅按时差区分前后、同方向口令或所有反射。

默认不向模型发送原音。只有你在授权命令中另加 `native`，且采样也要求 `native:true`、当前模型有已注册音频路径，才可能交给解释器。若同时指定 `front`，仅前向证据相符且完整有效的音频段可以交给该路径；否则见 `interpretationWithheld`。方向判断不保证片段没有旁人声音，不改变本地语音停止、Esc 或手动停止。

不需要真实设备即可使用 `node experiments/sources.mjs` 查看两个合成例子。也可以让模型调用 `pulse_sense replay`，提供已授权的双声道 16 kHz 小端 PCM16 帧（`origin:"mic"`、`stereo:true`）与 `input.spacingMm`、`input.frontDegrees`，不允许从单路或系统混音推断前向。总请求仍限 200,000 字符。

## 受信应用适配器

由宿主注册 `ctx.get("pulseObservations").registerReader({name,scene:true,open})`。不能由页面、模型或自定义只读技能提供现场记录。主机在 `open({purpose:"scene",names,agent,workspace,signal})` 时绑定别名，必须返回下列内容：

- 常规 `binding:{instance,version,context}`、`read` 和 `motionOwner:{pid,birth,window}`，所有者必须和面板选定窗口严格相符。
- `sceneTargets` 与 `names` 顺序相同，每项包括 `name,key,instance,container,generation`。实例或容器替换后，即使内容改回相同也须更新代次。
- `sceneAt({source,origin,ordinal,stamp,through,challenge,signal})` 必须同步查询应用已发布的记录历史。返回同一来源及请求标识、时间区间、序号、`owner`、`binding`、`complete:true`、单调 `revision` 与 `items`。每项含 `key,instance,container,generation,box`；`box` 为客户区千分坐标 `[左,上,右,下]`。
- 时间戳使用宿主单调毫秒时钟，记录必须覆盖从采集到预览准备完成的区间，读回和发布时都须在 120 ms 内；不能把当前内容倒填成过去的证明。每个框只允许一个重叠匹配，交并比至少 0.45。解析失败、异步结果、重复记录或覆盖不足不会提供位置。

详见[实现](authoring/scene-records.js)及[专项测试](test/scene-records.test.js)。没有通用的 `roster` 接口；是否支持取决于应用。设备和应用记录都必须在目标环境再次验证。
