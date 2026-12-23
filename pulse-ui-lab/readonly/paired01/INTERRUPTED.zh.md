# 中断样例：非有限 UIA 矩形

本批采集结束后，严格 JSON 解析在 trial 119（从 0 编号）的跨版本帧遇到 `top: Infinity`。该帧已判为 `incomplete`，但非标准数字使整个文件无法按 JSONL 复算，未产生正式摘要。

日志与 manifest 保留用于问题复核，不计入统计。修复后将无效矩形表示为 `boundsValid=false`，对应 UIA 决策为 `incomplete`；正式重跑数据独立写入 `paired02/`。
