# 中断样例：测试窗控件替换时观测器退出

首轮 `node bench.mjs run main` 已写出 54 个完整观测包。在 trial 54（从 0 编号）同名替换后，`Reader.Describe` 抛出 `InvalidOperationException: Unexpected control or owner`。原判断合并了 PID、密码、可见性、启用状态和类型检查，异常本身无法确定具体触发条件。独立事件显示实例 119 换为 121，关闭时输入计数为 0。

原始 `fixture.jsonl` 与 `observations.jsonl` 保留在本目录，不能作为完整试验或有效样本使用。复现时应运行 README 所列的新目录批次。
