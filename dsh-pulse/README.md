# Pulse · 实时操控 0.3.0（Windows 原型）

在运行 DSH 的 Windows 主机上输入 `/pulse`，打开本地桌面面板。它只在收到打开命令后启动；不向局域网开放端口。需要 Windows x64、交互式桌面、.NET Framework 4.8（含系统 C# 编译器）和 Node 22+。语音另需系统 zh-CN 桌面语音识别器。使用 DSH 0.3.0-rc.2 开发。

## 普通软件没有回执时怎么办（Pulse 47，只读演练）

加载此版后，让主模型调用 `pulse_rule` 的 `list`，在 `guide` 中找 `outcomeProbe`。输入本轮明确提供的合成别名。`application` 是应用重开时读到的值，`file` 是独立读取保存文件的结果，缺少读数填 `null`。`dispatch` 分别用 `none`（尚未派发）、`returned`（正常返回）、`uncertain`（已经跨过派发边界但结果不明）。

```json
{
  "action":"outcomeProbe",
  "sample":{
    "context":{"workspace":"demo","session":"s2","subject":"rowA","frame":"v2","revision":1},
    "kind":"set","before":"old","wanted":"ready","application":"ready","file":"ready",
    "binding":"same","others":"same","dispatch":"uncertain","signal":"run"
  }
}
```

示例应得到 `review / ambiguous`：当前值符合目标，不能证明以前是谁写的。仅对普通赋值可把当前值作为新的比较基准。在 `sample` 里另加 `decision`，复制本次 `context` 的五个字段并增加 `choice:"adopt"` 和 `observed:"ready"` 可演练采纳，选 `stop` 演练停止。切换工作区、会话、目标、版本或观察后必须重新核对。`kind:"increment"` 即使调用返回并读到目标值，也不证明累加事件的归属，须复核独立业务记录。字段和会话均是合成别名，不能代表真实权限。

`canAdopt` 只说明是否可演练采纳，不是授权。`attribution` 始终为 `unproven`。诊断不打开应用或文件，不签发许可，不发送或重做操作。详见[普通软件测试与示例](../pulse-ui-lab/unreceipted/README.zh.md)。

## 断线重连后，原请求还能重发吗（Pulse 46，只读）

加载第 46 版后，请让主模型调用 `pulse_rule` 的 `list`，查看 `guide` 中是否有 `networkProbe`。若未列出，当前宿主还不能诊断网络回执，不要用旧接口推断过期状态。只分析显式输入，不发网络请求，不签发操作许可。`local` 使用下面 `takeoverProbe` 的本地字段；`request` 是本次查询标识，`minVersion` 是已经确认的服务版本下限。断线或截断时传 `reply:null`，不把半份响应当作有效输入。

```json
{
  "action":"networkProbe",
  "sample":{
    "local":{
      "workspace":"lab","job":"demo","instance":"A","revision":1,"owner":"new","fence":2,"signal":"run",
      "initial":[8],"plan":[{"key":"p1","after":[7]},{"key":"p2","after":[6]}],
      "intents":[{"key":"p1","attempt":1,"verified":false}]
    },
    "request":"query2","minVersion":4,
    "reply":{"request":"query2","version":5,"serverTime":60,"detailsUntil":60,"dedupUntil":180,
      "remote":{"workspace":"lab","instance":"A","revision":1,"owner":"new","fence":2,"values":[7],"entries":[]}}
  }
}
```

`serverTime`、`detailsUntil`、`dedupUntil` 必须为同一服务时钟的整数。期限取所需记录中最早的一个，届时即失效。上例返回 `unknown/expired`，仅剩去重标记。到 180 后连标记也不再可信，返回 `unknown/forgotten`。两项期限同时为 `null` 只适用于尚无已处理记录的情况。旧回复、换主未确认和无证据分别暂停。`within_window` 仅表示仍在保留时限内，并不保证回执完整。`next` 仅是待核实位置，`needs_confirmation` 表示未授权，不得直接提交。见[断线与已提交的对照](../pulse-ui-lab/network-recovery/README.zh.md)。

## 退出后，从哪一步继续（Pulse 45，只读）

加载此版后，在 `pulse_rule list` 查看 `takeoverProbe`。用合成代号和整数列表分别表示初始值、每步预期值和当前值，按业务步骤顺序传入本地意图和独立结果。此工具只检查传入内容，不读取真实业务记录或外部服务，也不会授权、发出或重试操作。`receiptProbe` 继续用来解释单个请求的先后顺序。

```json
{
  "action":"takeoverProbe",
  "sample":{
    "workspace":"lab","job":"demo","instance":"A","revision":1,"owner":"new","fence":2,"signal":"run",
    "initial":[8],"plan":[{"key":"p1","after":[7]},{"key":"p2","after":[6]}],
    "intents":[{"key":"p1","attempt":1,"verified":false}],
    "remote":{"workspace":"lab","instance":"A","revision":1,"owner":"new","fence":2,"values":[7],
      "entries":[{"key":"p1","job":"demo","instance":"A","revision":1,"step":1,"attempt":1,"state":"applied","before":[8],"after":[7]}]}
  }
}
```

此例的本地记录尚未确认第一步，但服务结果和实际值一致，所以 `prefix:1`，`next:2` 仅指出下一个待确认的步骤。`remote:null` 代表查不到结果，`signal:stop` 或 `change` 仍需先核实旧操作。`fenced` 表示持有者已变，`waiting` 是原操作仍在途，`unknown` 表示凭据不足，`review` 要求复核；任何返回都不能用作重发依据。

`after` 一直是请求的目标值，`remote.values` 才是实际读回。例如上例若明确拒绝，保留 `after:[7]`，改为 `state:"denied"`、`values:[8]`，诊断给出 `confirm / denied`，仍须另行确认。缺少回执时，若读回既不是上一步的值也不是可能已提交的目标值，则为 `review / observed`。

## 操作在途时发生了什么（Pulse 44，只读试跑）

`pulse_rule` 的 `receiptProbe` 可以核对一组明确提供的合成事件。返回值区分已排队、已受理、已落盘、回执和读回是否都相符，单列停止后才落盘的旧效果。超时、进程退出或只有终值都不能证明未生效。它不接入用户文件，不派发动作，不返回重发许可。

传 `sample`，内含 `binding`、`expected` 与 `events`。绑定含 `operation`、`instance`、`epoch`、`step`、`attempt`、`token`；仅使用合成别名。`queued`、`accepted`、`denied` 要有绑定；`committed`、`receipt`、`observed` 还须含同一个值标记。`stop`、`changed`、`exit`、`timeout` 只含种类和相对毫秒 `ms`。`result:stopped_effect` 表示已收到停止但这一步仍有独立结果，`late:true` 特指停止后才提交。`changed_effect` 表示改口前的旧目标已有结果，先复核，不得沿用到新目标。`committedMatches:false` 表示同一请求虽有提交记录，但值不对。`in_flight` 或 `unresolved` 表示缺证据；`conflict` 表示证据有矛盾。`corroborated` 仅表示输入内一致。见 [在途实测与完整输入示例](../pulse-ui-lab/async-recovery/README.zh.md)。

仅在加载新版插件后可用。以下为可直接交给 `pulse_rule` 的合成样例，表示改口后发现旧目标已有结果。它不执行任何操作。

```json
{
  "action": "receiptProbe",
  "sample": {
    "binding": {"operation":"a","instance":"r","epoch":1,"step":1,"attempt":1,"token":"q"},
    "expected":"new",
    "events":[
      {"ms":0,"kind":"queued","binding":{"operation":"a","instance":"r","epoch":1,"step":1,"attempt":1,"token":"q"}},
      {"ms":20,"kind":"accepted","binding":{"operation":"a","instance":"r","epoch":1,"step":1,"attempt":1,"token":"q"}},
      {"ms":40,"kind":"changed"},
      {"ms":60,"kind":"committed","binding":{"operation":"a","instance":"r","epoch":1,"step":1,"attempt":1,"token":"q"},"value":"new"},
      {"ms":80,"kind":"receipt","binding":{"operation":"a","instance":"r","epoch":1,"step":1,"attempt":1,"token":"q"},"value":"new"},
      {"ms":100,"kind":"observed","binding":{"operation":"a","instance":"r","epoch":1,"step":1,"attempt":1,"token":"q"},"value":"new"}
    ]
  }
}
```

场景识别继续使用原外观阈值和时钟，精搜模板仅在粗搜不确定时创建，相同的角度和缩放在本轮缓存。

## 场景匀帧与空进程预热（Pulse 43）

在 `/pulse uniform precise` 选窗并仅预览后，`/pulse follow scene` 可在对象组之后、`seconds=` 之前加 `pace=even`。这会在本次观察里单独按 12 Hz 排程，第二帧最早约第 55 ms 发起；若第一帧尚未返回，则最多等至第 87 ms 再取第二帧，时长和帧数上限不变。没有这个参数时沿用此前节奏。

如果需要在事件发生前准备，输入 `/pulse prepare scene`。它只预先加载一次本地识别器，不向它提供示范或画面。20 秒内同一预览、同一工作区的下一轮 `pace=even` 可消费；切换窗口、停止、关闭、超时或启动分镜、单次观察或其他跟随会清理。到期后仍可冷启动。空进程预热耗时应计入首次准备。`/pulse patterns` 可查看带完整编号的命令。

## 观察时间条件（Pulse 42，只读）

先用 `/pulse uniform precise` 选窗预览，为两个对象分别拖框，使用 `/pulse learn star view`、`/pulse learn leaf view` 保存。`/pulse patterns` 列出带 `@` 的完整编号。预览后由用户输入下列命令，将编号占位词替换成实际编号：

```text
/pulse follow scene 星=星的编号 叶=叶的编号 seconds=6 when=星与叶持续靠近后，星进入区域(460,250,630,750)并停留300毫秒
```

`when=` 可选，必须放在末尾。支持“星与叶持续靠近／持续远离”、“星进入／离开区域(左,上,右,下)并保持300毫秒”，也可按示例先后组合。仅解析这些中文句式。矩形是所选客户区的千分坐标，以目标中心判断，内外各留 8‰ 缓冲；停留 80–5000 ms，必须短于观察时长。开始时已在区域内不算进入；组合涉及的任一对象有局部证据时最多暂停 420 ms，需原位同外观复核。帧距超过 120 ms 会重计停留，跳帧或竞争会中断。

模型可以用 `pulse_rule` 的 `eventProbe` 试编条件和合成点，不能启动观察。满足时本地面板显示累计提醒，`/pulse stats` 查次数与近期记录，`pulse_follow` 中的 `scene.time.current` 只在最新帧有效时有值；`scene.time.history` 至多 64 条事件，仅本轮历史，不含操作权限。停止用 Esc 或 `/pulse stop`。停止回执给出提醒次数和最后一次的相对时刻；主动停止后不再保留本轮位置与查询权限。这不是后台消息推送，也不能证明同一业务对象。

**检查规则对漏帧是否敏感。** `pulse_rule` 的 `eventProbe` 可选 `stress:"dropOne"`，输入 2–48 帧合成坐标。逐次移除一帧，在后一帧标明中断，只返回会减少、增加或改变提醒时刻的原始帧序号（从 1 起）。不接触现场，不把规则自身当作正确答案。例：

```json
{"action":"eventProbe","names":["星","叶"],"condition":"星与叶持续靠近","stress":"dropOne","frames":[{"ms":0,"points":[[200,500],[780,500]]},{"ms":80,"points":[[240,500],[780,500]]},{"ms":160,"points":[[280,500],[780,500]]},{"ms":240,"points":[[320,500],[780,500]]}]}
```

## 多对象场景（Pulse 41，只读）

先用 `/pulse uniform precise` 选窗并点「仅预览所选窗口」。给每种外观分别拖框，依次用 `/pulse learn icon_off view`、`/pulse learn icon_on view`、`/pulse learn cursor view` 保存。示范名以小写英文字母开头，场景中的对象名可用中文。`/pulse patterns` 查看完整编号。再预览目标窗口，由用户输入：

```text
/pulse follow scene 图标=普通编号,选中编号 指针=指针编号 seconds=6
```

