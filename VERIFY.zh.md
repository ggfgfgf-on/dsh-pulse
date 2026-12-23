# 核对上一次操作

核验只读。它不会点击、写入、补发请求，也不会把人工选择当作执行许可。输入 `/pulse verify` 查看当前环境已注册的来源。有受控浏览器接口时，不注册应用适配器也能核对带标识的网页。

## 只看当前网页

在 DSH 的受控浏览器打开你准备检查的页面。例：目标是 `<button data-pulse-id="task1" data-pulse-instance="batch7" data-pulse-state="Ready">…</button>`，输入：

```text
/pulse verify dom task1 batch7 button Ready
```

四个参数依次为记录键、对象实例、角色、预期状态。键和实例由应用给出，角色取 `role` 或标签名，状态须有 `data-pulse-state`。只填短标识，不要输入文档内容。仅检查可见元素，元素中心点被其他对象遮挡、出现多个匹配、实例换代、页面变更、截断或读取失效都会停止核验。两次网页读数相同只能说明当前值，不能证明是谁操作的。普通网页没有这些标识时，不按相似文案猜测。

## 对照业务记录

支持该能力的宿主适配器会在 `/pulse verify` 中列出。假设名称为 `orders`：

- `/pulse verify api orders`：读取这次操作的当前记录，按操作号查独立业务回执，再复读。
- `/pulse verify api orders dom`：同时核对受控网页和应用记录。需要已打开目标网页，并由适配器指定网页来源。没有配置网页来源时，可去掉 `dom` 只核对应用。
- `/pulse verify api orders ordered`：要求远端顺序证据。若来源不支持，停止核验，不读取记录或查询回执。与网页交叉核对时写 `api orders dom ordered`。
- `/pulse stop`：撤销当前核验和待处理选择。不能撤销已经交给其他程序的写入。

只有操作、持有代次、对象、前后状态、变动次数及版本相符才报告已生效。明确拒绝、处理中、没有结果分别报告。会话和来源一旦失效，重新核对。时效按最早证据计算，达到 350 ms 不再采用；全程最多 2.5 秒。

如果没有归属证明、适配器已确认不会再有旧写入，且普通赋值已达到目标，才会显示一次性选择。30 秒内照提示输入 `/pulse verify adopt 选择码` 复读并采用现状，或者 `/pulse verify decline 选择码` 放弃。采用后可在 60 秒内用同一条核验命令比对一次基准，只在本会话内存保留摘要，不保存原值。原操作仍未获证明。旧选择不可重用，输错选择码不会撤销另一份仍有效的选择；累加业务不能靠采纳现值确认。

## 给应用适配器开发者

仅由受信的宿主代码使用 `ctx.get("pulseObservations").registerReader({name, verification:true, open})`。模型、页面和用户输入不能自行提供回执。以下为接口约定，Pulse 没有与特定商业软件绑定。

- `open({agent,workspace,purpose,signal})` 在 `purpose === "verify"` 时，从应用本身选取当前会话内的待核操作，返回 `{binding, verification, read, resolveOperation}`。每次核验重新绑定；不得把历史缓存当作当前读数。
- `binding` 是 `{instance,version,context}`。`verification` 包括下例中的 `intent` 字段和时钟类型。记录键、角色、实例、状态与操作号只用 1–80 位字母、数字、下划线、点、冒号或短横线，记录键不能以 `local:` 开头。不要让这些标识包含私人数据。
- `read({text:false,signal})` 从现场取得 `{binding,owner,revision,items:[{key,instance,role,state}],truncated:false}`。`resolveOperation({challenge,signal})` 必须从独立业务流水读取对应记录，原样回送本次查询的随机标识，不可用当前显示值合成成功回执。两者都要遵守取消信号。

```js
const intent = {
  operation:"op17", target:{key:"task1",instance:"batch7",role:"button"},
  kind:"set", before:"Draft", wanted:"Ready", initialRevision:6, epoch:2
}
const verification = {...intent, clock:"local", origin:"https://example.invalid"}
// resolveOperation 的单次返回结构示例；binding 和 challenge 来自本次绑定与查询。
const receipt = {...intent, binding, challenge, owner:2, revision:7,
  observed:"Ready", changes:1, state:"applied"}
```

