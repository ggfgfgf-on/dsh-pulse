# Pulse World 09 — controlled observation and occlusion tests

Start with REPORT.zh.md. The original network/weights from Pulse Vision 08 are included in weights/. The two .gz recordings are of a generated WinForms test window. No microphone, unrelated desktop frames, production plugin or credentials are included. This is an offline scheduler benchmark.

Use Python 3.12, NumPy, SciPy, Pillow and PyTorch 2.11. For an unchanged copy, first verify the extraction with `python -B release.py --check`. Full replays can be run in a separate working copy. Frozen scripts expect the current directory to be the archive root.

- `python -B replicate.py --verify` checks independent event timings and all recorded costs for the post-selection replication against replication.gz.
- `python -B world_data.py --held` reconstructs disposable test and external features; `python -B audit.py` audits the two initial score archives and masked-prefix replay.
- `python -B replicate.py` repeats inference on the second capture and `python -B paired_replica.py` computes the specified 3000-replicate statistics. The original score.py also writes its 2000-replicate estimates to replication/windows.json.
- `python -B score.py` and `python -B diagnostic.py` regenerate primary scores and stress diagnostics after reconstructing held features. Regeneration can replace the timing and output files in the working copy.
- Training from scratch: copy source files, protocol.json, plan.json, weights/ and external.gz to a new directory without runs/, cache/, lock.json or output/. Run world_data.py, precheck.py, train.py, seal.py, then world_data.py --held, score.py, audit.py, diagnostic.py. Never rerun seal.py after generating held features. New training may differ by hardware.
- capture.py and replicate_capture.py are only for collecting new data in separate experiments on Windows with .NET Framework. prepare.py imports the already bundled image weights from a sibling pulse-vision study; skip this when the weights are present.

The protocol used by the runtime is protocol.json. Original planning notes in plan.json and schedule.json are historical. The on-disk layout integer order in the renderer is 0 dark top, 1 dark shifted, 2 light shifted. Analysis uses the matched duration, not a guessed layout order.