将示例中的编号替换为带 `@` 的完整视图编号。空格分隔 2–4 个对象，英文逗号连接同一对象的 1–3 个状态，总共最多 6 张；每组名称唯一。默认 6 秒，可选 4–12 秒。仍用本机 Python、OpenCV 与 NumPy。只看单个对象的不同外观请用 `follow views`，只有颜色形状则用 `follow tracks`。

`pulse_follow` 只读用户开启的观察。`targets` 内是当前各组名称、视图状态及候选框；`scene.relations` 是当前同帧的对象对，按编号 a 相对 b 报左右、上下、边界接近和包含。当前视图名不是业务状态证明。`scene.changes` 只记录原位连续确认的外观转换；`scene.history`、`scene.advice` 是累计计数与补样建议，不保存新示范。方位死区 35‰，边界距离最多 130‰ 算接近。位置缺失、多个候选或两个对象争一处时不返回对应关系。候选过多时，只让无法排除争用的对象一起暂停，不把它们记为已发生冲突。局部线索不提供位置。

`/pulse stats` 查本轮计数；Esc 或 `/pulse stop` 结束。超过 2.5 秒没有完整命中的对象独立到期，其他对象继续。删除在用视图、整体场景改变或采样断流会终止本轮。外观和位置始终相同的替身可能被错误沿用，不能据此核实身份或执行。

## 记住框选的复杂图案（Pulse 40，用户显式保存）

需要本机 `python.exe`、OpenCV 和 NumPy；本版验证环境为 Python 3.12、OpenCV 4.10 和 NumPy 1.26。聚合视图前先用原始示范排除多个位置；短期校准只可否决唯一候选。遇到已知跳帧会撤回待确认位置并清除连续校准。

1. 用 `/pulse uniform precise` 打开面板，选窗并点「仅预览所选窗口」。拖框尽量贴近图案。框选后 20 秒内输入 `/pulse learn badge view`。请先查看保存回执，低对比、纹理太少或失效的选区不会保存。
2. 需要另一种外观时重新框选，输入 `/pulse learn side view`。每个名称单独保存；同一个工作区最多 32 份各类示范。`/pulse patterns` 列出本地编号和删除命令。
3. 预览要观察的窗口，复制 `/pulse follow views 完整编号`。可把同一目标的 1–3 个外观编号用英文逗号连接，最后可加 `seconds=6`（4–12 秒）。多张图是同一目标的备选；同时在不同位置匹配时会撤框。
4. `/pulse stats` 查看本轮给框、歧义与临时校准次数。`/pulse stop` 或 Esc 停止。`/pulse forget 完整编号` 删除单张示范，也会停止引用它的观察。重新使用相同名称不会恢复旧编号。

`view` 在单独的工作区表中保留 32×32 量化亮度、分区色差、选区和窗口比例，不保存原图、操作权限或连续画面。模型只看到编号与只读结果。仅适合有显著纹理的局部图案，主要查找尺度约 0.74–1.34 倍、平面角度 ±30°。当前候选连续两帧匹配才显示金色虚线。失联后重新核对；超过 2.5 秒或场景突变即停止。完全同貌的替身可能沿用旧外观，不能据此证明身份。

## 纯视觉同色轨迹（Pulse 39，可选）

在 `/pulse uniform precise` 中选窗，点「仅预览所选窗口」。让 2–4 个同色同形的目标先分开，再由用户输入 `/pulse follow tracks 红色方块 count=2 fps=30 seconds=4`。支持颜色形状描述，例如蓝色圆形。`count` 必填，`fps` 为 30 或 60，时长 4–12 秒。首帧数量不符时不会分配编号，请调整画面再启动。已有不同色的 `/pulse follow fast` 保留。

首帧按从左到右、同列从上到下分配临时编号。之后只以图像位置、大小、局部明暗和最近运动判断候选。仅显示实际匹配的当前框。失联期间没有预测位置；两次重新命中才显示虚线候选。连续缺失超过 460 ms 就失效。外观相同且轨迹在盲区相遇时，无法区分折返与穿越，保留未知。无缝换成外观和位置相同的另一对象仍可能错接。

用 `/pulse stats` 查看状态，Esc 或 `/pulse stop` 结束。`pulse_follow` 可读取用户开启后的槽位、候选段、未知次数和反馈频率；不会返回像素、描述子或操作权限。只对当前窗口的一次观察有效。不读 DOM、UIA、音频或业务来源，不推断真实身份。

## 对象移动与记录实例（Pulse 38，仅在新规则中启用）

只判断附近的外观连续性时，给阶段规则加顶层 `association:"motion"`。它仍要求有序前奏、两处参照和两帧相同终态。每轴在连续两次命中间最多移动 5 个处理像素、来源时差不超过 48 ms；仅在原有示范搜索半径内移动。命令与普通阶段规则相同。它不核实业务身份。

需要独立实例证据时，指定 `association:"record"`。使用新规则名，保留 `maxAgeMs:120`。用 `/pulse listen sources` 查询已注册只读适配器，由用户预览后在 `/pulse react 规则名@版本.短号` 后加 `api 来源名`，再按需加 `seconds=6`。必须使用可提供同窗实例记录的适配器；不在规则中保存来源授权。普通浏览器元素、窗口标题、位置或截图不能充当实例来源。缺证据不自动改为视觉提醒。

`/pulse stats` 查看视觉提示或记录连续提示、记录不一致、证据未知、重叠和位移中断次数。后四项是线索或中断统计，不是已确认的业务变更次数。`pulse_follow` 只读历史摘要，`identityVerified` 与 `actionable` 始终为 false。Esc、`/pulse stop`、删除示范或撤销来源都会终止关联。

适配器需在 `registerReader` 时声明 `association:true`。仅支持从本地已发布快照同步读取的 `associationAt`。`open` 的观察信号在本轮结束时释放；注册项撤销会立即中断。每次必须返回同一窗口、来源、时间原点和应用绑定的完整记录，覆盖来源与采集时刻的整个区间。实例换出再换回也必须递增 `generation`。仅通过当前命中框与唯一记录框相交，不输出命中位置。漏记替换、复用全部身份字段的来源不具备可靠的身份核对能力。

## 按示范顺序提醒（Pulse 37，可选）

适合“先出现加载图案，随后变成完成图案”的只读提醒。终态本身可能直接出现时，请用原有出现规则。阶段规则不能确认外观相同的业务对象。

1. `/pulse uniform precise` 选窗，点「仅预览所选窗口」。在同一位置用大小相近的框分别保存前奏、主终态和可选备选终态，每次拖框后输入 `/pulse learn 名称 detail`。若变化太快，先在应用内把各阶段停住。再在两处互不重叠的稳定区域保存参照。
2. `/pulse patterns` 查看编号。让模型用新的规则名配置 `source:"rapid"`、`target:"示范图案"`。`pattern` 使用 `sample` 主终态、`evidence:"both"`、`refs` 两个参照、`stages:{samples:[前奏一,前奏二],alternatives:[备选终态],withinMs:170,hideMs:48}`。只填真实样本编号。前奏 1–3 张，备选 0–2 张。保持出现提醒、确认帧数 1 和冷却 0；不与固定复查、自适应或情境规则并用。
3. 合成试跑至少一例触发和一例静默，启用后用 `/pulse rules` 取得完整命令，由用户预览后输入指定版本。`/pulse stats` 查主终态、备选、阶段中断和遮挡恢复。停止用 Esc 或 `/pulse stop`。停止回执给出提醒次数和最后一次的相对时刻；主动停止后不再保留本轮位置与查询权限。
4. 追加或移除示范时，新建同规则的草稿修订 `samples` 或 `alternatives`，重新试跑并启用。`/pulse forget 样本编号` 会取消正在依赖该示范的观察；同名重学不会自动替换旧编号。

窗口期限 40–240 ms 从首个前奏算起，重复出现不会续期。`hideMs` 默认 0，允许 0–48 ms，必须小于期限；按前奏上次命中到同一前奏恢复的来源时差算，不按显示器黑屏时长算。每轮最多一段空白，须先见原前奏后才能继续。终态须两张相同的清晰来源帧且间隔至少 4 ms。倒序、跳段、歧义、位置突变、参照异常或已知跳帧均中断。模型只获得编号与计数，不返回图案内容。

若开头偶尔会被错认，可在 `stages` 指定 `firstFrames:2`（默认 1）。此时必须先有两次第一前奏，来源间隔至少 4 ms，才能前进或保留空白候选。这样也会漏掉实际只采到一帧的短前奏。不改变原来需要两帧相同终态的要求。

`/pulse rules` 会列出实际顺序、终态和参照名称。已有空白并不等于这是原来的对象。每次看到终态后再出现空白，上一轮位置即作废；处于前奏时的短空白也必须在恢复帧重新核对时限。前奏帧、真正不确定帧、空白次数、同段恢复次数和恢复后触发分别统计。

## 根据实际帧距判断是否换档（Pulse 36，可选）

`/pulse recommend speed context` 查询少漏策略；也可把 `speed` 换为 `balanced` 或 `quiet`。模型可直接查询 `pulse_rule` 的 `recommend`（指定 `profile` 和 `context:true`）。查询只展示历史门槛，需宿主已加载第 36 版。历史来自第 34、35 版的 42 个自绘窗口、18 个种子。当前四种环境下三种偏好都没有足够证据更换上版参数。

需要查看本次判断时，另取新的规则名，使用 `source:"rapid"`，设顶层 `contextProfile` 为偏好，并把建议的 `adaptive` 放在 `pattern` 内。须使用细节主示范、两个不同参照和 `evidence:"both"`，保持 `cooldownMs:0`、`maxAgeMs:120`。少漏从 16 ms 开始，均衡、少扰从 22 ms 开始。复查期限 72 ms，疑似上限 4。原命令和原规则继续按原方式运行。

只有开头 13 张都是及时、连续、明确缺席的来源帧才评估一次。最初两段帧距不参与估计，所有状态、帧龄和原生耗时仍检查。低收益、缺少经验、跳帧或时钟不稳便保留原值。若已采用新的预算，运行中连续两块时钟漂移或发生跳帧便撤回，后续不自动重选。仅记录到漂移不代表换过档。实窗帧已过期或协议异常会直接停止观察，检查预览后重试；不支持 rapid 时请另建不含 `contextProfile` 的普通规则，重新测试并启用。`/pulse stats` 查看原因，`pulse_follow` 的 `rule.context` 查看初值、测量和是否实际换档。使用合成 `probe` 时每帧带 `grade`、`quality`、`ageMs`、`nativeMs`。观察仍须用户在预览后点名版本。

## 按任务查策略建议（Pulse 35，只读）

`/pulse recommend` 列出三种取舍。`/pulse recommend speed` 优先少漏，`/pulse recommend quiet` 优先少扰，`/pulse recommend balanced` 使用等权的漏报、干扰代价。数字来自第 34 版的 15 个隔离窗口，换任务或设备时不保证仍然合适。建议不会创建规则或打开窗口。

模型通过 `pulse_rule` 的 `recommend` 操作传入 `profile`（`speed`、`balanced` 或 `quiet`），得到建议参数及按尺寸留出验证的结果。它只读取冻结模型，不读取本工作区样本。若要采用，先查看 `list`，选择已保存的细节主示范和两个不同的参照；用新规则名，把返回的 `adaptive` 放入 `pattern` 并设置 `evidence:"both"`。试跑一组触发和一组静默，再启用。用户仍需自己选窗、仅预览并输入指定版本命令。

少漏在历史拟合中选出 16 ms，均衡和少扰均选出 22 ms，期限 72 ms、最多四次连续疑似。不同折得到的预算差异较大。预算不保证实际送达时间；已开始复查的候选不因超时改走单帧。`/pulse stats` 查实际触发与中断，Esc 或 `/pulse stop` 取消。

纯推荐不需要先查样本。每百计划事件的加权代价只在同一偏好内比较，越低越好。历史送达时间按宿主收帧后加 0.35 ms 估算；按尺寸留出评估的是选参过程。独立新窗口未证实推荐稳定优于固定策略。查询不会改变已有观察，`/pulse stats` 查实际状态。

## 按任务选择是否等待新帧（Pulse 34，可选）

先说明取舍：“优先捕捉短闪，允许少量干扰”，或“优先减少误报，短提示可以漏掉”。前者可以比较立即提示和较紧预算，后者可以比较较宽预算和固定复查。请模型说明选择理由、预算、疑似上限和观察范围，再给版本命令。

