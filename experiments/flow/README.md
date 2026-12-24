# 受控整任务验证：动态网页、两份工作簿与一份交接单

这是开发树内的可复现实验。网页、两个 Excel 工作簿、Word 交接单和控制器均为夹具新建。脚本没有读取现有文档或接收任意目标地址的入口。命令行样例都从仓库根目录执行。

## 如何检查结果

```powershell
python -I -B experiments/flow/audit.py
node experiments/flow/replay.mjs
node --test --test-concurrency=1 test/flow-review.test.js test/handoff*.test.js
```

第一条从 `results/flow-dev/` 独立复算已保存记录，只需 Python 3.10+。实验记录保留在开发树和研究资料中，不随 npm 包分发。第二条用亮度网格和明确的转写文本检查同一时刻的改口和确认；不会采集或生成音频。第三条检查复核与持久交接模块，需 Node 24 和已按锁文件安装的依赖。

## 重跑真实应用夹具

Windows x64、Edge、Office Excel 和 Word、.NET Framework 4.x 编译器、Python 3.12、Node 24。Excel 和 Word 运行时不接管实例。准备好后执行：

```powershell
node --no-warnings experiments/flow/run.mjs --isolated-office 0
python -I -B experiments/flow/collect.py --isolated-office
```

第一条只跑一次，最后一个参数为 0–5 的起始行旋转量。第二条重新采集 0、1、3、5 四个样本并显示各次结果，不覆盖原始数据。仅在新的空结果目录中可用 `--record` 创建记录。程序在独立临时目录编译并启动专用 Office 进程和浏览器；每项由测试脚本模拟单独确认。默认不安装宿主插件，也不触及用户的已有浏览器或 Office 会话。

先从 Excel 向 Word 写一项。动态网页在确认时重排，仍要按记录键和实例写正确的 Excel 行。第一项存盘后改口，旧任务必须停止；新版本重新建计划，已写的正确项跳过。随后比对两个工作簿，只将仍未相符的两项转填 Word。第一次差异写入后强行终止专用 Node 控制进程，重建控制器，在缺少回执时停住，待原流水可查后只对账。每次写入由 Office 保存、关闭、复开，并用另一实现读取 OOXML 比对三份表格的全部 90 个值。

## 结果与限制

- 四次整流程均到达预期结果，24 次保存重开、2,136 次非目标格比对；16 个异常场景零写入。4 次控制器强制退出后，缺少回执均保留未决，恢复查证时没有再次派发。
- 四个相位共 40 组转写回放。仅稳定画面且测试确认有效的 4 组通过。转写“确认”本身不能批准。
- 4 次整流程用时范围 10.84–13.12 秒，含进程启动及关闭。记录 CPU 时间及常驻集峰值只属于主 Node 进程。样本量不足以推断生产分位数。
- Office 试验账本在保存并复开后记录见证，不能代表 Office 自带业务流水。强制退出点在见证形成之后；磁盘保存与见证不是原子事务。没有测试操作系统断电、真实外部服务、麦克风、真人打断或物理双机。独立 SQLite 应用的 8 个退出点单独见[交接试验](../handoff/README.md)。

[预设判据](PROTOCOL.zh.md) · [接线与不完整批次](PILOT.zh.md) · [实验入口](run.mjs) · [独立审计](audit.py) · [复核控制](../../authoring/flow.js)
