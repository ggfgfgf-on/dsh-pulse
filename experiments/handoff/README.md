# 三表交接：本地开发验收

[差异计划](../../authoring/handoff.js) 只按业务键比较；[单步账本](../../authoring/handoff-ledger.js) 是供受信宿主适配器调用的内部模块，没有增加模型工具或授权。建议 Node.js 24（需要内置 `node:sqlite`）。脚本不操作个人窗口、不读取用户文件。

## 适配器契约

- `planHandoff({left,right,target})` 和 `inspectHandoff(tables)`：每张表 `{binding:{instance,version,context},revision,rows:[{key,instance,value}]}`，表绑定三元组互异，`revision` 为非负安全整数。每表 1–256 行，三表键集相同，键唯一且同键行实例相同。标识为 1–80 位 ASCII 字母、数字、`_.:-`，不接受临时 `local:` 键或实例。`value` 为最多 160 个 UTF-16 单元的无控制字符文本。后者返回排序后的独立副本。
- 先比较左右来源：相同则不改目标，计入 `matched`；不同但目标已与右表一致则计入 `already`；其余按键升序返回 `changes:[{key,instance,before,wanted}]`。其中 `before` 来自目标，`wanted` 来自右表。计划含明文，仅限本地复核，不写日志。
- `new HandoffLedger(dbPath,{timeoutMs:30000})` 用独立的持久 SQLite 文件。由宿主传入可信且稳定的 `scope`（工作区命名空间）、`operation`（业务号，禁止用重试执行号替换）、`owner`（非负持有代次）。同一操作始终使用开始前的 `tables` 快照，不传已变更的表当初始表。每批最多 32 个差异步骤。
- `await ledger.run({scope,operation,owner,tables,adapter,approve,signal})` 最多派发一个步骤。`approve(intent,{signal})` 由可信宿主执行，必须本人在看明文后新鲜确认并返回布尔值 `true`；不能直接采信模型输入。没有 `approve` 时只对账或返回 `ready`。
- `intent={scope,operation,owner,step,attempt,binding,revision,key,instance,before,wanted}`，`step` 仅数差异行，`step`、`attempt` 都从 1 开始。`binding` 来自目标表，`revision` 为该步写入前目标版本。
- `adapter.read({signal})` 从现场读取完整 `{owner,tables}`。允许行重排；每步成功后只有目标指定格变化，目标版本恰好加一。已跳过的格、其余目标格、两份来源及版本同样要稳定。
- `adapter.dispatch(intent,{signal})` **必须在应用端做条件写入与持久去重**，原子检查持有代次、权限、绑定、步骤、原值与版本并写入独立流水。回复不作为证明。控制器只能拦截后续派发，不能撤回已经交给应用的请求。
- `adapter.resolve({scope,operation,step,attempt,challenge,signal})` 按业务流水查询，回执必须恰好是 `{...intent,challenge,state:"applied",changes:1,observed:intent.wanted,afterRevision:intent.revision+1}`。明确拒绝则用 `state:"refused",changes:0,observed:intent.before,afterRevision:intent.revision`。未知或在途返回 `null`。每轮重新验证已结算前缀，必须能查询历史步骤，不能以现值合成回执。
- 结果只返回 `{status,reason,completed,total,dispatched}`，`dispatched` 仅指本轮已调用派发。`advanced` 表示一项核实、后续仍需单项确认；`done` 表示全部差异已核对或无差异；`pending` 只查原流水，不能依据未决重发；`refused` 是应用明确拒绝。`blocked` / `stopped` 停止交接，不能据此判断旧操作成败。
- 只有明确拒绝才可能再次请求确认；退避 250 ms，每步最多两次，整批从首笔意图起最多 120 秒内允许新派发。`ledger.stop({scope,operation})` 设置持久停止标记，此后仅可结算未决，不会推进下一步；`ledger.close()` 关闭账本。取消只对本地生效，跨设备抢占必须由应用端变更 owner，不能用本机退出证明对端停写。

## 复测

```sh
node --test --test-concurrency=1 test/handoff*.test.js
node experiments/handoff/run.mjs
```

`run.mjs` 使用两份独立临时 SQLite 数据库。应用端按步骤和尝试号去重，将写入和流水放在同一事务内，实际结算前再次检查持有代次。四行夹具中左、右、目标表顺序不同，A 两来源相等、C 目标已达标，只有 B、D 进入交接。测试的确认回调是脚本输入，绝不是用户授权。

分别在两步的应用接受前、排队后、已提交及排队后接管时终止专用子进程。主进程重开独立账本，要求每次恢复均不调用确认或派发。缺凭据和持有代次不符继续未决。另测延迟回执、首份错误回执、断连和改口；输出中 `fullTransfers` 不含预期中止。总账只保存摘要和计数，独立模拟应用中的原始测试表与流水随临时目录清理。

本实验不接入用户文件、桌面、麦克风或网络，不构成第三方软件原生业务回执、跨设备停写、事务一致性或生产安全六项全部达标的证据。记录见工作区 `results/handoff-dev/validation.json`，不在发行包内。