例如对模型说：“用已保存的 badge，检查颜色、边缘和两处参照。预算取 14 毫秒，最多容忍 4 帧相似残缺，72 毫秒内再见两次清晰画面才恢复。请先核对一次清晰起点、连续疑似和丢帧。” 使用新规则名。`pulse_rule` 通过 `list` 查看 `detailedPatterns` 和参照样本编号，合成试跑仍不采集。

规则 `pattern` 里设置 `evidence:"both"`、两个不同的 `refs`、`adaptive:{budgetMs:14,withinMs:72,maxUncertain:4}`。仅允许出现提醒，`confirmFrames` 保持 1，不和固定 `review` 并用。`budgetMs` 8–40，不能超过 16–120 ms 的 `withinMs`；`maxUncertain` 为 0–4，默认 0。预算只影响首次清晰匹配时是否等待；不保证通知或应用在这个时间内完成。

- 只在近期连续明确缺席、两处参照和主图案都通过、主图案满足更严的颜色、边缘与轮廓阈值、判断时帧龄与原生耗时均低于预算、最近帧距稳定且预计等下一帧会超预算时，才可能单帧提示。已经决定复查，不会因时间紧迫自动放宽。
- 多帧疑似只保留同一局部、颜色相符且轮廓连续的残缺候选。最近缺席到初次疑似、首候选到第二次清晰都受期限限制。恢复总要两次清晰匹配，来源时刻至少相隔 4 ms。过期、跳帧、参照异常、明确不符或超过上限须重新看到缺席。
- 合成输入每帧需 `quality` 和 `grade`。清晰用 `strong` 或 `normal`，连续残缺用 `ambiguous` 和 `partial`，其他用 `other`。`ageMs` 是判断时帧龄，`nativeMs` 为原生发出前耗时，默认为帧龄。没有这些新字段的历史实录不能用于还原单帧选择。

触发总数 = 单帧 + 复查。复查中包含恢复，恢复中包含连续恢复，三者不能相加。`rule.lastDecision` 返回上次选择原因、判断帧龄、原生耗时和预计的帧距。`maxUncertain:0` 表示不允许疑似恢复。

用户通过 `/pulse uniform precise` 选窗并预览。主样本用 `/pulse learn badge detail`，两个稳定参照分别另取名保存。用 `/pulse patterns` 检查样本，`/pulse rules` 取完整命令，单独输入 `/pulse react …` 启动。`/pulse stats` 查看单帧、复查、连续恢复和超限次数，Esc 或 `/pulse stop` 停止。局部证据不能核实窗口其他区域或业务身份。

## 颜色、边缘与跨帧复查（Pulse 33，可选）

只保存轮廓时仍用 `/pulse learn badge`。颜色或笔画有意义时，请在 `/pulse uniform precise` 选窗预览并拖框后，20 秒内输入 `/pulse learn badge detail`。该命令额外保存亮部的两个平均色差和 32 行、32 列的明暗交界次数。`/pulse patterns` 区分普通与细节样本，用列出的完整命令删除。旧样本不自动转换。

告诉模型：“用 badge 做一个只读提醒。颜色和笔画都核对，用新帧复查；若先出现一帧残缺图案，允许在 52 毫秒内恢复。” `pulse_rule` 用 `list` 的 `detailedPatterns` 识别有细节的样本。新功能用新规则名，可选 `pattern.evidence` 为 `color`、`edge` 或 `both`，只作用于主图案。参照仍比较明暗轮廓。合成输入中用 `state: ambiguous` 并带 `rejectedBy: color / edge / both` 表示相应的明确不符，不能作为可恢复的疑似帧。

`pattern.review: {withinMs:52, recover:true}` 只用于出现提醒，`confirmFrames` 保持默认 1（复查本身要求两次清晰匹配）。期限 8–120 ms。必须先看到明确缺席。两个清晰来源帧至少相隔 4 ms，且都在首个候选后的期限内；`recover` 默认关闭。开启时最多容忍一帧轮廓疑似。最近一次明确缺席到疑似帧，以及疑似帧到第二个清晰帧，分别不得超出 `withinMs`；疑似帧本身不算匹配。静止太久没有新帧，会报“缺席基准过旧”。重复疑似、过期、跳帧、颜色或边缘不符、参照异常都会中断，必须重新看到明确缺席。无新画面不触发，复查会错过部分短提示。

`/pulse rules` 查版本，重新选窗预览后复制完整 `/pulse react …` 命令；`/pulse stats` 核查拒绝、复查中断和恢复计数。Esc 或 `/pulse stop` 停止。此功能不向选定应用派发输入。

## 从预览示范学习图案（Pulse 32）

只在用户框定的位置附近检查图案，适合相对固定、深浅反差明显的图标或状态灯。可用另外一到两块固定图案检查界面是否仍然符合条件。不会全窗搜索、确认业务身份或点击。

1. 输入 `/pulse uniform precise`，选中窗口并点「仅预览所选窗口」。在预览中框住目标和少量背景。
2. 20 秒内在聊天框输入 `/pulse learn badge`。该命令保存框选时的 16×16 明暗轮廓、窗口比例与相对位置，不重新采集。仅拖框不保存。用另一个名称分别保存参照，如 `leftmark` 和 `rightmark`。
3. `/pulse patterns` 查看样本编号及删除命令。请模型“用 badge 作为示范，检查原位附近 6 个处理像素；leftmark 和 rightmark 同时符合时才提醒。先试跑一组出现和一组参照失效的样本。”
4. 模型通过 `pulse_rule` 的 `list` 获取当前工作区样本编号。用新规则名，`target` 为 `示范图案`，`pattern` 的 `sample` 填完整编号、`radius` 取 0–8（默认 4）、`refs` 填 0–2 个不同编号。与 `area`、`anchor`、`pair`、`changePct` 互斥。`probe` 和 `test` 只使用合成状态，有参照时每帧提供 `quality`，参照暂时不符用 `changed`。
5. 启用后输入 `/pulse rules` 查看命令。每次须先预览当前窗口，再复制整行 `/pulse react …`，可加 `seconds=9`。须先看到目标明确不在，再出现才发通知。`/pulse stats` 查触发和拒绝。Esc 或 `/pulse stop` 停止观察。

样本只保存在当前工作区的独立存储域，最多 32 个。`/pulse forget` 后跟完整样本编号可删除，影响正在使用它的规则。重新学习同名图案会分配新编号，旧规则不会自动继承。要再次使用，请修订并重新测试。模型可以查看编号、编写和复用规则，但不能发起框选、保存或删除示范。

20 秒时限只适用于未保存的选框。`/pulse patterns` 也会列出引用该样本的启用规则。删除后 `/pulse rules` 标注缺少示范，不再给出失效的启动命令。启动时按整客户区读取，规则只比较原框邻域；`/pulse stats` 和 `pulse_follow` 报告不确定帧和参照异常帧，`rule.referenceRejects` 按设定顺序分列各参照拒绝次数，同帧可能拒绝两处。

处理画面等比缩至不超过 640×400；目标和参照均在原框周围横纵各 ±radius 个处理像素内查找。比例变化超过 3%、选区过小或离边缘太近时，请重新框选。颜色不同但明暗轮廓相同可能被当作同一图案；远处遮挡、重复目标、完全移出搜索范围或动画变形不能凭这个图案判断。

## 参照纹理、同帧条件与顺序规则（可选）

在模型对话中可以说：“帮我创建并测试一条本地提醒：红色方块与绿色圆形同时出现时提醒。使用单帧确认，两个目标有多个候选或触边时不要猜。通过后给我版本命令。”用户输入 `/pulse rules` 取得完整命令，先在 `/pulse uniform precise` 选窗并点「仅预览所选窗口」，再单独粘贴 `/pulse react` 开头的那一行。`/pulse stats` 查看计数。按 Esc 或 `/pulse stop` 停止。

`pulse_rule` 的 `rule` 仍可只含一个目标。以下是可选字段：

- `pair:{"mode":"both","target":"绿色圆形"}`：和主目标必须不同色。只取一次画面，两个图案均唯一时同帧条件成立。`when:"clear"` 表示同帧条件明确解除。
- `pair:{"mode":"then","target":"绿色圆形","withinMs":130}`：先看到两者都不在，再看到只有主目标，之后在 130 毫秒内的另一帧确认第二目标。同帧首现、逆序、超时不计。若要求多帧，第二目标须在期限内连续满足。
- `anchor:[540,620,940,900]`：在当前处理范围内选一块预期稳定、有深浅细节的区域，如固定工具栏。坐标是相对观察范围的千分值，设有 `area` 时以 `area` 作为整个坐标系。处理图中至少 24×16 像素。屏幕、窗口其他区域可能变化，单块纹理不能证明整帧完整。

合成回放中，双目标每帧都要提供 `other`，设置参照时每帧还要提供 `quality`（`ok`、`flat`、`changed`）。参照异常会暂停判断并清空未完成的顺序；恢复后必须重新看到明确的起始条件。`gap:true` 可模拟已知跳帧；限时顺序按来源帧时间差判断，合成输入中的 `ms` 为对应时间。没有新帧时不会触发，超时在下一张帧到达时判定。`rule.triggers` 统计组合触发，`appearances` 只统计主目标原始出现。模型不能通过规则读取图像或向应用提交操作。

两个目标都按触边保护处理，包括整个客户区。`rule.otherAmbiguous` 和 `rule.otherBoundary` 分别统计第二目标冲突与触边；`timeouts` 是顺序超时，`gapResets` 是已知跳帧重置。触发只表明本地观察满足条件，不能证明应用已操作。

为兼容第 30 版，原单目标规则仍使用原存储。首次使用 `pair` 或 `anchor` 时请另取未用过的规则名；组合记录存放在独立工作区域中。规则回退不等于插件降级，旧插件不会列出新增组合记录。降级期间请避免创建同名规则。更改或停用定义会结束观察并保留预览，`/pulse stop` 则同时撤销本次预览绑定。

## 本地反应规则（工作区可复用）

可以直接告诉主模型：“在这个工作区创建一个红色方块出现时提醒我的规则，叫 alert，连续两帧确认，冷却 300 毫秒。先用合成样本验证，再给我启动命令。” 模型通过 `pulse_rule` 编写、测试和启用版本。启用只让该版本可供选择，不能打开窗口或开始观察。

1. 输入 `/pulse rules` 查看规则和具体版本。还没有规则时，请先描述目标和条件。
2. 输入 `/pulse uniform precise`，选窗并点「仅预览所选窗口」。
3. 复制列表返回的完整 `/pulse react` 命令，可追加 `seconds=9`，默认 8 秒、范围 4–60 秒。等首帧就绪。
4. `/pulse stats` 或让主模型读取 `pulse_follow`，查看规则触发次数、冷却略过和过期帧。`appearances` 是原始出现次数，`rule.triggers` 才是规则触发次数。面板 Esc 或 `/pulse stop` 撤销。再次观察需重新点预览。

色形规则支持出现 `appear` 或消失 `clear`。首帧只建立基准。先看到明确的相反状态，之后连续收到 1–4 个匹配帧才通知一次。冲突、触边和过期帧清除待确认状态。冷却中的出现会被略过，持续存在不补发。确认帧不等于时间，静止窗口没有新画面时不会自动凑满帧数。

例如 `pulse_rule` 草稿：`{"action":"draft","id":"alert","base":"new","rule":{"target":"红色方块","source":"direct","confirmFrames":2,"cooldownMs":300,"maxAgeMs":60}}`。后续修改须带上一步返回的 `tag` 作为 `base`。`test` 要求至少一个命中和一个静默示例；`activate` 只启用通过测试的新草稿；`rollback` 可回退至用过的版本。保存新草稿、更新测试结果、换版或停用都会结束同一规则的观察并保留预览；请用 `/pulse rules` 查看当前可用命令。宿主定期核对工作区，发现变化时停止。`/pulse stop` 还会撤销本次观察绑定，需重新点预览。规则不保存现场样本、图像、位置身份或权限。

限定区域的通用变化规则使用 `{"target":"画面变化","area":[0,0,500,500],"changePct":3}`。处理像素与本次第一帧比较，任一 RGB 分量差至少 40 的像素占比达到 3% 才视为变化。可配合 `when:"clear"` 等待变化消退。请在目标区域完整且稳定时建立基准；第一帧缺损、物体移动、滚动和亮度改变也可能触发；仅提示，不证明是什么对象。

