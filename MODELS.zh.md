# Pulse 本地实时采样｜Windows x64 预览版

## 连续任务：本机字段排序和主模型分工

`/pulse flow` 的「协作配对」不需要下方的采样权重。它按当前窗口和控件类型筛选候选，用规范化字段名称的字与相邻字对评估相似度。每个确认项与最多四个未占用候选作成对比较，在当前面板拟合标签偏好。重新选择或撤销都会从当前选择重算。候选位置不是可信度，也不允许直接派发。

用户可以全程手选。要询问主模型时先看实际将发出的标签；每次最多四个未定字段，每项至多五个候选。主模型只回复编号或未确定，不改固定值、步骤、来源关系和执行权限。与流式预读模型、采样进程互相独立。详见[配对操作](GUIDE.zh.md)。

## 先试一条路线

可选 `/pulse model auto adaptive` 或 `/pulse model auto-rgb adaptive`。先用 CPU，每 20 次有效推理去掉头 4 次，连续两组剩余样本的 P90 都达到预算的 60% 才试用 CUDA；无明显收益、不可用或失效时回 CPU。工作集采样峰值达到 1350 MiB 不再切入 CUDA；使用 CUDA 时，连续三次有效推理的 GPU 缓存 ≥224 MiB 或工作集 ≥1350 MiB 则回 CPU。同一窗口最多切换两次，不并跑双进程。`pair` 只允许 CPU。此选项仅适用于本地模型预览；程序解释器按 `profile`、测得的取图与识别耗时调节帧间隔，不加载这些权重。

1. 将 `dsh-pulse-0.3.0-beta.120-windows-x64.zip` 完整解压。在 Windows DSH「插件 → 添加插件」选择含 `package.json` 的 `dsh-pulse` 目录。若已有其他 Pulse 版本，先关闭其面板并停用旧版本。保留解压目录。**只做普通预览可到此为止，不需要 Python。** 若要使用下列可选采样模型，在终端执行 `python -I -B -c "import numpy, torch; print(torch.__version__)"`，确认本机解释器可以加载二者。实测 Python 3.12、NumPy 1.26.4、PyTorch 2.11。可在启动 DSH 前设置 `PULSE_MODEL_PYTHON` 为所需 Python 解释器的绝对路径。
2. 在 DSH 输入 `/pulse models` 查看组件校验结果。其他模式的面板若已打开，先 `/pulse close`。输入 `/pulse model auto`，点“列出窗口”，选择测试窗口，再点“仅预览所选窗口”。模型在首次预览时加载，无需开麦或启用会话模型规划。
3. 查看面板中的本地采样状态或输入 `/pulse stats`。显示模型建议、固定节拍、超时、最近至多 128 次推理往返的 P50/P95、子进程工作集和 PyTorch 保留的 CUDA 内存。建议次数不等于每条都被面板采纳。
4. 直接输入 `/pulse model vision cuda` 可更换模型和设备。切换时先释放原进程和短期记忆，加载期间固定预览。默认用 CPU；显式选 CUDA 但无法启动时回到 CPU。
5. `/pulse model off` 卸载模型并保留固定预览。Esc 与 `/pulse stop` 会暂停当前任务、卸载进程，保留所选的路线；重新点「仅预览所选窗口」可恢复。读控件也会暂停模型采样。切窗或停用会清除旧帧与旧统计。`/pulse close` 关闭整个面板。

