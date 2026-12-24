# 第 60 版｜可选实时自动采样

`/pulse model auto` 使用 4×4 亮度格；`/pulse model auto-rgb` 允许本机 48×32 彩色缩略图。默认不开启。两者只改变下一次采样间隔。使用和退出见[模型说明](../../MODELS.zh.md)。选择与计分见[预设条件](PROTOCOL.zh.md)，修复记录见[试跑说明](PILOT.zh.md)。

| 阶段 | 固定 | Sync | Value | Filter | auto | auto-rgb |
|---|---:|---:|---:|---:|---:|---:|
| 60001–60096，修复后重跑 | 184/367 | 212/367 | 206/367 | 196/367 | 219/367 | 194/367 |
| 60201–60296，冻结后复验 | 226/374 | 220/374 | 219/374 | 202/374 | 208/374 | 207/374 |
| 首轮自绘窗口 CPU | 44/87 | — | — | — | 44/87 | 49/87 |
| 候选自绘窗口 CPU | 46/87 | — | — | — | 41/87 | 40/87 |

两批合成试验每策略各读 1,248 次。第二批亮度格相对固定新增 67 次命中、丢失 85 次；缩略图新增 63、丢失 82。按四类分层、种子配对重采样 4,000 次，命中率差的描述性 95% 区间分别为 −10.88 至 +1.06、−11.36 至 +1.05 个百分点。只描述这套生成器，不能外推为通用收益。

自绘窗口每次 7.2 秒，按实际重绘时刻核对共同可评分的事件，比较时间相同，帧数不同。候选 CPU 各采集 363、342、342 帧；自动模式实际改变间隔 204、194 次。命中事件的 P95 降低，但计入每次漏检 300 ms 的平均代价为 158.815、174.394、176.852 ms。CUDA 各一例，仅确认能运行。两个阶段分别列出，不混合计数。

## 复验

从研究包的 `dsh-pulse-github` 目录执行，归档复算仅需 Python 3.12 标准库。程序包按安装需要精简，不内置历史轨迹。

```powershell
python -I -B experiments/auto-sampler/audit.py
```

在 Windows x64，用 Node 24、Python 3.12、NumPy、PyTorch 及对应组件重跑。下列命令不覆盖归档；在完整程序目录执行时，将 `$pack` 替换为 `.pulse-models/Pulse-models-v1.zip`。自绘窗口试验只读测试程序自建窗口。

```powershell
$pack = '../distribution/Pulse-models-v1.zip'
python -I -B experiments/auto-sampler/policy-check.py
python -I -B experiments/auto-sampler/bad-estimate.py
python -I -B experiments/auto-sampler/paired.py $pack
python -I -B experiments/auto-sampler/paired.py $pack --confirm
node --no-warnings experiments/auto-sampler/windows.mjs $pack smoke
node --no-warnings experiments/auto-sampler/windows.mjs $pack all
node experiments/auto-sampler/timer-check.mjs
```

`smoke` 仅执行三组 CPU，`all` 还需 CUDA。完整记录只可在空白证据目录以 `--record`（合成）或 `record` / `final`（面板）独占生成。面板时间受机器和调度影响。`audit.py` 逐次核对轨迹、节拍与事件，拒绝 30 个损坏样例；前缀一致性由生成端断言，归档仅记次数。