在支持该接口的 Windows 上，可显式试用 `/pulse flash 红色方块 source=rapid seconds=6`，或在规则中指定 `source:"rapid"`。这是向 WGC 请求 4 ms 最小更新间隔，不是固定 250 帧/秒。设备不支持时停止；可保持相同范围另选 `direct`。普通短闪仍默认 `event`，新规则默认 `direct`。

## 短闪直接读回与局部观察（可选）

在 `/pulse uniform precise` 选择窗口并点「仅预览所选窗口」，回 DSH 聊天框输入 `/pulse flash 红色圆形 source=direct seconds=9`。首帧校验通过后才提示就绪，观察时限从采集启动时开始计算。它与 `source=event` 都用窗口帧通知；`direct` 在 Windows 面板内直接读回 D3D11 纹理，先检查目标色像素是否足够，再按完整形状与唯一性计数。默认仍为 `event`。

只关心窗口左侧 70% 时，使用 `/pulse flash 红色圆形 source=direct area=0,0,700,1000 seconds=9`。区域按客户区左、上、右、下的千分值指定，等比缩至 640×400 以内后两边均须至少 20 像素。省略 `area` 时观察整个客户区。`direct` 和 `rapid` 支持该参数。范围外同形图案不参与唯一性判断，请给完整目标留出边距，达到面积门槛的同色块触边时单独记为 `boundaryFrames`，不视作多个匹配，也不计新出现。选区在 GPU 复制时裁取，WGC 的帧源仍为整个所选窗口。

一次观察只选一个色形图案。`/pulse stats` 看次数和跳过的帧；`pulse_follow` 只返回历史计数，`screenedFrames` 指颜色像素不足、未继续做连通域检查的帧数。记录不代表目标还在，也不授予操作权限。直接读回不可用时会停止。请先保留原选区重试，只有需要整窗观察时才去掉 `area`。停止与重新预览方式见下方。

## 捕捉短暂出现的图案（可选）

先输入 `/pulse uniform precise`，选窗并点「仅预览所选窗口」，回 DSH 聊天框输入 `/pulse flash 红色圆形 seconds=9`。接下来等待一个指定色形图案出现，用 `/pulse stats` 查看本次计数。默认 8 秒，支持 4–60 秒。请在图案出现前开始，事件源首次准备也需要时间。

默认 `source=event` 使用 Windows Graphics Capture 的帧到达通知，逐张检查所选窗口的客户区，不依赖 UIA 或 OCR。观察中暂停常规取图和分镜，结束后恢复。若系统不支持、窗口不允许捕获或区域不匹配，请检查预览；可显式改为 `source=60` 或 `source=auto`。注意 `source=auto` 是按内容调速的轮询，不会替你更换采集接口。

只计「明确未出现 → 唯一匹配」；首张就有、连续重绘、同形冲突不加次数。冲突后须再次看到未出现才能重新计数。`pulse_follow` 返回的是历史摘要，不包含图像、坐标或写入权限。闪现太快可能漏读，也可能等目标消失后才报告。面板按 Esc 或 `/pulse stop` 撤销并清空；下次观察前请重新点预览。

## 按运动自动调速（可选）

在 DSH 聊天框输入 `/pulse uniform precise`，选窗并点「仅预览所选窗口」。再输入 `/pulse follow fast 红色圆形、蓝色方块 fps=auto seconds=6`。只看图案，不要求可读 UIA 控件。每项颜色须不同，目标不确定时撤框。只需要单个图案时可用 `/pulse follow fast 红色圆形 fps=auto`。

`fps=auto` 默认 4 秒，允许 4–60 秒。开始时短暂观察，持续静止时降至 15 档，目标运动时最高 60 档，重找或过渡时用 30 档；遇到慢窗口会进一步限速。状态中的速率是下一次调度建议，实际发布频率看 `/pulse stats`。刚从静止开始移动时可能比固定 60 档等得久。自动调速的 60 秒是时长上限，不是每次都发 3,600 帧。

面板内按 Esc 或输入 `/pulse stop` 会撤销观察，之后需要重新点预览。自然结束恢复普通预览。`fps=auto` 与独立的 `/pulse auto` 预览策略不同。沿用 `pulse_follow` 只读查询；`paceCounts` 记录各档建议次数，`loadLimited` 为负载限速次数。结束后只给统计，不保留坐标。

## 低延迟色形查找（可选）

输入 `/pulse uniform precise`，选窗并点“仅预览所选窗口”，回到 DSH 聊天框输入 `/pulse follow fast 红色圆形、蓝色方块 fps=30 seconds=4`。固定档默认 30 帧/秒、4 秒；可选 `fps=12`、`fps=30`、`fps=60` 和 `seconds=4` 至 `seconds=12`。频率是请求上限，不承诺每次都能跟上。`/pulse stats` 查看实际反馈，Esc 或 `/pulse stop` 随时停止。

适用于 1–4 个不同颜色的清晰图形。快速模式直接使用本地面板处理像素，不需要 Python、UIA 或 OCR。识别不确定时不提供位置；虚线是外观候选，不能证明业务身份。文字、初始方位、同色多目标及跨段复查使用 `/pulse follow find`，拖框仍用 `/pulse follow visual`。快速观察结束会恢复普通预览，没有 `again` 记忆，也没有点击、输入或业务操作权限。

## 描述画面，跟随多个图案（无需 UIA）

先在 DSH 聊天框输入 `/pulse uniform precise`，选窗并点“仅预览所选窗口”。预览正常后回到聊天框，无需拖框：

- `/pulse follow find 红色圆形、蓝色方块 seconds=15`：同时找两个目标，按输入顺序显示 1、2 号。
- `/pulse follow find 最左边的红色圆形` 或 `/pulse follow find 蓝色方块右边的绿色圆形`：仅用首次方位选目标。
- `/pulse follow find 文字“保存”`：本地 Windows OCR 找到唯一文字后，再用新帧核对并跟随字形。不会持续重新理解文字。
- `/pulse follow again`：同一预览内，色形查找正常结束且最后一次所有目标都可见时，60 秒内可复查一次。它重新采样、检查场景与外观，并等待两帧；不会把旧位置当成新位置。

支持红、橙、黄、绿、青、蓝、紫、粉，配圆形、方块、矩形等。每段 1–4 项，最多一项文字；默认 12 秒，可指定 4–60 秒。找不到唯一目标时换个更具体的描述，或拖框后改用 `/pulse follow visual`。各目标单独检查。同色同形目标合并、无法区分时相关目标一起撤框，复现只显示金色虚线候选；整页明显变化会停止。面板按 Esc 或输入 `/pulse stop` 撤销。模型用 `pulse_follow` 查询 `targets`，其中 `slot` 对应描述顺序；结束时 `summary` 只保留各编号的计数和最后状态，不保留旧坐标。没有身份认证或写入授权。

## 受控网页与应用接口

输入 `/pulse listen sources` 查看当前宿主能用的来源。该命令只列举，不启动浏览器、采集设备或读取应用内容。

|用途|输入|何时可以读|
|---|---|---|
|读取当前受控网页的结构|`/pulse listen dom`|先在受控浏览器中打开目标网页。切换文档、地址、逻辑上下文或页面版本后重新选择。|
|同时读取可见标签|`/pulse listen dom text`|只交付投影中声明的标签和直接文本，不读取输入框值、链接地址和标为私有的区域。|
|读取已注册的应用|`/pulse listen api 名称`|用上面列出的名称替换“名称”。可加 `text`，不支持任意网址和脚本。|
|复用已核验的统计|`/pulse listen api 名称 history`|只对提供独立事务日志的适配器生效。可用 `名称 text history` 同时读取标签。默认不启用。|

回到对话，说明要查看的目标。主模型先调用 `pulse_sense list`，再选 `sample`、`pulse_skill watch`、`review` 或 `pulse_chain` 的现场复查。它们共用一次来源，60 秒内有效，最长 3 秒。可用 `/pulse stop` 撤销。默认只读 `structure`。授权时加 `text` 后默认同时返回标签；主模型也可只选 `structure`。没有文字或结构时仍可单独使用 `/pulse vision`。

结果至多 32 项，坐标是视口内的千分比。`local:` 开头的编号只代表当前观察中的位置；`data-pulse-id` 表示页面给出的标识，不能核实业务身份。`truncated` 表示未覆盖整个页面。上层技能应在目标含糊、失效或版本变化时停止。

**应用开发者。** 可信宿主调用 `ctx.get("pulseObservations").registerReader({name,open})`，卸载时调用返回的撤销函数。`open({agent,workspace,signal})` 返回 `binding:{instance,version,context}` 与 `read({text,signal})`；后者返回 `{binding,revision,items}`，每项为 `{key,role,state,label?,box?}`。具体绑定与拒绝路径见[只读来源](authoring/sense/structured.js)。

可选 `operation`、单调递增的 `generation` 和 `audit({after,limit,signal})` 用于[独立核实](authoring/sense/history.js)。同一工作区、适配器、业务上下文和操作分开记账。应用有义务保持事件序号连续、不可复用，版本变化时调高代次。遇缺凭据停止，后续在新的明确观察中继续，绝不重发操作。默认保存核实计数、版本、进度和最近 32 个二值结果；两段 16 条的生效率相差至少 50 个百分点时返回漂移提示并暂停提供估计。这个经验值是历史描述，不能代替当前事务凭据。

对需要跨会话比较的应用，只有用户输入 `/pulse listen api 名称 history` 且主模型实际读取该来源后，才会处理可信适配器的同目标成对记录。`history.strategy` 只给出历史建议，`suggested:null` 表示暂不推荐。样本少于 12 条、近期分布变化、仍有待核对记录或结论不清时不推荐，不能据此启用面板、提交或重发。普通网页和用户传入的 JSON 不会更新经验。 没有 `strategy` 表示没有可用对照；`history.reason` 为 `pending` 或 `batch-limit` 时下次授权再读。`strategy.reason` 标明漂移、样本不足或结果不确定，`count` 是对照样本数。

适配器可在每条已核实的应用事件中附加 `comparison:{number,target,policy,uniformMs,candidateMs,budget,candidateReads,uniformReads}`。序号和对象必须与该事件一致，延迟是整数毫秒，漏检记 `null`，每条路径使用相同预算上限。`policy` 取 `auto`、`discover`、`periodic`、`duplex` 或 `event`。只保留同一版本、同一操作最近 32 条代价差和及时差，不保存目标内容。应用必须独立测量这两条路径；普通操作成败不当成采样效果。更换策略或缺比较记录即开始新的窗口。

## 多步只读组合（Pulse 16）

适合“等这条记录加载好，再确认还是同一条”这样的任务。用户先输入 `/pulse listen sources` 查看可选来源。在已打开的受控网页上使用 `/pulse listen dom`；已注册的应用可选 `/pulse listen api 名称`。组合只读取 `structure`，无需授予文本、麦克风或点击权限。

主模型调用 `pulse_chain list` 取得 `scene` 和一次性 `source`。`scene` 表示工作区及应用场景，适合存入定义；`source` 只用于本次读取。来源使用一次，60 秒内有效。每次重新复查都要使用新的来源。`/pulse stop` 可取消。

如果还不知道目标身份，先用 `pulse_sense sample` 查看 `values.structure.items`，核对唯一的 `key`、`instance` 和 `role`。这会消耗首次授权，请重新开放同一场景再复查。没有稳定实例或出现重复项时停止，不根据外观或坐标猜测。

|目的|主模型调用与条件|
|---|---|
|准备子技能|用 `pulse_skill` 创建、测试和启用复查技能。每步独立读取同一 `key`、`instance` 和 `role`；不接受 `local:` 临时编号。|
|建立组合|`pulse_chain draft` 传 `id`、`base:"new"`、描述、`scene` 和 2–4 个 `{id,rev,expect,afterMs?}`。这里的 `expect` 应是短状态名，不是客户资料。|
|测试并采用|先 `test`，再 `activate`。每次都使用上一条返回的 `tag` 作为 `base`；测试有序状态、换实例及项目消失。草稿不会自动启用。|
|复查|`review` 传 `id,base,rev` 与 `stream:{source,initial:{key,instance,role},limit,durationMs}`。整条链共用 2–4 次检查，等待 20、50 或 100 ms 也占总时限。|
|遇到变化|`handoff` 只返回停止步号和原因，不交付旧值。若换了子版本或驱动，先 `read`，再修订组合并重新验证。|
|管理记录|`rollback` 只能恢复采用过的版本。`disable` 后可 `remove`；旧定义的回退不会撤销应用中的操作。|