`kind` 为 `set` 或 `increment`。支持单次、单记录、版本每次变更加一的操作。`epoch` 是意图原持有代次，`owner` 是业务端**当前**持有代次。`applied` 须为一次变化，`refused` 须为零次且原内容和版本都不变。`pending`、`unknown`、`settled` 的 `changes` 填 `null`；`settled` 仅限业务端已确认没有在途修改、但缺少能归属到原操作的回执。无法确认时返回 `unknown`。

远端使用 `clock:"remote"`，应用读数和独立回执都须带 `clock:{sentMs,receivedMs,remoteMs,sampleMs}`。前两项是宿主在**本次**请求内用 `performance.now()` 取得的单调毫秒时刻；后两项是同一远端时钟内的应答和采样时刻。往返不确定性上限 80 ms；同轮三次应答须存在共同的时钟偏移区间。此检查限制可用年龄，不验证适配器本身的真实性。

启用 `dom` 交叉核对时，`origin` 必须是预先配置的完整 HTTP(S) 来源。网页根元素 `data-pulse-source`、`data-pulse-version`、`data-pulse-context` 分别对应 `binding.instance`、`version`、`context`，`data-pulse-revision` 与当前记录修订号一致。需显式提供记录键、实例及状态。应用和页面即使相符也不能代替业务流水。

## 可选：核对远端响应顺序

当适配器能从同一可信服务取得连续的回答时，在 `verification` 中同时声明 `clock:"remote"` 和 `streamId`。这个短标识由服务在进程启动或时间域重建时更新，不能填固定的主机地址。普通命令会自动采用此检查；需要禁止降级时，在命令最后加 `ordered`。

1. 应用的两次 `read` 和中间的 `resolveOperation` 各收到不同的 `challenge`。服务必须在这次请求期间重新读取，并在三次响应的顶层分别返回 `evidence:{streamId,sequence,challenge}`。回执原有顶层 `challenge` 也必须保留。
2. `sequence` 是服务为本时间域产生的严格递增、安全非负整数。三次响应不得复用，序号允许跳跃。采样必须发生在本次请求发出后，且不得早于上一份应答；三次时钟仍须共同满足原有校准区间、80 ms 往返上限和 350 ms 证据时效。
3. 选择采用当前值、或之后一次比对基准时，也必须在同一来源代次内使用更新的序号。服务重启、换持有者或工作区变化时请从头核对。超时或断连不表示原操作失败，核验不会补发。

旧适配器未声明 `streamId` 时沿用原检查，不提供这层顺序保证。不能只在客户端给旧记录重新编号。该约定不验证服务真实性，也不授予写入权。

## 可选：本地只读窗口

适配器在 `open` 的返回值中可额外提供 `openReadWindow({signal})`，仅用于 `clock:"local"` 核验。适用于能稳定读取同一记录且能检查来源是否在期间变化的适配器。原有 `read` 仍须实现；未提供这个接口时或使用远端时钟时仍逐次调用原路径。它不是用户侧的文件打开命令。

```js
// 示例契约。下列方法由宿主受信代码实现。
async function openReadWindow({signal}) {
  const view = await openProtectedReadOnlyView(signal)
  return {
    read: ({signal}) => view.readCurrentSnapshot(signal),
    close: () => view.validateAndRelease()
  }
}
```

- 每轮最多打开一次。两次 `read` 都必须重新读取当前记录，不得复用第一份结果。中间照常由 `resolveOperation` 独立查询。适配器必须能验证整个读取区间无变动，例如使用只读保护或可靠的单调版本。
- `close()` 无论成功、取消、超时或来源被撤销都须释放资源。正常完成时还必须返回 `{binding,owner,revision,unchanged:true}`。无法证明未变、记录或代次不符、关闭失败都不能确认。即便已收到取消信号也要清理；打开中途失败由适配器负责释放。
- 350 ms 从打开前算起，包括再次读取、核对关闭和最终工作区检查。不会跳过回执、降低时效要求或替普通文档推断操作归属。Office 只在隔离试验中通过测试适配器接入，不自动访问本机文件。

[返回使用说明](GUIDE.zh.md) · [许可协议](LICENSE)
