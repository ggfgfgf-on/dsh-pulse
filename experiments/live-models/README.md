# 实时模型试验｜第 59 版本地开发候选

第 59 版的原始校验脚本与输入快照见上版研究包。当前分支的宿主联测、打包脚本随开发版更新；第 60 版的新增实验见[自动采样复测](../auto-sampler/README.md)。

[使用方法与依赖](../../MODELS.zh.md) · [锁定判据](PROTOCOL.zh.md)。所有输入都由测试脚本生成。运行窗口测试时只绑定本程序新建的 Windows 子窗口。

## 从源码复核

开发树已安装锁文件中的依赖时，使用以下命令。下面的模型包路径表示从程序目录指向同级的配套压缩包，可替换为实际路径。安装候选已有组件，可直接将参数换为 `.pulse-models/Pulse-models-v1.zip`。

```powershell
node --test --test-concurrency=1 test/model-clock.test.js
node experiments/live-models/smoke.mjs ../Pulse-models-v1.zip gru cpu
node experiments/live-models/panel.mjs bundled smoke cpu
node experiments/live-models/panel.mjs bundled all cuda
python -I -B experiments/live-models/paired.py ../Pulse-models-v1.zip
```

`bundled` 读取程序目录下已安装的模型包。显式 `cuda` 的正式设备试验要求实际使用 CUDA；普通用户模式若启动失败可降至 CPU。窗口测试不安装 DSH，使用真实命令处理器和自绘 WinForms 面板。真值轨迹不发给采样进程。早期 `panel-*` 记录只计进程输出，正式 `accepted-*` 逐条核对应用端回传的帧号、间隔和是否为模型结果。

在完整开发研究包运行 `python -I -B experiments/live-models/audit.py` 独立复算记录，不需要 PyTorch 或 Office。原离线参照需完整的同级研究树，或 `python -I -B experiments/live-models/parity.py ../Pulse-models-v1.zip --root <研究树根目录>`。比较 13 条路线的增量决策和原始离线决策，不向新模型输入未来帧。面板实时输入限定为已授权的预览帧。

## 解释成绩

48 条合成序列各 13 次等预算采样，固定对照每组按 0 至 63 刻等距取整。检测延迟只统计命中的事件；综合代价将漏掉事件按 300 ms 计。每个模型都跑同一套 168 个事件。此对照检查模型决策，不代表实际面板的端到端命中率。CPU 和 CUDA 每条路线的面板试验各持续 5 秒和 7.2 秒，不能用建议总数作硬件排名。往返时延自宿主发起推理到回包，含进程通信，不含采集和绘制。

`build-pack.py <研究树根目录> <新 ZIP 文件>` 对照 [54 项冻结清单](../research/models.lock.json) 重建模型组件。`pack-windows.py` 供开发工作区使用，须有此前生成的模型组件、npm 离线缓存和空的开发候选输出路径。研究数据和模型遵守对应的版权、署名及使用条件。