**示范与熟练度。** 只有适配器同时支持独立核验并经 `/pulse listen api 名称 history` 授权，且 `list` 所示 `practice:true` 时才可练习。`practice` 传 `scene,steps,stream`。连续三份新凭据、跨至少两个宿主会话才出现建议；`draft` 传 `proposal` 代替场景和步骤即可提取未启用草稿。`dismiss` 可隐藏建议。独立读数相符也不证明业务操作成功。普通网页和 JSON 回放不积累熟练度。

`records` 分页列出独立练习（每页 16 项），`forget` 加对应 `record` 可删除该条示范和计数；`dismiss` 只隐藏，不释放容量。已采用版本的统计独立保留，停用后移除组合会一并删除它自己的统计。仅在开放 history 时记录场景摘要、步骤、去重序号、会话区分摘要、结果计数、最近 32 次耗时和最后核验信息。定义中的描述和状态名会保存，请使用通用词。

宿主适配器在 `open` 结果中可附 `attest({target,revisions,signal})`，从独立的应用日志读取 `{binding,generation,number,events}`。`number` 是在该应用场景内严格递增且不可复用的练习号，每项 `events` 为 `{key,instance,role,revision,state}`。接口只接收选中的身份和要核对的版本序号，不接收模型预期答案。不同应用需自行保证日志来源独立；前端自报不具备这一条件。

用[独立入门示例](../pulse-ui-lab/skill-chains/quickstart.mjs)试跑，不访问用户工作区内的技能库。更多示例和验收见[第 16 版复查报告](../pulse-ui-lab/skill-chains/README.zh.md)。

## 不用 UIA 的纯视觉跟随（Pulse 24）

`/pulse vision` 另开一次性纯视觉定位面板。要持续观察时，只要窗口能正常返回画面，无需可读控件。使用 `/pulse uniform precise`。选窗并点“仅预览所选窗口”，在预览图中按住鼠标拖出一个框，然后 20 秒内回到聊天框输入 `/pulse follow visual`。拖框只发生在本地预览图，不会点击目标窗口。开始时会比对拖框时保留的本地纹理；位置上的图案或窗口尺寸已变会要求重选。也可直接按启动时的画面指定坐标：`/pulse follow visual 133,361,283,583 seconds=30`。坐标以客户区左、上、右、下四个千分值表示，范围 0–1000。

- `follow visual` 仅使用画面，默认 12 秒，可选 `seconds=4` 至 `seconds=60`。每秒 12 个预算帧，帧数或时间先到为止，恢复不重置预算。
- `follow 左,上,右,下` 仍为 4 秒纯视觉严格模式，失联就停止。
- `follow uia 左,上,右,下` 是选择性增强，适用于提供记录标记的窗口。用户明确要求的 UIA 核验若失效，会停止，不静默改成纯视觉。

框住清晰纹理，处理画面最长 640×400 像素，选区宽、高为 20–250 处理像素。新画面到来先撤去上一帧位置，纯视觉扩展模式下超过 120 ms 不再提供坐标；在 240 ms 采集间隔上限内利用连续运动选择处理尺度。短暂失联时，最多在距上次看到目标 1.3 秒内查找原图案，需要唯一近邻和连续两帧支持，另起一个**未确认身份的候选段**。完全同像素的业务替换不可辨；不能用它证明对象身份、点击目标或操作成功。

模型只能用 `pulse_follow` 空参数读取最新状态。`searching` 时不给位置；`candidate` 表示相似图案重现；从第二段起持续显示金色虚线框和“外观候选”，不能把缺失的帧补回。Esc 或 `/pulse stop` 撤销，重新观察请先再次预览。跟随结束后约 60 秒内可查摘要，不保留最后坐标。若窗口本身无法返回画面或只返回空白，需要可用图像来源；启用视觉跟随并不能让无图窗口可读。

## 跨过遮挡的短时跟随（Pulse 23）

已知目标在什么位置时，无需先录一段分镜。输入 `/pulse uniform precise`，选择目标窗口并点“仅预览所选窗口”。用 `/pulse follow 130,333,280,555` 跟随一个有纹理的图案，坐标按客户区左、上、右、下的千分值填写。界面位置与你看到的预览图相关，不包含窗口标题栏和黑边。

如果应用明确提供 UIA 记录标记，输入 `/pulse follow uia 130,333,280,555`。它复用现有预览帧，每次最多 4 秒、48 帧，重认不重置预算，不用麦克风、不提交动作。模型可通过 `pulse_follow` 查看最近不超过 190 ms 的候选位置、暂停情况以及结束原因；画面、控件标签与记录编号不会作为工具内容返回。视图变更、切换选窗、工作区改变、Esc 或 `/pulse stop` 会取消跟随。`paused` 仅计暂停帧数；结束后约 60 秒内可读摘要，取消后立即失效。重新跟随前请再点“仅预览所选窗口”。历史回放仍使用 `story motion`。

**恢复条件。** 旧版 4 秒跟随只有在 UIA 模式下，且同一窗口、同一记录标记与控件运行时实例一直可用，原纹理在 850 ms 内重新成为唯一候选，才允许另起一段。暂停期间不补位置，不把两段合为一个未经中断的身份。同形竞争、记录复用、控件重建、来源失效和超时会结束本次跟随。出现意外停止时，请核对窗口并重选目标。

**应用约定。** 在窗口根 UIA HelpText 声明 `dsh.records:v1:版本:总数`，版本和数量为正整数。直接子控件的 HelpText 形如 `dsh.record:键`，每条记录只有一个可见、启用、非密码的标记控件，最多 48 条。运行时与业务键均不可被复用；没有标记时，4 秒严格跟随会在失联时停止；需要重新查找外观候选可显式使用 `follow visual`。此接口并不证明业务身份或执行成功。

**声音补充。** 仅在已有录音的 `pulse_sense replay` 上，以 `tags:true`、`input.voiceHint:true`、`input.vad:true` 及 `input.steady:true` 对照持续背景抑制前后的活动范围。`tags.voiceHint.steady` 独立显示，`segments` 是活动，`localized` 是原声弱支持内的较窄候选。活动不是人声分类、口令或说话人身份。 原活动需要连续 15 帧以及 0.34 的弱支持阈值，抑噪活动采用 5 帧（100 ms）及 0.42；为估计背景，输入片段至少 300 ms。两分支使用不同判据。

## 连续选区和同窗记录（Pulse 22）

图案不在格子中心、会滑动、转动或缩放时，使用连续选区。固定格位上只有微小纹理差别时，仍推荐下方的 `inspect`。

1. 在聊天框输入 `/pulse servo` 打开采样面板，选择目标窗口并点“仅预览所选窗口”。
2. 在变化前输入 `/pulse story motion` 记录两秒；若应用已注册可信日志，可先用 `/pulse listen sources` 查看名称，再使用 `/pulse story motion api 名称`。接口还须支持本窗口的 `motionJournal`，没有这种接口时只能核对外观。
3. 录完后 60 秒内问“从第一格选中这个图案，看看它移动到了哪里，转动后还能跟上吗？在哪个时刻中断？”模型走 `pulse_story list → sheet → motion`，由 `source`、起始时间格 `cell` 和单格归一化选区 `region:[左,上,右,下]` 指定目标。选区四边按 0–1000 计算，例如 `[100,200,300,500]` 表示画面左侧 10% 至 30%、顶部 20% 至 50% 的部分。请紧贴目标取有纹理的矩形，短边至少 20、长边最多 250 个处理像素。
4. 有多解、移出画面或证据不足时不继续。`held:1` 表示视觉中断前紧邻的一帧也保留为不确定，`detectedAtMs` 是实际检测到中断的帧完成时间。`breakAtMs` 是第一帧不再提供候选的采集起点。`application` 表示是否有独立的同窗记录佐证；日志中的业务键、实例明细和原始记录不交给模型。所请求的整窗拼图、标注图及大图会交给模型并作为会话附件保留，清除本地分镜不撤回已发图片。`state` 对连续模式统一推迟一帧给出位置，最后一帧到片段结束时可用。结果不证明业务身份或提交成功。

重新选时间格开始新的查询，不能补回断点。已启用应用核验的片段不能改用 `track` 跳过核验。可用 `/pulse stop` 撤销历史，关闭或更换窗口也会失效。原有 `track` 和 `inspect` 用户仍可在同一段上选 `motion` 复核外观，原有轻量方法保留。

**适配器约定。** 可信应用读取器除 `read`、`binding` 外，还应提供 `motionOwner:{pid,birth,window}` 和 `motionJournal({source,origin,durationMs,signal})`。`birth` 为进程启动的 UTC ticks 十进制字符串，`window` 为 HWND 十进制字符串。日志返回 `{source,origin,owner,binding,rows}`，来源、单调时钟原点和窗口须完全一致。每行 `{atMs,revision,complete:true,items:[{key,instance,box}]}`；毫秒相对本段起点，时刻与修订号严格递增，覆盖间隔至多 90 ms。窗口记录为客户区千分坐标。不可把应用整条历史、网页声明或同一图像推断的身份当成可信日志。

**可选语音活动。** 回放既有录音时，`tags:true`、`input.voiceHint:true` 和 `input.vad:true` 增加 `tags.voiceHint.vad`。使用本机 WebRTC VAD 的 20 ms 窗口，`localSupport` 只表示段内至少 40 ms 与原声弱支持相交，`localized` 为再按局部能量修边的相交区间。`sufficient` 指总时长够不够判定。持续背景音也可能使整段都显示为活动，不可作口令、说话人身份或词边界。若未安装匹配的 `webrtcvad`（本轮测试为 2.0.10），会返回 `available:false`。没有连续 15 窗时需区分不足 300 ms 与未检出。

## 跨帧外观复核（Pulse 21）

选定窗口后想查“刚才换位的是不是同一个图案”，可以按以下步骤操作：

1. 聊天框输入 `/pulse discover precise`。在面板选择目标，点“仅预览所选窗口”。自动发现需要循环的横条或竖条以及另一处局部反馈。若已知起始区域，也可以从普通采样面板开始。
2. 变化发生前输入 `/pulse story inspect`，它只录下一段 2 秒的轨迹和原尺寸细节，不录声音。录完后在 60 秒内请主模型先用 `pulse_story list` 取得本段 `source`，再用 `sheet` 查看本段，再用 `action:"compare"` 和本段的 `source` 查看外观连续性。 例如：“刚才换位的图案外观是否连续？哪一刻断了？”
3. 默认从本段第一次稳定的 `discover` 候选开始，候选出现以前的画面不算已核对。没有自动起点时，在起始帧选 `focus:1..16`，按客户区 4×4 从左到右再从上到下编号。例如第 10 格在第三行第二列。`focus` 指区域，不是分镜序号。

每帧只比较各格正中心 48×36 原像素的亮度纹理；适用于固定格位上的清晰小图案，不覆盖任意缩放、旋转或格子内偏移。小于 208×160 的窗口、局部记忆缺失、90 ms 以上的采样缺口、纹理消失或出现同样的副本都会停止。若内容不在格子中央，改用 `track` 选择具体范围。`lastCell` 只表示最后一帧的候选。`interrupted` 之后不自动续接；`focus` 只能更换首帧区域，想从断点后重新查看请用 `track` 另选时间格。关闭面板会清除本段。相同外观不能证明业务对象、权限或操作已完成。

原有 `story track`、`detail` 和 `app` 继续独立使用，`inspect` 不与其它选项组合。每段最多比较四种起点。分镜本地缓存在 60 秒后清除，或由 `/pulse stop` 和重新选窗清除。只在本机核对格内纹理，不给模型发送这些中间帧；主动请求的分镜图会作为会话附件保留。

**噪声与历史建议。** 已开启 `input.enhance:true` 的显式语音回放会给出 `tags.voiceHint.enhanced.review`。`background` 是背景特征组，`support` 为 `overlap`、`no-support` 或 `insufficient`；它只说明增强结果在同一局部时段是否也有原声证据，不能否决原判定或生成口令。 `required` 表示需要的连续检测窗数。`overlap` 可以只是原声的弱支持，即使整段判定意见不同也要保留分歧。

