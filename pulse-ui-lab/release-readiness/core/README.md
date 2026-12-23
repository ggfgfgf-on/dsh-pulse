# Pulse Diagnostics · 只读自动化结果诊断

**本地审阅稿。没有授予开源许可，尚未发布。** 这是 Pulse 中可以独立复用的判断代码，不是 Windows 插件。它检查的是你给出的 JSON；不会访问桌面、网络、文档、设备或账户，不会派发或重试业务操作。

## 快速体验

需要 Node.js 22+ 和 npm。首次安装从 npm 获取锁定版本的 Zod，不执行依赖安装脚本。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run demo
```

演示输出 `review / ambiguous`：文件和应用都读到 Ready，但没有证据表明上一次修改是谁完成的。正常赋值、意图未决和累加事件不能混为一谈。 `outcomeProbe` 是本地校验输入的标识，不要求安装 DSH；本次检查的常驻插件尚未列出该动作。

```js
import {inspectOutcome} from "./index.js"

const result = inspectOutcome({
  action: "outcomeProbe",
  sample: {
    context: {workspace:"demo", session:"s2", subject:"rowA", frame:"read1", revision:1},
    kind:"set", before:"old", wanted:"Ready", application:"Ready", file:"Ready",
    binding:"same", others:"same", dispatch:"uncertain", signal:"run"
  }
})
console.log(result.result, result.reason, result.canResend)
```

| 函数 | 输入契约 | 用途 |
|---|---|---|
| `inspectOutcome` | [outcomeProbe](authoring/outcome-preview.js) | 判断终值、读数冲突和采纳现状的区别 |
| `inspectReceipt` | [receiptProbe](authoring/receipt-preview.js) | 区分停止后才生效与通知延迟 |
| `inspectTakeover` | [takeoverProbe](authoring/takeover-preview.js) | 从独立回执重建已完成的连续步骤 |
| `inspectNetwork` | [networkProbe](authoring/network-preview.js) | 检查查询版本、持有者和回执过期 |

输入须使用非敏感合成别名。字段不合法会抛出校验错误。返回的 `simulation` 为真，`actionable` 和 `canResend` 始终为假。`next` 仅指有待重新确认的步骤，`adopted` 仅指把当前值作为比较基准。调用方提供的上下文不能验证真实身份或权限。

这个目录只有四个诊断模块、公开接口、合成演示、独立测试和依赖清单，没有模型权重、截图、实录或 DSH 宿主。详见[依赖说明](THIRD_PARTY_NOTICES.md)和[问题反馈](SECURITY.md)。