如果只有普通预览而没有本地模型，先检查 `/pulse models`。它只校验组件文件；预览启动后再用 `/pulse stats` 确认设备和模型是否生效。缺少依赖时，在单独的 Python 3.12 虚拟环境中安装 NumPy 和适合本机的 [PyTorch](https://pytorch.org/get-started/locally/)，将 `PULSE_MODEL_PYTHON` 指向该环境内的 `python.exe`，再从同一环境启动 DSH。首次加载可需数秒。

## 双路核对（可选）

`/pulse model pair` 仅用 CPU。在同一工作进程的两个线程，让 Sync 与 GRU 分别按同一 4×4 亮度格和时刻更新各自的历史。两者均有足够证据、建议间隔相差不超过 16 毫秒才取较短间隔。分歧、静止、场景切换、负载过高或超时使用固定节拍；连续分歧会重置历史并冷却。`/pulse stats` 可看采用次数、分歧及耗时。仅调整预览，不改变动作权限。未实测性能收益。

## 自动选择

两种模式均需主动选择。冻结后复验和自绘窗口 CPU 对照中，两者命中数都低于固定采样，详见[分批数据](experiments/auto-sampler/README.md)。高精度计时不可用时，模型面板会改用普通计时并提示。

| 命令 | 本机输入 | 允许的节拍来源 |
|---|---|---|
| `/pulse model auto` | 4×4 亮度格、帧时间与耗时 | 固定、Sync、Value |
| `/pulse model auto-rgb` | 48×32 彩色缩略图、帧时间与耗时 | 固定、Sync、Value、Filter |

默认 CPU，末尾可以加 `cuda`。两个自动模式共享第 59 版已校验的模型组件，单进程内预热候选，按帧只选一条路线。亮度格模式不会请求缩略图。`/pulse auto` 是原有的规则采样，和本页的模型命令不同。

局部变化先看 Value，多区域变化或开销上升时优先 Sync。只有缩略图模式在上方条带变化明显时才考虑 Filter。普通切换需要持续证据，超出负载阈值会立即回退；画面静止、突变、估计无效或缺少新证据均保持固定。`/pulse stats` 显示当前路线、原因、各路线建议次数和超时。统计只属于当前预览。

模型不发起输入、操作、联网或语音。`/pulse stop` 会暂停调度，原窗口仍可预览；已独立开启的麦克风应在面板内关闭。`/pulse model off` 清除选择，恢复固定节拍；再次启用需重新输入模型命令。完全关闭用 `/pulse close`。

## 手动选择 13 条路线

| 命令中的名称 | 输入 | 用途 |
|---|---|---|
| `ltc` | 4×4 亮度格 | N09 · LTC 液态时序 |
| `cfc` | 4×4 亮度格 | N09 · CfC 门控时序 |
| `gdn` | 4×4 亮度格 | N10 · GDN 增量记忆 |
| `gru` | 4×4 亮度格 | N11 · GRU 循环时序 |
| `lstm` | 4×4 亮度格 | N11 · LSTM 循环时序 |
| `transformer` | 4×4 亮度格 | N11 · Transformer 因果注意力 |
| `sync` | 4×4 亮度格 | N12 · Sync 分层时序 |
| `gate` | 4×4 亮度格 | N13 · Gate 专家选择 |
| `value` | 4×4 亮度格 | N14 · Value 收益修正 |
| `vision` | 48×32 RGB 缩略图 | N16 · Vision 视觉相位 |
| `world` | 48×32 RGB 缩略图 | N17 · World 状态预测 |
| `filter` | 48×32 RGB 缩略图 | N20 · Filter 神经滤波 |
| `hybrid` | 48×32 RGB 缩略图 | N21 · Hybrid 混合滤波 |

所有路线只调整预览间隔。不读取麦克风、语音、窗口标题或文本；非视觉通道以缺测零值输入。选择视觉路线才将当前预览的低分辨率图送入本机进程，不写到磁盘。只使用已观察前缀，最长 12 个采样点；丢帧、切窗或时间异常后清空。世界模型在这里仅用于估算观察时刻，不推演业务操作。

## 安装、停用与回退

模型组件独立于普通预览。普通预览和工作簿交接不需要 PyTorch。在预览版的程序目录运行：

```powershell
node authoring/runtime/pack.mjs status
node authoring/runtime/pack.mjs install ..\Pulse-models-v1.zip
```

独立分发时用实际 ZIP 路径代替上面的示例。完整安装包已预置匹配组件，命令无需重复执行。关闭面板后，用 `node authoring/runtime/pack.mjs off` 将当前组件移至备用位置，`node authoring/runtime/pack.mjs rollback` 恢复该位置的同一校验版本。程序整体回退需在 DSH 内切回之前的预览包。

安装器和运行器只接受配套版本与摘要；校验出错时，检查组件文件是否来自同一版本。缺 Python、依赖、资源不足或超时可用 `/pulse model gru` 重试，或 `/pulse close` 后输入 `/pulse uniform precise`。不会在后台下载或安装依赖。

推理默认单线程、单个进程、最多 1 个在途样本。每次推理最多等待 40 ms，样本已超过 80 ms 时不使用预测；超时未返回则释放进程。工作集读数超过 1536 MiB 或 PyTorch 保留 CUDA 内存超过 256 MiB 时回退。工作集是逐次测量的软限值，不是操作系统硬隔离；CUDA 另限制分配器占可用设备总量的比例。60 秒无活动帧自动释放。无可靠线索回退至固定 80 ms 或按采集耗时放慢。原生面板持续受 80 ms 平均采样预算及帧序号检查约束。

个人和企业内部办公可按 [Pulse 使用许可](LICENSE) 免费使用插件及其随附且有权许可的原创组件。独立发布的模型包、研究代码、数据及第三方材料另按各自条款使用，见[研究资料与模型](RESEARCH.md)和[来源、归属与许可](https://github.com/ggfgfgf-on/dsh-pulse/blob/research-v0.59/ATTRIBUTION.md)。