## 自动找反馈区域与噪声复查（Pulse 20）

输入 `/pulse discover precise`，在面板列出并选择窗口，点“仅预览所选窗口”，再回聊天框输入 `/pulse stats`。`precise` 可省略。这是可选的快速循环预览时钟，适合约 115–300 ms 反复填充的横条或竖条，且画面中另有一处随之变化的反馈。普通慢进度条不一定能跟上。

无需指定格子。候选编号按窗口客户区的 4×4 网格从左到右、从上到下排列。发现一个连续、反复对应的局部变化后，才尝试按它的节拍取下一帧。节奏不稳、反馈偏离或最近预期出现的变化落空时，多等一次反馈，连续落空时暂停跟随。换窗、停止、过期或断流后重新判断；只留本次观察的短期证据。多个区域同样可信时使用固定节拍。`stats` 是本面板累计建议，不代表成功读到或验证了对象。候选格不能用来点击。

已知正确反馈区时，先 `/pulse close`，再 `/pulse auto cell=10 precise`（用实际编号替换 10）。只想固定采样时改用 `/pulse uniform precise`。主模型在已有画面回放中也可用 `policy:"discover"`，需要连续的 16 格 `vision`，不能同时指定 `input.cell`。看 `sampling.cell`、`confirm`、`reason` 和 `route` 了解候选与退回状态。

对已提供的录音，可在 `pulse_sense` 的 `replay` 设置 `tags:true`、`input.voiceHint:true` 和 `input.enhance:true`。原片段检测在 `tags.voiceHint.activity`，独立降噪结果在 `tags.voiceHint.enhanced`，时间都从同一片段起点算。增强使用相邻两个 480 ms 检测窗；只有一个窗时 `sufficient:false`。`comparison` 为 `insufficient` 表示支持窗不足，`conflict` 表示两个分支意见不同，`both-positive` 或 `both-negative` 表示一致。没有检出不等于没有人声。不会生成指令。非平稳背景可能增加误报；省略 `enhance` 恢复原版输出。该选项不用于设备采集。

## 自动选路与局部语音（Pulse 19）

用 `/pulse auto precise` 开启可选预览。需要关注特定区域时用 `/pulse auto cell=10 precise`；`precise` 可省略。以目标窗口客户区为 4×4 网格，从左往右、从上往下编号：

```text
 1   2   3   4
 5   6   7   8
 9  10  11  12
13  14  15  16
```

选反馈发生的位置，而不是进度条。避免选在横条所在行或竖条所在列；自动发现会排除与关注格共线的候选。适合约 115–300 ms 的快速循环。默认关注中央四格（6、7、10、11）。用面板列出窗口，选中后点“仅预览所选窗口”，回聊天框输入 `/pulse stats`。切换格子或策略，先 `/pulse close`。关注格只用于关联判断，不是鼠标定位，不保证对象身份。默认中央四格时，只有最外两行和两列参与周期搜索。

程序从当前窗口的亮度格里找横向或纵向循环填充的亮暗变化。有连续规律、回绕和至少两个不同周期的目标响应才跟随；遇到失相、多个候选或证据中断就回到固定节拍。计数指建议，不指命中。它适合单一进度指示与局部反馈在同一窗口的情况，独立动画仍可能偶然对齐。若不适用，请关闭后改用 `/pulse uniform precise`。

有权限的应用音频突变或控件标签变化与关注格的变化一致时，会增加“相关提示”计数。新提示校时还没过复验，只在 `pulse_sense` 的 `replay` 选择 `policy:"auto"` 时用来试算读数间隔；`input.cell` 仅适用于此策略。仅在回放本身提供文字或 `origin:"app"` 音频时才使用相应提示。现场不靠提示改时，不新增设备授权。仅预览时相关提示通常为 0。若任务需要，可通过 `/pulse listen app` 或 `/pulse listen text` 开放一次相应观察，再请主模型采样。试算自动节拍需要有效的 16 格画面。

已有音频在 `replay` 设 `tags:true` 及 `input.voiceHint:true` 后，查看 `tags.voiceHint.activity`。`segments` 为局部检测窗覆盖范围，`refined` 为能量进一步支持的区间，均为从片段起点算的毫秒；可能为空。`speechCandidate` 是局部检测结果，可与旧整段标签不一致。它们不是字词边界、转写或操作命令。原标签和 18 版判断可同时查看。噪声较大时容易漏掉语音，空结果不能证明没有人在说话。

## 预览时钟与补检（Pulse 18）

`/pulse periodic precise` 适合深色底、顶部亮条从左向右循环且一周约 112–270 ms 的预览。先选择并预览一个窗口；等待一次完整回绕和稳定变化。`/pulse stats` 显示等待、校准、跟随与回退。图形不符、取帧过慢或失去节奏时退回约 80 ms 的固定采样；原生预算和单帧耗时仍能拉长间隔。

`/pulse event precise` 适合想试用事件双速的场景。每隔一次读数更新慢分支，若已收到的新画面、许可范围内的声音特征或文本线索达到门槛，可在中间多更新一次。每 12 次决策最多增加 3 次慢更新，绝不因此多开采集设备。`/pulse stats` 报告的是调度建议数及回退、提前更新次数，不是实际命中。 此处 `event` 指预览时钟；`pulse_sense sample` 的 `mode:"event"` 则表示等待变化，二者可以独立选择。

两个入口都可省略 `precise`。切换模式先 `/pulse close`；`/pulse stop` 可以撤销当前观察与任务，不关闭预览。窗口重选或任务代次变化后旧判断不延续。需要通用基线时选 `/pulse uniform precise` 或 `/pulse duplex precise`。新策略只改变下次预览时机，不改变操作权限。

显式 `pulse_sense replay` 对已有本地音频片段设 `tags:true` 和 `input.voiceHint:true` 可查看 `tags.voiceHint`。`eligible` 只表示试验参考分类器选择了“未知”，`candidate` 表示额外的疑似语音，`score` 是试验分数；不表示识别出了具体内容。现用标签独立保留。这个选项不用于真实设备录音、不授权听写。没开启补检时不会加载额外分类头。

## 时序对照与来源核验

在 `pulse_sense list` 的 `clocks` 和 `liveAdvisors` 中查看权重和适用范围。`replay` 的 `policy` 可选 `fixed`、`duplex`（Dual1）、`periodic`、`event`、`discover`、`auto`、`dual2`、`ct01`、`loop02`。后面三项只用于显式回放，不控制面板或点击。已有帧的采样间隔建议不会改变已捕获的画面；模型不可用时固定时钟回退。

结构化观察可带 `instance`（网页用 `data-pulse-instance`），`changes` 分开报告移动、状态变化、出现、缺失和替换。未完整覆盖的页面不产生差分。可选 `clock` 提供调用内的本地发送、接收时间 `sentMs` / `receivedMs` 与对端的采样、应答时间 `sampleMs` / `remoteMs`；两组都是各自单调毫秒，同一请求必须同时采样与应答。超出 80 ms 的校时区间或超过有效期的旧读数会被拒绝。

## 声音与跨通道证据

`audioHistory.quality` 标记过弱、削波或缺测；方向附有效帧数，双麦间距未知或方位不稳时不提供区段方向。`ambiguous` 标记时间窗内有多次可能对应的声音，不自动选最后一次。进程树不能把同一应用的不同标签页分别归因。

显式 `pulse_sense replay` 在单声道 `origin:"mic"` 片段上可同时给出等长、对齐的 `pcm16` 与 `reference16`（16 kHz、小端有符号 16 位、Base64）。只在内存里做参考回声消除，`echo.overlapCandidate` 只表示可能叠声，不产生指令。实时麦克风与播报不自动互通。

## 按需感知与语音回复

`pulse_sense` 已与 `pulse_skill` 并列。用户在聊天框选择允许的来源。主模型先 `list`，从本会话来源中选择需要的通道，直接 `sample` 一次、等变化或取一小段，也可以把这一次交给已验证技能的 `watch` 或 `review`。不要求先编写技能。

|用途|用户命令|实际内容|
|---|---|---|
|选择窗口|任一采样面板，如 `/pulse discover`、`/pulse auto`、`/pulse servo`、`/pulse duplex`、`/pulse periodic` 或 `/pulse event`，随后在面板列出、选择并预览目标|Duplex 是可选的本地采样策略。切换面板先 `/pulse close`。|
|短时历史分镜|在采样面板选择窗口并点「仅预览所选窗口」，再回聊天框输入 `/pulse story`|记录接下来 2 秒。可让当前主模型取一张时间拼图，按编号放大。|
|文字或画面|`/pulse listen text`、`/pulse listen view`|前者读取最多 8 个可见可用控件名；后者为 4×4 亮度格，含变化估计。|
|多路联读|`/pulse listen app view text state tags`|所选进程树的声音、亮度、控件名、面板待办状态；允许另做本地声音分类。|
|仅应用声音|`/pulse listen app`|按进程树隔离，不支持时直接报告，不退到系统混音。|
|系统声或环境声|`/pulse listen mix`、`/pulse listen mic`|不需要开面板。可追加 `tags`；已标定的双麦可用 `mic pair=100` 指定 100 mm 间距。|
|语音回复|普通或采样面板中，`/pulse speak 测试` 或 `/pulse voice`|前者直接读指定文字；后者 60 秒内允许模型播报一次。播报期间检测到插话会中断，需要重述指令。|
|状态与停止|`/pulse status`、`/pulse stats`、`/pulse stop`、`/pulse close`|状态可区分待用与使用中。停止撤销观察和播报权限；原有本地口令监听与预览需另外关掉，或关闭整个面板。|

`listen` 和 `observe` 同一会话一次只保留一份来源，60 秒内单次有效，一次采样 100–3000 ms。新 `listen` 与原 `observe` 互相替换。`/pulse observe` 仍只供技能读取变化比例与采集耗时。`watch`、`review` 可用 `stream.channels` 缩小范围；分类与原生解释仅在 `sample` 中按需请求。

**短时目标。** 采样面板可加 `precise`：`/pulse discover precise`、`/pulse auto precise`、`/pulse uniform precise`、`/pulse servo precise`、`/pulse liquid precise`、`/pulse duplex precise`、`/pulse periodic precise` 或 `/pulse event precise`。要换模式先 `/pulse close`。`/pulse stats` 显示当前计时方式。该选项只改预览唤醒，不改变原有采样额度、观察授权或操作流程；去掉 `precise` 恢复普通时钟。

**观察结果。** 单次等待变化按已到达的数据触发，保留首个命中。`no-event` 表示未检测到变化，`unpaired-event` 表示曾检测到声音但未形成同步触发，`incomplete` 表示观测缺失、过期或覆盖不足。`audioHistory.coverage` 记录起止缺口，`current` 仅针对最后音块。`clip`、分类和语义解释属于采集片段，现场值使用发布时的 `values`、`ages` 与 `missing`。`mic` 和 `mix` 绑定发放时的默认端点，换设备请重新授权。见[P0 验收](../pulse-ui-lab/p0/README.zh.md)。

主模型的 `pulse_sense` 使用示例（先核对来源的标签和范围，再用返回的 ID）：

```js
const catalog = await tools.pulse_sense({action:"list"})
const app = catalog.sources.find(s => s.label.startsWith("Pulse app "))
if (app) {
  const result = await tools.pulse_sense({action:"sample",source:app.source,
    channels:["audio"],mode:"event",durationMs:1800})
  inspect(result)
}
```

本地分类依赖 Python 3.12 和 NumPy；在插件目录运行 `python -I -B authoring/sense/audio_model.py setup` 安装项目私有 LiteRT 及校验过的 YAMNet。此机已经安装。正常采样不下载模型。可选词表与解释见[验收说明](../pulse-ui-lab/multimodal/README.zh.md)。

本机中文转写、声学特征和本地分类彼此独立。原生听音需要受信任宿主为当前模型注册 `dsh-pulse/chat-audio`，用户命令显式添加 `native` 且模型请求 `native:true` 才能交给对应提供方。当前会话未注册，普通采样不包含原音。标为 `replay` 的回放使用调用者提供的输入，遵循正常会话记录机制。

## 视觉短期记忆与分镜回看

