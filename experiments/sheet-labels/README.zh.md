# Excel 表单控件 · 隔离复验

该试验只处理自动生成的练习簿。适配器单独注册到临时 DSH 宿主；常驻会话不会出现名为 `sheetdesk` 的新来源。Excel 在后台创建一份 .xlsx，关闭后以只读方式重新打开。所有变化发生在这份练习簿的内存副本中。读取完成后不保存，核对原件摘要并等待该 Excel 实例退出。

## 从完整资料包运行

以下命令面向历史 `Pulse-64` 完整资料包。当前插件只附适配器、夹具和审计源码，不含该资料包的复现入口、原始工作簿或本机采集记录。普通安装请看[安装与升级](../../RELEASES.zh.md)。

只核对已有记录时，在解压出的 `Pulse-64` 目录执行 `python -I -B verify.py`。不需要 Excel、Node.js、DSH 或 npm 依赖。

重新采集需要 Windows x64、桌面版 Excel（本机实测 16.0）、.NET Framework 4 的 x64 编译器、Python 3.12、Node.js 24，以及已构建且带 tool-testkit 的 DSH 0.3.0-rc.2 源码树。若环境中没有 `DSH_INSTALL_DIR`，给实测命令添加 `--cli "该源码树的 apps/cli 目录"`。已有 Excel 进程时本试验直接退出，请等 Excel 工作完成后再运行。

```powershell
python -I -B replicate/repeat-sheet.py --locate narrow "核对 a1"
python -I -B replicate/repeat-sheet.py --locate behind "核对 a1"
python -I -B replicate/repeat-sheet.py --locate duplicate "核对 a1"
python -I -B replicate/repeat-sheet.py --out sheet-01
python -I -B replicate/repeat-sheet.py --check sheet-01
```

前三次分别应为 `abstain/missing`、`candidate`、`abstain/ambiguous`。`--out` 运行全部 20 组并写入新目录，换名后可重复采集。`--check` 仅用 Python 重算本次记录。单项查询也可用 `plain`、`move`、`hidden`、`disabled`、`hidden-cover`、`touch`、`outside`、`center` 或 `swarm`。不接受外部文件、脚本或宏。

单项查询 `--locate` 使用 `planLive`。重名、遮挡等条件明确时直接放弃；给出候选前必须完成两次一致读取。第 63 版历史对照中，390 毫秒窗口 8 次有 4 次在第五读被取消。preview.14 调整普通结构采样的发起时机；可用 `python -I -B replicate/repeat-sheet.py --windows` 在同一版本的新工作簿中直接复测普通窗口、事件观察和停止。完整时序依赖实际负载。

## 结果怎么读

`Pulse_review` 的标签为“核对 Ａ１”，可用“核对 a1”查询。`Pulse_next` 的标签为“下一项”。候选框是工作表左上角起算、宽 900 点高 600 点的约定区域内的千分位。只用于核对文档几何，不能作为屏幕坐标。没有核实屏幕滚动、缩放、窗口、其他进程遮挡或自绘对象的实际像素。

几何来源只支持未旋转的矩形和普通窗体按钮。任何更高且可见的对象与目标有正面积交叠时，保守地排除该按钮。标题只在有文字权限且通过几何筛选后读取，随后重新核对工作簿代次、修订与图层。重复可见标题即使给出键也放弃。窗体按钮超过 32 个时拒绝从不完整列表作判断。

## 接口和证据

[只读适配器](reader.mjs)提供 `sheetReader({name,document,area,open})`。受信宿主用 `registerReader` 绑定单份文档，`open` 仅提供 `binding`、`inspect` 和 `captions`。代次必须在文件重开后改变；修订必须在内容、层级或位置变化后递增。标题读取只接收已筛选的对象号。试验夹具负责安排受控变化，不接受用户输入的编辑命令。

[联测入口](exercise.mjs)通过独立宿主的 `/pulse listen api sheetdesk text` 和 `pulse_sense` 执行 `sample`、`planLive`，并检查停止、注销及旧授权重用。建议的训练和保留样例为固定测试输入，不能作为真实任务学习证据。测量没有执行候选建议。[Excel 夹具](SheetDesk.cs) · [审计](audit.py) · [十组错误副本](audit-controls.py)。
