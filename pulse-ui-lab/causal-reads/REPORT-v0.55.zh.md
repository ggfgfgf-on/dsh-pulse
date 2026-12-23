# Pulse 51｜远端核验：如何识别旧回复

[Windows 程序](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-preview.4) · [研究分支](https://github.com/ggfgfgf-on/dsh-pulse/tree/research/pulse-ui-lab/causal-reads) · [离线复盘](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.55/Pulse-51-Reports.zip) · [进度总表](../../pulse-hybrid/Pulse_实施进度总表_51.xlsx) · [白皮书 v0.55](../../pulse-hybrid/WHITEPAPER-v0.55.zh.md)

**界面和发行名称统一为 Pulse。** Windows 用户下载同一个安装包。个人非商业免费；商业用途须事先取得权利人的书面授权。版权及许可范围不变，详见[使用许可](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.4/LICENSE)和[商业授权](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.4/COMMERCIAL.md)。早期发布保留原标签、已签发的校验值和下载路径。

## 怎样使用

输入 `/pulse verify` 查看可用来源。若已注册的来源叫 `jobs`，用 `/pulse verify api jobs ordered` 可要求三个远端响应分别对应本次核验；若适配器没有声明顺序能力，插件会在读取记录和查询回执之前停止。追加网页核对时用 `/pulse verify api jobs dom ordered`，这需要适配器预配置网页来源。普通命令在旧远端适配器上仍可使用，但会注明没有检查服务代次和响应序号。核验不提交或补发操作。

从安装目录执行 `node experiments/ordered.mjs` 可运行四个离线合成例子。任何用户都可以检查[实现](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.4/authoring/sense/verification.js)、[适配器说明](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.4/VERIFY.zh.md)和[专项测试](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-preview.4/test/verification.test.js)。演练不会操作真实账户或应用。

## 这次解决的问题

应用先返回第 7 代持有者的 Ready，回执也匹配。此时另一人接管，第 8 代成为当前持有者，但最后一次读回仍返回第 7 代的 Ready。单看内容、修订号和先前回执可能误以为旧任务仍然有效。现在适配器可让服务对两次现场读取和中间流水查询分别回送本次请求标识、同一服务启动代次与递增序号；采纳及下一次基准比对继续核对前轮游标。服务必须从源头提供这些证据，不能由客户端给缓存记录补标签。

时间上保留三道限制：往返不确定性不超过 80 ms，最早证据年龄上界小于 350 ms，整轮最多 2.5 秒。每个采样必须与请求发出后的时间区间相容，后续采样不得早于前次应答。三次偏移交集必须存在。时钟或序号能证明一组证据互相相容，不是业务服务真实性的认证，也不能防止最终核验后发生新的写入。

## 受控实测

本机独立 DSH Host 调用真实核验命令。另一个 Node 进程只提供本机 HTTP 读接口，用两个只读连接分别取合成 SQLite 记录和回执；主控独立注入接管及修订变化。业务记录和日志共用试验数据库，不代表生产系统独立认证。服务进程确实重启，断开也是真实套接字断开；偏移、跳变、重复与旧记录由夹具注入。没有在两台物理机器或真实广域网测试。

28 种场景各四个输入，每批 112 对。两批共 224 对、448 条任务、2,504 个事件。首批自动采用来源声明；第二批换四个输入，使用最终实现的 `ordered` 指令。兼容路径仍调用普通命令。每批的两条路径都经过相同业务设置和顺序干预，墙钟独立。

| 每批独立计数 | 兼容路径 | 顺序核验 |
|---|---:|---:|
| 正常、固定偏移、短抖动、合法跳号 | 16/16 | 16/16 |
| 9 类顺序异常被拒绝 | 0/36 | 36/36 |
| 其中，接管后旧状态被误认 | 8/8 | 0/8 |
| 重启或重置序号后仍采纳 | 8/8 | 0/8 |
| 终局报告操作生效 | 44 | 16 |
| 最终明确阻断 | 44 | 80 |
| 收到的应用或流水响应 | 336 | 292 |
| 事件条数 | 648 | 604 |

误认是核验结论，并未造成实际写入。其余顺序反例不应全部称为业务误报。共 16 个服务重启/批，涉及 17 个服务进程；每组 12 次交还提示均拒绝已用选择。另有停止、移除来源、处理中、明确拒绝和无法归属的返回。没有把“命令正常返回”记作“业务成功”。

| 正常样本时钟（每路 16 项） | 兼容 P50 / P95 | 顺序 P50 / P95 |
|---|---:|---:|
| 首测 | 2.681 / 27.559 ms | 2.420 / 45.401 ms |
| 新输入复验 | 2.611 / 33.037 ms | 2.588 / 45.088 ms |

计时从设置夹具状态至取得最终判定，不包含安装和服务初次启动。P95 采用最近秩，16 个样本中等于最大值。本轮在顺序异常上提高识别能力；正常样本尾部更慢，不宣称提速。异常分布是预设的，不用于估算真实误报率。

[预试](pilot.json)中两个拒绝理由未分清，分别是首次快照早于请求、远端时钟倒退。保留原始输入和[修订说明](REVISION.zh.md)，修复后 56 条[预试复验](confirm.json)符合预设。独立审计拒绝 48 个故意变造的事件。完整材料：[约定](PROTOCOL.zh.md) · [首批](formal.json) · [复验](strict.json) · [首批审计](audit.json) · [复验审计](strict-audit.json)。

## 软件包和复核

发布版本 `v0.3.0-preview.4`，主分支提交 [bea5294ca](https://github.com/ggfgfgf-on/dsh-pulse/commit/bea5294ca27451a2218cb5eccf0198e8b3e8c938)。压缩包共 1,094 项，逐项核对其中 204 份项目文件和四个运行依赖。解压且不再安装依赖，345 个测试、8 项宿主命令及 20 组合成诊断通过。另复核中英文标题、四个本机演练和合成训练参数。使用 Windows x64、DSH 0.3.0-rc.2、Node 24.24.0。常驻插件未重载。

- [ZIP](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-preview.4/dsh-pulse-0.3.0-preview.4-windows-x64.zip) · [SHA-256](https://github.com/ggfgfgf-on/dsh-pulse/releases/download/v0.3.0-preview.4/dsh-pulse-0.3.0-preview.4-windows-x64.zip.sha256) · [解压测试](verified.json) · [公开下载](public.json)
- `python -I -B compare.py` 核实原始实验、两次预试及两批正式数据；`python -I -B verify.py` 核实本地归档和工作表输入。复算无需启动 Office、设备或真实用户窗口。
- 复验安装包需兼容 Windows 工具链及独立 DSH 测试组件，运行 `python -I -B verify_kit.py`。研究分支不包含主分支运行目录；在同一父目录以 `dsh-pulse-github` 放置对应程序源码，或在本轮报告副本中使用附带的源码。冻结记录以各阶段保留的源文件摘要为准。
- 需要回退时关闭面板，禁用当前插件后选择[上一版预览](https://github.com/ggfgfgf-on/dsh-pulse/releases/tag/v0.3.0-personal.3)，可继续用原有命令；旧版本不支持 `ordered`。回退不撤销已经提交的业务修改。
