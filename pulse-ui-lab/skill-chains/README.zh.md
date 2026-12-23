# Pulse 16｜把多个只读技能连起来，换版后仍可核对

[打开对照与复盘](../../pulse-hybrid/Pulse_重点表速览_16.html) · [新版 Excel](../../pulse-hybrid/Pulse_实施进度总表_16.xlsx) · [使用说明](../../dsh-pulse/README.md) · [实现](../../dsh-pulse/authoring/chains.js) · [执行器](../../dsh-pulse/authoring/chain-run.js)

**结论。** 同输入下，逐步调用和整链调用都能识别正常状态并在异常时停止。组合把判定阶段从 200 次技能工具调用减少到 120 次。真实 Edge 测试页上，48 次中应通过 12 次、应暂停 36 次，均符合预期。分类结论限于这些受控条件。

## 直接试用

在本目录运行 `node quickstart.mjs`。脚本使用独立 DSH 宿主和临时目录创建子技能，测试并采用两步组合，回放一条“加载中→已就绪”记录，输出 `done replay 2 2` 后释放临时目录。依赖本机 Node 24、已安装的 Pulse 依赖以及 DSH 源码环境的 `DSH_INSTALL_DIR`。未向使用者的真实技能库写入示例。

新 `pulse_chain` 已写入工作区的宿主插件，使用新启动的独立 DSH 宿主验收。当前常驻会话没有该工具；正常重载插件并刷新可用工具后，先 `pulse_chain list`。普通 Edge 页面不会自行产出可信示范。

1. 用户打开受控浏览器的目标页，输入 `/pulse listen dom`。如不知目标身份，主模型先用 `pulse_sense sample` 读取唯一项目的 `key`、`instance`、`role`；这会消耗首次授权。没有稳定实例时停下。
2. 用户重新选择同一来源。`pulse_chain list` 显示一次性 `source` 与场景摘要 `scene`。组合固定场景，不保存本次授权。
3. 用 `pulse_skill` 准备并启用每个子技能。输入为一项规范化读数 `{observation:{key,instance,role,revision,state},memory:{previous},meta:{step,seq,...}}`。首步的 `previous` 为 `null`；当前步请求再看时仅保留本步的短期记忆。
4. 用下面的参数建立组合。每次 `test`、`activate`、`review` 要使用最近返回的标签。`read` 可查定义、适用场景、依赖是否可用、修订历史与统计。3 个合成测试通过并不代表真实业务结果。

```js
const draft = await tools.pulse_chain({action:"draft", id:"item-ready", base:"new",
  description:"核对同一项目从加载到就绪", scene: grant.scene,
  steps:[{id:"locate",rev:1,expect:"loading",afterMs:100},
         {id:"settle",rev:1,expect:"ready"}]})
const test = await tools.pulse_chain({action:"test",id:draft.id,base:draft.tag,rev:draft.head})
if (test.lastCheck.failed === null) {
  const live = await tools.pulse_chain({action:"activate",id:test.id,base:test.tag,rev:test.head})
  const result = await tools.pulse_chain({action:"review",id:live.id,base:live.tag,rev:live.active,
    stream:{source:grant.source,initial:{key,instance,role},limit:4,durationMs:1200}})
  inspect(result)
}
```

这里的 `grant`、`key`、`instance`、`role` 来自当前会话，再次复查要换用新的来源；`locate` 和 `settle` 是[受控样例](support.mjs)里的两个技能名，不是内置命令。每步只有在身份、状态与子技能输出全部相符时才前进。每次等待 20 / 50 / 100 ms，整条链合计最多四次检查。若中止或证据已过期，不能把此前成功的步骤当作最终结果。

## 对照实验

|核对方法|判断正确|异常误放|判定阶段工具调用|
|---|---:|---:|---:|
|仅看最后项目号和状态|60 / 120|60|不适用，离线规则|
|逐步使用相同核对条件|120 / 120|0|200|
|整链复查|120 / 120|0|120|

[配对原始结果](paired.json)包含 12 种情形，每种 10 条。30 条完成读取，90 条正确停止。整链共处理 250 份候选读数，其中部分在进入子技能之前即因身份、版本或完整性不符被拒绝。40% 是这批判定阶段的工具调用降幅，不包含授权、测试与建链，不是模型耗时或网络时延降幅。

[受控浏览器最终记录](edge-discovered.json)使用自建页面和真实 Edge。正常加载、重排各 6 次都能得到同一实例。换实例、重号、项目消失、拒绝、换角色、换版本各 6 次均未交付旧值。复查 P50/P95 为 228 / 242 ms，计时范围仅工具复查窗口。初版[预设身份对照](edge.json)不计入以上分母。

## 独立示范与跨进程恢复

[三进程试验](practice.mjs)将显示状态与独立日志分表，经只读连接核实。第一次退出时故意保留未用的授权；进程重启后必须重新获得授权。5 条有记录支持的示范、1 次重复和 5 类异常分开计数。连续三个相符结果若来自同一会话，仍不推荐。进入第二个会话后才出现候选，主模型显式测试和采用；另一次重启后保留当前版本的 2 次独立记录。跨工作区无组合或提议泄入。[结果](practice.json)。

- `practice` 只接收 `scene,steps,stream`。必须是有可信 `attest` 回调且显式开放 `history` 的应用来源。回调按目标、版本序号重查独立记录。编号须由应用提供且不可复用。普通页面、显式回放、自报布尔值不会累计。
- `records` 查看未绑定的练习统计；`dismiss` 隐藏候选；`forget` 删除该条独立练习。已采用版本保留独立统计，`disable` 后 `remove` 清理组合与版本统计。`rollback` 只切换定义，不能逆转业务操作。
- 记录包含步骤、状态名、场景与会话区分摘要、去重序号、计数、最近 32 次读数耗时、最后一次核验时间和失败原因。不会把观察帧、选中项目号、实例、授权或原始核验事件复制进组合记录。描述、状态名和原有子技能样例会保存，应使用通用描述和合成示例。
- 授权结束、技能或驱动更改、写入阶段超时均不能交付旧值。若统计保存到一半证据已失效，队列在下一次查询前回退本次统计。这是运行时撤销保护，未证明系统突然断电时跨多个存储域的原子性。

## 复核和回退

```powershell
node quickstart.mjs
node paired.mjs
node practice.mjs
node edge.mjs
python -I -B compatibility.py
node release.mjs
```

[原始验收条件](PROTOCOL.zh.md) · [发布清单](release.json) · [第 12–15 版兼容报告](compatibility.json)。插件目录执行 `node --test --test-concurrency=1 --test-reporter=spec test/*.test.js`，118 项通过，未跳过。历史复算仅在临时副本中进行，旧版 49 个文件和前三版六批结果均核对通过。

停用当前读取用 `/pulse stop`。仅回退组合时用 `rollback` 指向曾采用过的版本，依赖也必须仍然可用。需要回退插件源代码时，先核对[发布清单](release.json)和本地后续变更，使用[前版文本快照](before16.json)恢复受影响的旧模块，按正常流程重新加载。恢复旧插件不会清空新建的独立组合存储域。
