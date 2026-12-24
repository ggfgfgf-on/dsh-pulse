# 第 62 版 · 现场工作与验收边界

[白皮书](../../pulse-hybrid/REALTIME_AUTOMATION_PLAN_62.zh.md) · [Windows 包](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.12) · [可离线复算资料](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/research-v0.66) · [对应程序及复验步骤](https://github.com/ggfgfgf-on/dsh-pulse/blob/ecabbed215ef6a9e7b76afe456d974038263f645/experiments/field/README.md)

在交接窗口打开[五列原表](original.xlsx)与[五列新表](new.xlsx)；只有 K2 与 K4 的内容不同。这两份独立生成的练习工作簿不含用户数据。

| 证据 | 说明 |
|---|---|
| [delivery.json](delivery.json) | 五列重排、附加列保护及移动前后各 12 次 UI 取消 |
| [clock.json](clock.json) | 60 次响应和五类异常，未认证第二台设备 |
| [edge.json](edge.json) | 受控 Edge 十类场景轮换，Playwright 角色定位对照 |
| [generalization.json](generalization.json) | 2 / 3 行训练、4 行验证、5 行新订单两步结果 |
| [page.json](page.json) | 512 个浏览器渲染帧，各策略 104 次读回 |
| [scene.json](scene.json) | 720 帧，4 次长遮挡和重复图标冲突 |
| [soak-snapshot.json](soak-snapshot.json) | 归档截止时的累计计数，不代表已到达更长检查点 |
| [turn.json](turn.json) | 13 个本地转写事件分支，不含实麦 |
| [validation.json](validation.json) | 三套回归、组件验证、真实宿主与隔离回退 |

完整研究包提供测试代码、源码快照、151 张工作表和可加载新日志的离线页面。现场条件未满足的项目不得由短时记录或脚本测试替代。
