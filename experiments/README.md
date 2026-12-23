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

## 核对远端顺序

从项目根目录运行下面的示范。需要包内运行依赖，用源码时先按[安装说明](../README.md)还原依赖。演练只在内存构造数据，不联网、不打开窗口或操作应用。

```sh
node experiments/ordered.mjs
```

`current` 三次响应齐全；`old` 返回首次读数时的标识；`restart` 中途换服务代次；`unsupported` 未提供顺序检查能力。最后一项必须在读取前拒绝。每行 `OK` 表示断言符合预期，不代表执行过真实业务。真实跨进程试验见[研究分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/pulse-ui-lab/causal-reads)。

## 同一外观和两个录音方向

在插件目录执行 `node experiments/sources.mjs`。无需真实窗口或录音。第一次记录匹配，第二次外观未变但实例代次增加，观察应终止。双声道模拟分别给出前向、侧向和复制单声道，均不确认说话人或触发动作。参见[适用范围](../SOURCES.zh.md)。
