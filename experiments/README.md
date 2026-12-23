# 仓库里有哪些模型和实验？

这里可以复算两套小型参数和一份自绘画面的数值记录。它们用于观察时机和读回，不负责确认操作成功。

在项目根目录使用 Node.js 22 或以上运行，不启动桌面、Office、模型 API 或音频设备：

```sh
node experiments/reproduce.mjs
```

需要结构化结果时加 `--json`。重建的两套参数与打包值逐项比对；任何一项不符都会以非零状态结束。指纹标识本次输出，不承诺浮点结果跨平台逐字节相同。

| 材料 | 来源与用途 |
|---|---|
| [预读参数](../sensor-model.json) | [合成分片与训练](../test/train-sensor.js)；标准与偏移输入各 2,000 条，比较不开启、提前、规则和参数策略。 |
| [采样参数](../servo-model.json) | [合成时序与训练](../test/run-servo.js)；标准、偏移、无前兆三种条件各 96 段。 |
| [自绘事件夹具](../results/canvas-v3/events.json) | [判分程序](../visual/score.js)复核位置、运动和安全停止。只提供生成的数值记录。 |
| [历史等待建议](../authoring/policy-fit.json)、[场景条件](../authoring/context-policy.json) | 自绘实验导出的策略表；当前命令不重新训练这两张表。 |
| [回归测试](../test/verification.test.js) | 合成受信适配器，验证回执、版本、时效和中断；运行方式见[首页](../README.md)。 |

本目录和普通程序不含历史研究档案，也不内置 `dual1.f32`、`dual2.f32`、`clock.f32`、`voice-head.npz`。公开测试针对本仓库版本；研究版能力不能据此推断。

个人非商业使用和商业授权使用共用同一公开安装包。另有[研究分支及数据卷](../RESEARCH.md)供独立查阅与复现。许可范围见[商业授权](../COMMERCIAL.md)和[协议](../LICENSE)。