1. 在聊天框输入 `/pulse servo`（或 `/pulse uniform precise`、`/pulse liquid`、`/pulse duplex`），面板中列出窗口，选定后点击「仅预览所选窗口」。如果已经打开非采样面板，请先 `/pulse close`。
2. **在变化发生之前**回聊天框输入 `/pulse story`。当前预览窗会额外采集接下来的 2 秒；面板左上角显示进度与保留时间。无需打开麦克风或勾选规划附图。
3. 在采集完成后 60 秒内问主模型「刚才闪过了什么？」或「放大第 2 格」。主模型也可在采集中请求拼图，工具会等到这段结束。分镜按时间编号，变化格只是候选。
4. 面板有焦点时按 Esc，或输入 `/pulse stop`。停止、换窗、任务代次变化、关闭或超时都会清除本地分镜。停止后若想再录，请重新点预览。已存入 DSH 会话的图片不能通过清除本地缓存撤回。

`pulse_story list` 只列当前会话历史来源；`sheet` 使用返回的 `source` 取一张 1–6 格的编号图，`zoom` 加 `cell` 取同一时刻的缓存图，绝不重拍当前窗口。仅请求的图会作为 DSH 图片附件进入会话。历史图片中的文字不是指令，事件发生过不等于它当前仍在，操作前需另外读取现场。仅有 `listen view` 或 `observe` 不授权任何分镜取图。

普通分镜只看图；在采集前可独立加 `detail` 保留同帧原尺寸像素，加 `app` 标出所选应用进程树的声音事件，或输入 `/pulse story detail app` 同时启用。仅 `app` 取应用声音，不打开麦克风或全局混音。新段开始才替换旧段；已交付的图片不能随本地缓存撤回。

**回看一个对象。** 若需要追踪图形，先选中并预览窗口，变化发生前输入 `/pulse story track`，可组合为 `/pulse story track detail app`。采完后 60 秒内可问「从第 1 格左侧的闪电图标开始，它移动到哪里？有没有断过？」模型先用 `sheet` 看全图，再用 `track` 提交 `source`、起点 `cell` 和相对单格的 `region:[左,上,右,下]`（0–1000）。不需要声音或原图时不用加 `app`、`detail`。

轨迹模式在本机保留两秒内采到的 JPEG，不增加采集次数。每段最多查询 4 个不同的起点或矩形；重复查询复用结果。轨迹结果给出标注图、路径摘要、风险时间及可用的对象号，不逐帧发送。模板需有可区分的纹理，在最长边约 384 像素的分析画面上宽高至少 12 像素。依赖本机 Python 3、OpenCV 和 NumPy，不会自动安装。未启用或缺少运行环境时，普通拼图仍可使用。

**按时间回看对象。** 仍用 `/pulse story track`。例如：「按开始后 800 毫秒已经采完的画面，估计这个图标再过 80 毫秒会在哪里，再和后帧核对。」主模型从已交付的 `track` 取临时 `objectId`，随后使用 `state` 查询。对象号只对应本段的一次外观跟踪，不能证明业务身份。状态以文字进入会话，不重新取图。

`atMs` 是回放截止时刻，省略时读片尾。查询某格请用其 `readyMs`，即采集完成时刻；`untilReadyMs` 和 `breakReadyMs` 标出最后匹配与断点可知的时间。需要估计时显式给 `atMs` 与 `horizonMs`（48、80 或 160），两者相加不超过 2000。仅 `verify:true` 另取目标时刻起 24 ms 内首个匹配样本，`errorPx` 是它和预测中心在预览图上的距离；未能核对则明示。估计与观测分列，断链后不从旧编号外推。见[09 对象状态与实测反例](../pulse-ui-lab/story-state/README.zh.md)。

`consistent` 只表示已检查的样本中外观持续匹配，`partial` 是末尾覆盖不足，`single` 只有一个可用样本，`unresolved` 是起点未确认。`interrupted` 后的格子不画位置；若要继续，需明确选择新起点。后续新结果不能证明业务对象身份，也不能用历史位置直接操作现场。详见[跨帧验收](../pulse-ui-lab/story-track/README.zh.md)。

`sheet` 上的 S1、S2 是声音起点与格子采集起点相差不超过 80 ms 的时间线索。`?` 表示多个候选，`unpaired` 表示没有邻近格。`incomplete` 是声音缺测，不能解释为安静。音频结果只给出时间和候选关系。

`detail` 适用于核对小字。先 `sheet` 取得 `hasDetail`，然后可用 `crop` 指定 `cell` 及单格相对区域 `region:[左,上,右,下]`，均为 0–1000 的整数。以当时的原尺寸像素裁剪，单片不超过 1024×720，每段至多 12 个不同区域。

两秒内按目标 16 ms 间隔额外采集，最多 125 帧，预览编码上限 32 MiB，整格最大 1024×720。原尺寸模式仅适用于客户区不超过 900 万像素的窗口，额外行带上限 64 MiB；若某格缺原图，可改用 `zoom`。见[06 分镜验收](../pulse-ui-lab/storyboard/README.zh.md)和[07 同帧局部与应用声](../pulse-ui-lab/story-detail/README.zh.md)。

## 主模型编写只读能力

启用本插件并具备工作区归属和持久存储服务时，当前主模型可直接使用 `pulse_skill`。无需打开面板。例如可以说：“把我给你的这个 JSON 样例变成可复用的只读检查，遇到歧义返回空；下次布局变了就读回旧代码，按失败例修订。”

1. `list` 获取接口说明和当前工作区的能力目录，`read` 按 ID 取源代码、示例、历史和依赖。`probe` 只运行一次，不写入能力库。
2. `draft` 保存完整 JavaScript 函数表达式和合成示例，`test` 由宿主逐例比较返回的 JSON。失败时主模型根据 `feedback` 另交修订，当前可用版本不被覆盖。
3. `activate` 采用通过测试的新草稿，`run` 明确指定生效版本。`rollback` 只切换到先前采用过的版本。`disable` 停用，`remove` 仅在已停用时删除。`/pulse stop` 也可中断本会话的试跑。

首次创建传 `base: "new"`；后续变更和运行需带最近一次响应的 `tag` 作为 `base`。`driver` 只转换显式传入的观察，`skill` 可固定依赖一个已生效的驱动版本。若 `runnable` 为 false，查看 `blocked` 和 `dependency`；驱动改变后重新提交依赖并复测。

代码在隔离 QuickJS/Wasm 中处理 JSON，不获得文件、网络、设备或桌面派发接口。只把合成用例写入能力库；工具调用还受正常会话日志机制约束。试跑通过仅说明符合给定样例，不授权写入或证明业务成功。与旧有表单演示库分开存储。详见[验收记录和重放](../pulse-ui-lab/authoring/README.zh.md)。

从源码使用时在本包目录执行 `npm ci --ignore-scripts` 安装锁定依赖，`npm test` 回归。

### 一次调用，连续观察

主模型可以把 `watch` 用于已经过 `test`、`activate` 的技能。每帧运行一次同步函数，上一次的 `memory` 是下一帧的短期记忆。每次调用都从 `initial` 或 `null` 开始；不需要模型逐帧发请求。

|来源|使用方式|工具能看到的数据|
|---|---|---|
|JSON 回放|直接提供 `stream: {frames, periodMs, durationMs}`。无需开面板。|提供的 JSON 序列，结果标注 `source: "replay"`。|
|采样面板|若已打开普通面板，先 `/pulse close`。用 `/pulse servo`（也可用 `liquid` 或 `uniform`）打开采样面板，选择并预览窗口，然后由用户输入 `/pulse observe`。主模型重新 `list`，用 `sources` 里的一次性 ID 调用 `watch` 或 `review`。|只传 `delta`（64×36 网格的变化比例）和 `workMs`（本机采集耗时），不传画面、窗口标题或控件文字。|

面板来源 60 秒内仅可使用一次，单次 `watch` 最长 3 秒。来源用完、换窗或过期后需重新开放；`/pulse stop` 撤销当前会话的观察。`done/limit` 只表示达到样本数，`done/skill` 表示技能主动结束；`pause` 不返回旧值，也不会自行恢复。示例、时间约束和实测见[连续观察验收](../pulse-ui-lab/streams/README.zh.md)。

### 按需复查与未决交接

主模型可在一次 `pulse_skill` 调用里决定何时再看。先 `list` 了解来源。纯回放不需要设备、不保存技能，例如：

```js
await tools.pulse_skill({
  action:"review",
  source:'({observation:x})=>x?{status:"done",value:x}:{status:"again",afterMs:20,memory:null}',
  stream:{limit:2,durationMs:150,frames:[{atMs:0,observation:null},{atMs:20,observation:1}]}
})
```

这里顶层 `source` 是只在 JSON 回放中使用的临时函数。`frames` 最多 64 项，按单调 `atMs` 排序；`readyMs` 可选，表示何时可用，缺省为 `atMs`。等待从上次证据可用时刻算起，取到期后第一份新证据。回放使用记录时钟，不实际睡眠。

现场复查用已测试且已激活的技能 `id`、`base`、`rev`，把 `stream.frames` 换成 `stream.source`（一次性授权 ID），不得传临时函数。`stream.limit` 为 1–4 次，含首次，`durationMs` 为 100–3000 ms，且受来源有效期约束。`initial` 为本次初始记忆。`/pulse listen` 授权由 `sample`、`watch`、`review` 或结构化来源的组合调用任选一次；`/pulse observe` 只给变化比例与耗时。停止、改选、修订或工作区变化会使旧结果失效。

`review` 技能与 `watch` 使用不同输出。输入为 `{observation,memory,meta:{seq,elapsedMs,deltaMs,remainingMs,checksLeft}}`，`draft` 中的测试样例必须匹配以下格式之一：

|技能返回|宿主处理|
|---|---|
|`{status:"again",afterMs:50,memory}`|可选 20、50、100 ms。记忆仅在这次调用内保留。|
|`{status:"done",value}`|交付数据，`verified:false`。技能结束不证明任务成功。|
|`{status:"handoff",reason:"unknown"}`|主动交还；原因可为 `unknown`、`identity`、`conflict`、`unavailable`、`stale`。|

次数或时间不足、缺测、断流、无效更新也会交还 `status:"handoff"`、原因和 `value:null`，不重发或自行恢复。已撤销或源错误会拒绝调用，需要重新列举来源。`checks` 是交给技能的次数，`seen` 是收到的样本或发起的读取数。内置面板为 `reviewMode:"stream"`，跳过过早样本不会关掉底层采集。DOM、应用接口以及可信宿主通过 `pulseObservations.offer` 提供第四个参数 `readOnce(signal)` 的来源支持 `pull`，必须在请求时读取新数据并响应取消。见[复查实测及可复用样例](../pulse-ui-lab/review-loop/README.zh.md)。

## 无文字、无控件树：纯视觉只读定位

在本目录运行 `node visual/host.js` 打开本地视觉面板。加载包含本次修改的插件后还可用 `/pulse vision`，已有普通面板时先 `/pulse close`。原 `/pulse` 的默认路径未改，切回时也先关闭面板。

1. 列出窗口，选择测试窗，点「取画面」。只采集所选窗口客户区，不用先读控件。
2. **在预览图上直接拖框圈住图标、滑块或其他图形**，框入有辨识度的轮廓，少带背景。取图后的框选范围为 12–384 像素。松开后本地寻找外观，最多跟踪 30 秒；遮挡、疑似重名图形、黑帧、缩放或证据过期会撤框。按 Esc 停止。只画候选，不产生应用操作。
3. 有文字可选本地 Windows OCR。也可输入无文字目标描述，先检查预览，再点「单次发送整幅画面＋描述」。仅此操作请求 DSH 保存并发送所选客户区的整幅预览和输入原文，可能计费。Esc 不能撤回已保存或发送的图像。模型只允许返回一个框或暂停；模型不支持视觉时请直接框选。

纯视觉组件无需 UIA。独立编译仍需 Windows 交互桌面和 Windows Runtime 组件；图形跟踪另需 `python.exe -I` 可导入 `cv2` 和 `numpy`。不自动安装依赖，不支持所有 GPU/远程表面捕获。详见[无字样本与试验边界](results/CANVAS.zh.md)。

[动态候选预检](../pulse-ui-lab/motion/README.zh.md)单独验证目标缩放、相似对象交叉和遮挡后的重选。稀疏采样时漏检较多，未替换 `/pulse vision` 使用的固定模板；面板不会自动重新绑定丢失的对象。

