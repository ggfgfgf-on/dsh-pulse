# Pulse 使用说明 · preview.8

## 从本地练习开始

输入 `/pulse`，先使用面板内置的练习对象。内置练习不需要视觉跟踪的 Python 环境。切换到其他软件前选择窗口并预览；检查目标窗口和字段，再确认当前这一步。外部窗口状态变化时需重新预览。`/pulse stats` 查看本次统计，`/pulse stop` 停止，`/pulse close` 关闭面板。

观察结束、来源撤销或窗口切换后，`/pulse stats` 还会在短时间内显示脱敏的最后摘要。它只包含结束原因、帧数、跳过数和记录计数，不包含目标键、位置、实例、来源标识或应用记录。重新开始一段观察会清除旧摘要。

## 看图、跟随、读数

- `/pulse vision`：从预览画面选择区域，只读定位。
- `/pulse uniform precise`：先预览，再用 `/pulse follow find 蓝色方块` 或拖框后用 `/pulse follow visual`。重叠、遮挡、替身会影响结果，不能把画面位置当作身份证明。
- `/pulse servo`：打开自适应采样面板。预览后可以用 `/pulse observe` 开放一次短时的变化读数，或 `/pulse story` 录制短时分镜。
- `/pulse auto` 和 `/pulse discover`：仅在画面周期与局部变化符合条件时调整采样间隔。没有可靠候选时退回固定间隔。
- `/pulse listen view`：向当前会话临时开放窗口预览的亮度变化。`/pulse listen app`、`/pulse listen mic`、`/pulse listen mix` 分别用于明确选择应用声音、麦克风和系统混音。音频证据不等于发令者身份。

安装包不包含研究模式 `duplex`、`periodic`、`event`、`ct01`、`loop02` 或基于额外模型的声音 `tags`、`voiceHint`。这不影响显示器预览、系统语音命令和免模型的声音特征。无需从其他版本复制模型。

## 同窗记录与双麦方向

输入 `/pulse listen sources` 查可用应用。`follow scene` 可追加 `records=名称`，仅在当前外观与同窗应用记录相符时返回位置；同名换实例要重新开始。标定双麦的 `front` 可让不确定片段停止进入可选声音解释，不识别说话人，也不阻止紧急停止。[步骤与结果](SOURCES.zh.md)。

## 让主模型核对结果

在聊天框输入 `/pulse verify` 查看可用来源。输入 `/pulse verify api 名称` 核对应用回执；若要求有序响应，在末尾加 `ordered`，若还需交叉查看网页则写 `dom ordered`。核验只读，只有你本人能选择是否采用现值。

中断时先看 `[verify:…]` 后面的建议。时钟、顺序、来源撤销、绑定变化、回执冲突、超时、取消和读取不可用有不同处理办法。可让主模型用 `pulse_sense list` 查看最近 60 秒内的 `lastVerificationFailure`（只含分类和阶段），`/pulse stop` 可清空。例：超时只能说明没能核实结果，请先查原操作，不要重复提交。[八类原因与下一步](VERIFY.zh.md)。

让主模型先调用 `pulse_rule` 的 `list` 确认当前工具。`outcomeProbe`、`receiptProbe`、`takeoverProbe` 和 `networkProbe` 只解释明确传入的合成样例，不读取实际文档，也不自动重发。

示例：你可以说“用合成例子解释：目标是 Ready，应用和文件都显示 Ready，但没有收到修改回复。能确认是谁写的吗？”正确结论是现值相符、原操作归属未证明。

## 常见问题

- 看不到命令：核对插件已启用、当前宿主版本兼容、解压目录没有移动，且选择的是包含插件清单的目录。
- 从源码包加载时找不到依赖：在该目录执行 `npm ci --ignore-scripts --no-audit --no-fund`，或改用附带运行依赖的 Windows ZIP。
- 视觉组件不可用：核实当前 DSH 可访问的 Python 环境能执行 `python -I -c "import numpy, cv2"`。
- 切换模式：先执行 `/pulse close`，再打开新面板。不要把预览结果用于未经核实的提交。

[返回首页](README.md) · [使用许可](LICENSE) · [商业授权](COMMERCIAL.md)
