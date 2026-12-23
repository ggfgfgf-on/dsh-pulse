# Runtime model inventory · internal review only

These four binary model artefacts are included solely to reproduce the existing Windows plugin locally. They are excluded from the separate diagnostics source tree. Review redistribution rights before any release.

| Path | Development origin | Open issue |
|---|---|---|
| `authoring/sense/dual1.f32` | Duplex first timing model, local experiment | Verify source code and input rights |
| `authoring/sense/dual2.f32` | Duplex second timing model, local experiment | Verify source code and input rights |
| `authoring/sense/clock.f32` | Supervised timing heads, local experiment | Confirm rights to training inputs |
| `authoring/sense/voice-head.npz` | Speech and label heads learned from features, including FSD50K | Check the exact recording subset and rights to distribution of the resulting parameters |

The [FSD50K source record](https://zenodo.org/records/4060432) describes varied clip licenses. The presence of mixed terms does not establish which terms apply to these weights. No recordings are shipped. Also review the text model parameters and policy tables before distribution. Optional YAMNet and LiteRT are not bundled.
