# Pulse Motor Memory 0.1 · 本地程序性记忆

Python 3.10+ 标准库。原型只支持按 ID 核对和预填模拟表单的 note 或 label，不连接真实应用、主模型或插件。技能与练习记录存在当前目录的 skills.sqlite，可通过 --db 指定路径。示例库 cli-demo/skills.sqlite 当前为修订 3。演示每次新建内存表单，保留的是操作方法，不是表单数据。

在本目录用一个全新数据库按顺序试用：

```powershell
python motor.py create prefill
python motor.py demo prefill --check-only
python motor.py demo prefill --confirm-demo
python motor.py edit prefill --expected 1 --mode check
python motor.py demo prefill --confirm-demo
python motor.py rollback prefill --expected 2 --source 1
python motor.py show prefill
python motor.py history prefill
python motor.py stats prefill
python -B -m unittest discover -v
```

修订号全库自增；已有库先 show 再传 --expected，旧写入请求会被拒绝。edit 可修改 --name、--field、--mode 和 --wait-ms。disable、enable 与 delete 同样要求当前修订号；删除会一并移除该技能的修订和练习记录。回退只恢复内容，不撤销业务动作，也不重新开启禁用技能。

按唯一 ID 定位，复查对象、原值与技能版本，已匹配跳过，写入需本次确认，丢失回执先回读。stats 依次为修订号、临时核对标记、结果、次数、写入次数。数据库不记本次表单值。未实现自动学习、任意多步骤组合或实际桌面控制。

## 0.2 · 可中断的技能连招

`combo.py` 使用独立的 mm_version / mm_log 两张表，可以在同一 SQLite 数据库中组合 0.1 的已启用技能。也可以只使用内置的受限 `fill:note`、`fill:label`、`check:note`、`check:label` 步骤。最多 8 步，同一字段不重复定义写入。

下面命令使用一个新库，所有执行都只对内存里的模拟表单：

```powershell
python -B motor.py create prefill --db chain.sqlite --field note --mode fill
python -B combo.py save workflow @prefill fill:label --db chain.sqlite
python -B combo.py demo workflow --db chain.sqlite --preview
python -B combo.py demo workflow --db chain.sqlite --confirm-demo
python -B combo.py demo workflow --db chain.sqlite --confirm-demo --lose-ack
python -B combo.py stats workflow --db chain.sqlite
python -B combo.py history workflow --db chain.sqlite
python -B combo.py save workflow check:note fill:label --db chain.sqlite --expected 1
python -B combo.py rollback workflow --db chain.sqlite --expected 2 --source 1
python -B -m unittest discover -v
```

执行重启不是简单从步骤号跳转，而是重新检查目标当前内容，已满足的步骤标记为 skipped。模拟写入回执丢失时通过字段回读确认，失败不盲目重放；中途停止后重跑只补足尚未满足的步骤。版本变化、禁用、删除、同名记录、行被替换、前一步被外部修改时都会阻止下一步。持久化统计只存版本、结果类别、检查数、写入数和耗时，不写入表单值、目标 ID、图像或许可。

复核结果：0.1 与 0.2 合计 34 个测试（包含 12 个连招测试）通过。所有测试都使用隔离的模拟表单与临时数据库，不是独立桌面应用实测；真实人机交互、自动提取熟练动作、跨版本策略迁移、熟练度自动评分、反事实优化与 JEPA 集成均未实现。

## 0.3 · 从重复示范提出草稿

在本目录使用新文件：

```powershell
python -B demo_traces.py sample.jsonl
python -B drafts.py import sample.jsonl --db example.sqlite
python -B drafts.py list --db example.sqlite
python -B -m unittest discover
```

两批模拟操作核对 note 后填写 label，共 4 次，含一次丢回执回读成功和一次值冲突。相同动作、字段和顺序至少 3 条不同成功记录且跨 2 个会话才提出；失败和中断只计尝试，预览忽略。同一 run 重复导入不累计。用 `python -B drafts.py dismiss 摘要值 --db example.sqlite` 忽略。每行只接受 run、session（UUID4）、outcome、steps；步骤只含 mode、field、布尔 readback。标识符以摘要入库，不保存业务值。

仅用于可信的离线示范；不监听桌面、不认证外部回执、不判断业务语义、不注册或执行草稿。旧汇总日志没有逐步证据，不能倒推示范。

## 0.4 · 写前意图与崩溃对账（独立账本实验）

`ledger.py` 先把 `prepared` 改为 `dispatching` 并提交，再在 SQLite 写事务之外调用测试回调。显式返回 `ack` 或 `lost` 都进入 `awaiting_verify`；普通异常、无效返回或核验为 `unknown` 才进入 `uncertain`。进程突然退出时可能停在 `dispatching`，即使操作已经生效。未决动作不能直接再次派发。只有所有计划步骤的最新尝试都核验为 `verified`，整次执行才能结束。

在本目录用 `python -B -m unittest test_ledger -v` 复核。12 项账本测试中，一项覆盖六个子进程退出点，模拟动作使用独立 SQLite 库。只有 `set_value` 经核对为 `not_applied` 后可显式创建重试；同一尝试只能派生一个后继，但没有整条重试链的次数上限。账本本身不验证人工授权，也不阻止另起执行 ID 重复业务动作。当前接入决定见[工作交接](HANDOFF.md)。

**0.4 是独立状态机实验。** 基础 `Ledger.reconcile()` 接受调用方提供的结论和 `worker_exited`。0.2 的 `combo.execute()` 仍在写事务内更新内存表单，不可直接换成 UIA。下面的联测复用连招定义与校验，另走受限执行入口。

## 0.5 · 连招与意图账本联合故障实验

在本目录运行 `python -B -m unittest -v test_rehearsal`，或在工作区根目录运行 `python -B -m unittest discover -s pulse-motor-memory`。联测用临时目录创建技能与账本库、独立的模拟应用库；只给模拟应用提供合成记录。

[联合执行器](rehearsal.py) 按稳定业务操作 ID 复用同一执行，绑定连招与子技能版本、任务代次、业务记录、控件身份、初值与参数摘要。一次确认只对当前计划、进度和进程有效。停止会递增代次，旧计划不能再派发；已派发步骤单独对账。技能库不保存本次确认或表单明文，摘要也不等于匿名。

[模拟应用](sim_form.py) 用 SQLite 触发器独立记录实际字段写入，写入与应用回执在同一事务提交。控制器先提交派发意图并释放账本写锁，再调用应用；应用写入前复核目标、旧值、前置回执和代次。`Rehearsal.reconcile()` 只核对，不重放；`dispatching` 需先确认旧进程已退出。

|观察到的情况|处理方式|
|---|---|
|调用回复丢失，但应用回执、写入事件、目标和终值相符|确认该步，不再写一次。|
|进程退出但无业务证据，或仅字段值相符|保持 `uncertain`，暂停后续步骤；同一记录换操作 ID 也会受阻。|
|应用明确拒绝且无写入，旧值未变|只有 `set_value` 可在重新确认后显式重试。重试前复核拒绝回执。|

同一操作跨步骤共享最多 2 次重试。重试须在首次绑定后 60 秒内派发，距最近一次派发至少 250、500 ms。测试用模拟时钟检查边界，并启动另一个 Python 进程检查次数不会重置。

[19 项联测](test_rehearsal.py) 包括两步各六个硬退出点。回执摘要用于关联，不能认证可任意改写数据库的来源。尚未验证异步应用、真实 UIA、人工确认或主模型端到端行为。
