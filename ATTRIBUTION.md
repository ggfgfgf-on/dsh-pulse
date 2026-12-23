# 版权、语料来源和第三方权利 / Attribution

本分支及 `research-v0.54` 数据卷中的 Pulse 原创代码、参数、试验记录和文档按 [个人非商业使用许可](LICENSE) 提供。版权所有 © 2026 ggfgfgf-on 和各自权利人。个人非商业使用免费；涉及商用，请在使用前取得权利人的[书面授权](COMMERCIAL.md)。研究内容公开不代表项目方能授予全部底层数据的商业权利。包含不同条款的合集不会覆盖第三方各自授予的权利。

## 语音及声学特征

- **FSD50K**: Eduardo Fonseca, Xavier Favory, Jordi Pons, Frederic Font, Xavier Serra, [FSD50K: an Open Dataset of Human-Labeled Sound Events](https://zenodo.org/records/4060432). The curated dataset is CC BY; individual Freesound clips have different licenses. [Per-clip credits, titles, source links, licenses, and experiment uses](FSD50K-CREDITS.json). Creator handles resembling email addresses are referenced by their public clip page instead of reproducing the address.
- 仅给出衍生数值、测量及统计参数，不含 FSD50K 原始录音。预处理包括单声道转换、重采样、裁剪、加噪比较和特征提取。按 7 份有样本编号的特征矩阵和 12 份局部记录的并集核对，共 2,163 个不同录音编号。982 个 CC0、840 个 CC BY 3.0、278 个 CC BY-NC 3.0、63 个 Sampling+ 1.0。320 条开发组中分别为 135、141、38、6。署名和各自条款见逐条清单，不能据此声称获得所有素材或衍生物的商业授权。
- [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) · [CC BY-NC 3.0](https://creativecommons.org/licenses/by-nc/3.0/) · [Sampling+ 1.0](https://creativecommons.org/licenses/sampling+/1.0/)。如涉及需要第三方另行授权的商业用途，须另取得相应许可。
- FSDD: Zohar Jackson and [Free Spoken Digit Dataset contributors, v1.0.10](https://github.com/Jakobovski/free-spoken-digit-dataset/tree/v1.0.10). Derived timing and acoustic traces, including the labelled subsets in [Sync](pulse-sync/ATTRIBUTION.md), [Gate](pulse-gate/ATTRIBUTION.md), [Value](pulse-value/ATTRIBUTION.md) and [Precursors](pulse-ui-lab/precursors/README.zh.md), retain [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). No additional restriction is imposed on material covered by that license.
- Google Speech Commands, Pete Warden, Google and contributors. [Dataset](https://research.google/blog/launching-the-speech-commands-dataset/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [derived feature notes](pulse-dynamics/ATTRIBUTION.md). Downsampling, trimming, timing alignment and log-band statistics; the corresponding terms also apply to [Value](pulse-value/ATTRIBUTION.md) holdouts. No endorsement implied.
- [ESC-50, Karol J. Piczak and original contributors](https://github.com/karolpiczak/ESC-50) and [YAMNet](https://www.tensorflow.org/hub/tutorials/yamnet) were used in selected experiments; no upstream audio or YAMNet model is redistributed. [实验说明](pulse-ui-lab/multimodal/README.zh.md)。
- `pulse-duplex/study/voice/` 是本机系统语音合成的 24 个自拟命令、两种速度。见[生成脚本](pulse-duplex/study/voices.ps1)。没有收录真人麦克风或微软语音引擎。

## 其他依赖、回放和旧材料

- 仅用作计时输入的 [Qwen2.5-0.5B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF) 与 FSDD 的版本和校验值见 [sources.json](pulse-sync/sources.json)。[外部来源索引](EXTERNAL.json)另列原始下载地址。Pulse 控制网络不是 Qwen 权重。
- [ViZDoom](https://github.com/Farama-Foundation/ViZDoom) 的依赖和地图从原项目取得。参考[独立对照](pulse-reflex/v0.5/README.zh.md)，按脚本在本地重建背景。
- [自绘训练来源](pulse-filter/ATTRIBUTION.md)；[插件依赖声明](pulse-ui-lab/release-readiness/plugin/THIRD_PARTY_NOTICES.md)。第三方包保留原许可。历史资料内的版本号、协议草案、是否公开和“仅内部”等字样反映当时状态。历史 ZIP 用于逐字节复核，当前程序请从[主分支](https://github.com/ggfgfgf-on/dsh-pulse)下载。
- 所有研究数据均供核查，不保证适用于真实业务。研究档案的可读性、使用许可及模型效果是三个不同问题。
