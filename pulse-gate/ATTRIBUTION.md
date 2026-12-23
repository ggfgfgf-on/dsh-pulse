# Data attribution and provenance

Speech source: Zohar Jackson and the [Free Spoken Digit Dataset contributors](https://github.com/Jakobovski/free-spoken-digit-dataset/tree/v1.0.10) — FSDD v1.0.10, 8 kHz English spoken digits. Authors and speaker identifiers as credited by that project. Original recordings and transformed acoustic features are covered by [Creative Commons Attribution-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-sa/4.0/). Changes: trimmed to 16 ms windows, log frequency-band statistics, RMS, timing alignment, cropped at the end of a trial. We offer the combined derived recordings/traces under CC BY-SA 4.0, with no endorsement implied. Files: data/external.jsonl.gz and data/*.json.gz. No source audio clips are included.

Source archive SHA256: c680098f5d2355ba7cc4bd8b0ca9e0a24c00ebe3b4c552208889a4d28d4fbc2b. See sources.json for revision URLs.

Local inference for measurement: Qwen Team, Qwen2.5-0.5B-Instruct-GGUF Q4_K_M, Apache-2.0, revision 9217f5db79a29953eb74d5343926648285ec7e67. Model not redistributed. llama.cpp server build 12377 / commit 32bdc3a89, test machine executable SHA256 447b3b7817bdaafab0f20ad5ef821410d31c6fc00986f5eb687824e7b93d7a03, not redistributed.

Frozen experts: Pulse Sync 04, validation-selected snapshots in weights/; lineage.json records the seed and source SHA-256. These small offline control networks are not Qwen weights.