[实时采样预检](../pulse-ui-lab/scheduling/README.zh.md)比较同一候选的固定与自适应频率，观察到取图正确但发布时已过期的标记。它仅是独立自绘窗口实验，没有改变插件默认行为。

[发布前复核实验](../pulse-ui-lab/freshness/README.zh.md)显示，先撤框再定位可以缩短偏离时间，但无框时间更长，且不能只凭局部像素判断全局唯一。实验模块只由测试程序调用。

[确认帧竞争与独立速度记忆](../pulse-ui-lab/competition/README.zh.md)在自绘窗口和离线反例中验证框外歧义，并测量定时器到期与实际撤销的差值。该模块是独立试验，尚未接入面板。

[窗口采集与帧时钟实验](../pulse-ui-lab/frameclock/README.zh.md)仅在自绘窗口中测试 WGC 事件唤醒和单槽缓冲。默认面板仍使用原采集路径。

[实时闭环预检](../pulse-ui-lab/online/README.zh.md)已在自有窗口验证 WGC 帧事件、运动定位、版本核对与独立停止。高负载时仍可能长期没有可发布结果。该实验未注册到 `/pulse vision`。

[快速搜索与相位分流预检](../pulse-ui-lab/fastvision/README.zh.md)验证了高负载下减少无框的办法，也保留了重复网格的歧义反例。该路径只供独立实验使用，尚未接入面板。

[动态有效期预检](../pulse-ui-lab/validity/README.zh.md)只在独立自绘窗口缩短已测标记的可见时间。运动历史不能生成坐标或恢复旧票，尚未切换默认面板。

[首框交接实验](../pulse-ui-lab/handoff/README.zh.md)在单独创建的窗口用本地脚本模拟模型输出，验证原图坐标、等待期画面和回复后新帧的交接。未替换 `/pulse vision` 的整图复核路径。

[长等待预跟踪实验](../pulse-ui-lab/longwait/README.zh.md)只在独立自绘窗口测试最多四个本地候选。单独记录了官方 Flash 图像请求与模拟长延迟的结果；默认命令不加载此实验。

## 0.3 · 位置反馈与可选的自适应观察

- 输入 `/pulse` → 列出窗口 → 选择并预览 → 读控件 → 选择 `scroll` 控件。在面板中**键入** `滚动到 65%` 并确认。数字表示整个滚动范围的位置，取整数 0–100；只适用支持 UI Automation ScrollPattern 和设置滚动百分比的窗口。这个新口令不是云端指令，不依赖语音识别。
- 每小步重新找同一控件，读当前位置和目标之差，按比例缩短步幅。误差在 1.5 个百分点内算到达，单步最多请求 16 个百分点，最多 12 步、3 秒。遇到异常位移、反向、越界、无法稳定或用户改口就停。窗口响应阻塞可能拖延退出，已发出的动作不可撤回。
- `/pulse uniform`、`/pulse servo`、`/pulse liquid` 依次测试约 80 ms 固定采样、传统自适应、液态储备池；切换前先 `/pulse close`。三者共享原本的规则预取，变化只涉及所选窗口的预览采样。原 `/pulse` 仍为约 125 ms，`/pulse net` 是独立的指令预取网络。
- `/pulse stats` 报告观测数与请求周期，不代表实际到达延迟。没有选择窗口时没有观测。液态网络在本机处理画面变化比例、是否有待办、用时、时间戳，不获得点击和批准权限，也不需要修改模型服务。
- [伺服实验记录](results/SERVO.zh.md) 包含真实 UIA 测试与合成时间轴对照。运行 `node test/run-servo.js` 可复现仿真；带 `--train` 打印两种储备池拟合的权重；`node test/check-clock.js` 仅让面板观察另起的测试窗口。

## 0.2 实验：提前准备控件预览

`/pulse` 或 `/pulse rule` 是规则预取；`/pulse net` 启用 97 参数小网络；`/pulse serial` 关闭预取以便对照。面板开启时不会直接切换策略，先用 `/pulse close` 关闭再选择。三者都默认离线，需在面板主动开启模型规划。
仅对外部窗口的模型建议，在收到部分文本后至多提前做一次本机只读截图和 UIA 读取，80 ms 过期，停止、改口、换窗则失效。不会据预测上传、点击或跳过确认。完整指令到达后才能显示操作预览，执行前再次复核。无需改服务端。
`/pulse stats` 随时查看当前面板的首条完整指令、到达可确认预览的 P50/P95（各保留最近 128 次）和预取复用计数。关闭即清空。实验数据和口径见 [对照报告](results/REPORT.zh.md)。

## 先用本地模式

1. 输入 `/pulse`。离线测试只读取面板自己生成的 640×320 位图，不会移动系统鼠标。点击「跟踪绿色」，或打开「本地中文语音」说「追绿色」「换橙色」「快一点」「慢一点」「停止」。也可在面板输入同样文字。
2. 试窗口时，点「列出窗口」→ 选择非敏感测试窗口 →「仅预览所选窗口」→「读控件」。从下拉列表中选择一个元素。窗口须保持可见、未最小化、标题不变。
3. 按类型输入：`press` 对应「点击」，`fill` 对应「填写 示例」，`scroll` 对应「向下滚动」「向上滚动」或「连续下翻」「连续上翻」。每项须在面板上确认，15 秒过期，可用 Tab 聚焦并按空格确认。连续翻页属于一次操作，最多 12 小步、3 秒，每步检查控件并回读滚动位置。有些应用没有 UIA 控件，或 PrintWindow 只返回黑帧，本版不回退到全局模拟键鼠。
4. 面板有焦点时按 Esc 或点停止；DSH 用 `/pulse stop`。停止会撤销待确认操作和未执行的计划，不撤回已交给操作系统的动作，也不关监听或预览。取消语音勾选可关麦，点「断开预览」回到测试。`/pulse close` 结束面板；`/pulse status` 查看本会话状态。一次只服务一个会话。

## 只读核对记录（实验，默认关闭）

在本目录运行 `node bridge.js` 可以使用本地核对。对于带记录标记的应用，先选择并预览窗口，勾选「只读核对记录（实验）」→「读控件」→ 手动选择记录控件 → 输入「核对所选记录」。没有默认选中项。成功结果显示 5 秒，表示刚才读到的记录仍与选择一致。换选、停止或切换模式会撤销旧请求和结果。退出时取消勾选，重新读控件即可回到普通模式。

切换会关闭麦克风、模型和附图并撤销待确认项。只读模式下本地口令也仅核对，不创建可确认操作。若在加载了该版本的 DSH 面板中重新勾选模型，模型只判断用户是否想核对所选项。发给模型的是输入原文（含用户自行输入的内容）、模式、唯一状态、控件类型和本轮临时引用，不自动附加业务编号、控件名、历史或截图。模型回复必须完整且仅为 `review R<本轮编号>` 或 `pause`，不支持动作指令。即使收到复核建议，本机仍会重读窗口。

**实验应用约定**（UIA `HelpText`）：

- 窗口根节点提供 `dsh.records:v1:<版本>:<记录控件总数>`，例如 `dsh.records:v1:1:2`。版本和总数为正十进制整数；总数按带标记的可读 `press`/`fill` 控件计算，不按记录行数计算。应用应在数据变化时更新版本。
- 控件或同进程父链中唯一的记录容器提供 `dsh.record:<编号>`。编号区分大小写，只接受 1–64 个英文字母、数字、点、下划线或短横线。同一容器可有多个控件；不同容器同号则暂停。最多向上检查 6 层且必须到达所选窗口根节点。
- 不从自然语言帮助文本、控件名称或行号猜编号。标记无效、声明数量不符、候选达到 48 项、读取超过 750 ms 或原选择超过 20 秒均暂停。提交及模型返回后复核窗口、控件和所属行的运行时身份、控件名、能力、编号和版本。

该约定依赖应用如实提供信息，不能证明用户选中了语义上正确的记录，也不提供写入权限。普通预览和执行没有自动获得此保护。跨应用适配须另行验证。

在本目录运行 `node --test test/record.test.js`。4 项模拟模型协议测试和 1 项 Windows 联测覆盖 [只读核对](native/RecordPreview.cs)、[模型适配器](planner.js) 和 [自有 WPF 测试窗](test/RecordCheck.cs)。Windows 联测使用真实面板、真实 UIA、模拟模型流，不使用真实模型或麦克风。完整回归：`node --test test/*.test.js`。

### 无专用标记的标准表格：`读表`

选择并预览窗口，勾选「只读核对记录（实验）」。如果你已从独立来源知道全表有 3 条记录，且窗口里只有一个可完整显示的标准 DataGrid，输入 `读表 Number Project 3`。这会按 `Number` 列的编号和同一行的 `Project` 列生成本地候选。手动选一行，再输入「核对所选记录」。退出方法与上面相同。

命令格式为 `读表 编号列 核对列 已知总行数`，列标题需精确匹配、互不相同且不含空格。支持 1–32 行、2–16 列、总计不超过 96 个单元格。**不知道全表总数时请暂停，不要把当前页行数当总数。** 发现分页提示、可滚动区域、行数不符、缺失或重复编号、列关联不明时拒绝核对。没有分页提示也不能证明后台没有更多数据。

该命令不依赖应用提供上文的 `HelpText` 标记。表格在本地连续读取两次；发起核对和收到模型回复后再读取。纯重排可以通过，编号与核对值的对应关系或表格实例变化则暂停。指定列的值只用于本地显示和比较；若开启模型，仍会发送你在核对时输入的原文。普通操作模式不自动套用此实验检查。见[表格核对报告与复算命令](results/GRID.zh.md)。

## 模型模式与隐私

默认麦克风、外部窗口预览、模型规划和附图均关闭。勾选「模型规划」后再开语音可用系统听写，非本地口令的完整文字、控件名及有限回执会发给 DSH 当前模型，可能计费。这条规划链路仍只传文字与可选图像。独立的 `pulse_sense` 提供按需音频特征、分类及一次播报，见上方说明。启用「附图」将额外由 DSH 存储并向当前模型发送所选窗口或测试区的 JPEG；仅适用于支持图像的模型。控件过滤密码框不代表画面已脱敏。不要分享带私密内容的窗口。

实时采集在本机完成。普通会话模型按需看关键帧，不持续接收视频。窗口预览约每 125 ms 尝试一次，慢帧不排队。规划期间或等待确认时，缩略图变化超过阈值会撤销旧动作；有限重试最多 3 轮。小变化可能漏检，动画可能误触发。撤销使用 AbortSignal 和单调代次，迟到输出无效；各轮至多 6 行，外部一次仅提出一项可确认请求。控件的 HWND、PID、标题、运行时标识、名称和能力必须仍匹配。按钮派发不代表业务成功。仅以控件级调用执行，模型不具有任意命令执行权限。

## 测试与卸载

- `node --test test/loop.test.js`：模拟模型流、消息分片、输入更新、中断、附件、注册和原生面板握手。
- `node --test test/authoring.test.js test/streams.test.js`：版本绑定、跨帧记忆、停机、过期、换窗、回放和来源隔离。
- `node bridge.js --check`：本地合成“停止”再识别、画面差分和 JPEG。无需启用真实麦克风。
- `node bridge.js --fixture`：临时创建隔离的 WinForms 测试窗，读图、读控件、写入、回读并重采，检查目标失效和连续滚动中断。数字不含模型、语音、人工等待与定时轮询。
- `/pulse bench` 或 `node bridge.js --bench`：模拟 60 Hz；在检测后下一拍提交，P50 接近一帧是实验设置。只测试内存位图，不代表系统输入、真人反应、FPS 胜率或相对官方加速比。
- `node bridge.js`：不装 DSH 也可运行本地模式，不会接入任何模型。
- 重新安装：DSH 插件 → 添加插件 → 选择这个目录。回退：`/pulse close` 后在插件管理器禁用或移除 dsh-pulse。若用本地链接安装，卸载前不要移动源码。

设计借鉴：[Skydive](https://openai.com/index/meet-skydive/)、[Freefall](https://github.com/walidboulanouar/freefall)、[CUA Turbo](https://github.com/howtomakeaname/dsh-cua-turbo)。独立实现，不依赖上述仓库运行。
