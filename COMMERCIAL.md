# Pulse 怎么用、怎么署名、什么时候需要授权

**看实际交付的内容和收费方式，不只看谁在维护仓库。** 内部办公免费。符合[许可 2.1](LICENSE)第三条全部条件的社区项目，可以免费复用 Pulse 源码、发布修改版和提供免费在线服务，不用发申请。向客户销售 Pulse 功能、把它放进收费产品，或超出许可范围复制、分发，须事先取得书面授权。

## 按实际用途判断

| 使用方式 | 是否需要另行书面授权 |
|---|---|
| 员工在单位或家中处理公司报表、工单、客户订单 | 不需要 |
| 公司 IT 部门在内网统一部署，为内部流程适配 Pulse，供本组织使用 | 不需要 |
| 自由职业者或咨询公司用 Pulse 做项目，向客户收取费用，交付不含 Pulse 代码的报告或其他独立成果 | 不需要 |
| 告诉另一家公司去哪里下载，分享官方仓库链接 | 不需要；对方可自行取得并按协议使用 |
| 社区插件移植一个 Pulse 模块，加了无障碍支持，按下列条件公开源码、免费发布并署名 | 不需要；由企业维护也一样 |
| 下游项目接受不换取任何权益的自愿捐赠，或维护者由公司发工资 | 本身不需要；其他社区条件仍须满足 |
| 只公布前端，实际运行依赖未公开的专用后端；或只发二进制和几段示例 | 需要，提供免费试用也不例外 |
| 代码全部公开，但卖安装包、付费托管、API 密钥或把功能随会员附送 | 需要；由关联方收费、拆成不同仓库也一样 |
| 原本免费的社区版改做收费服务，或其他公司拿社区版去卖 | 实施商业用途的一方须先取得授权，不能沿用社区许可 |
| 公司把模块复制到另一个不公开的内部项目 | 需要；直接在 Pulse 内为本单位办公做适配仍免费 |
| 只改名、换皮、做镜像或把原安装包交付客户 | 需要；署名本身不足以获得授权，GitHub 已赋予的站内权利除外 |

## 社区项目如何合规发布

1. **发布可独立使用的公开项目。** 说明新增的功能、修复或适配，或 Pulse 在你已有功能的项目中承担什么。提供与实际版本一致的完整源码、构建脚本与运行说明，包含必要的服务端、集成层和对 Pulse 的改动。不能只公布一个调用私有服务的外壳。
2. **按模块标明许可。** 随源码和发行包附上 Pulse 许可全文，保留版权、署名和第三方声明。Pulse 及对它的修改按本协议继续提供；其他可独立许可的自有代码采用相容的、经 OSI 认可的开源许可。你保有自己贡献的著作权，其他人也能依相应条款继续复用。
3. **公开署名和源码地址。** 在项目首页或 README 写明出处，并在用户能找到的“关于”页、帮助或随附文档中再标明一次。在线服务也要在用户可见的页面展示。可直接替换下面的方括号。
4. **免费且不借此变现。** 包括 Pulse 原作者在内，任何人都能免费取得、构建和使用项目，按各部分许可复用。不得以广告、付费引流、捆绑销售或另收服务费等方式将该项目变现。独立第三方依赖的费用按其条款处理。

```text
本项目的[模块或功能]基于 Pulse（作者：ggfgfgf-on），本项目为非官方下游。
原项目：https://github.com/ggfgfgf-on/dsh-pulse
上游版本或提交：[版本号或提交号]；复用及改动：[文件或模块、主要变化，未修改则注明]。
本版本完整源码与构建说明：[对应版本的公开链接]
Pulse 部分适用 Pulse 使用许可 2.1，全文见[随附文件或链接]。
```

**想让自己的项目整体按 MIT 等开源许可发布？** Pulse 对商业使用仍有限制，不能把复制来的代码一起改挂 MIT，也不能将不相容的条款强加给其他代码。可以把独立实现的连接器单独发布，让用户从官方渠道获取 Pulse。只实现接口、不复制受保护表达，且不对外提供 Pulse 商业功能，不因接口兼容而需要申请。

## 旧版本和独立材料

先看所用源码或安装包随附的许可，不能只看插件版本号。2.1 仅适用于随附本协议或由许可人明确指定的版本。已发布的 [RC3 随附 2.0](https://github.com/ggfgfgf-on/dsh-pulse/blob/v0.3.0-rc.3/LICENSE)，不自动取得第三条的复用权。2.0 第五条对官方 `0.3.0-preview.12` 和许可人提供的 `0.3.0-beta.3` 原创部分的额外许可继续有效。

独立下载的[研究档案与模型](RESEARCH.md)、[第三方依赖](THIRD_PARTY_NOTICES.md)及服务各自适用其条款。Pulse 免许可费不等于第三方模型、算力或服务免费。

## 如何申请授权

请通过 [授权咨询入口](https://github.com/ggfgfgf-on/dsh-pulse/issues/new?title=Pulse%20licensing%20inquiry) 联系维护者 **@ggfgfgf-on**，或使用[维护者主页](https://github.com/ggfgfgf-on)公布的联系方式。说明项目、拟使用的代码或功能、集成方式、提供对象、是否再分发和期望期限。

Issue 公开可见，只写不敏感的概述。合同、报价、企业资料和个人联系方式请留到双方确认的私下渠道。提交申请不等于获得授权，授权范围及费用以权利人的书面确认为准。

## English

Personal and internal business use is free, including deployment across an organization and paid work producing independent results. Qualifying noncommercial community projects may reuse, modify, redistribute and host Pulse code free of charge under [Section III](LICENSE). Publish complete matching sources and build instructions, preserve the terms for Pulse and its modifications, visibly credit **ggfgfgf-on** and link both projects. Commercial integration or hosting, paid wrappers and reuse or redistribution outside these permissions require prior written approval. Contact **@ggfgfgf-on** above. The Chinese license governs.
