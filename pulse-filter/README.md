# Pulse Filter 1.0.2 evidence archive

Post-lock final audit for a neural Kalman state filter on a generated periodic progress cue. This is research code, not a desktop plugin. It did not replace or control the existing Pulse installation.

Read `REPORT.zh.md` for the heldout result and the failure of the external promotion condition. `lock.json` preserves the validation selection frozen before test scoring. `postlock.json` lists evaluator-only changes. `output/validation-audit.json` replays 75 validation checkpoints at four risk thresholds.

The earlier `pulse-filter-1.0.1.zip` is an interim package that predates the true equal-gap comparison; use the final `pulse-filter-1.0.2.zip` archive.

The old policy key `uniform` resolved to an adaptive zero-phase initial-state heuristic. The final scorer preserves its paths under that historic key and adds `uniform-cadence`, the actual fixed equal-gap path. The report separates them.

Offline verification in an unchanged extracted folder:

```powershell
python -B verify_lock.py
python -B validation_audit.py
python -B score.py
python -B subgroups.py
python -B audit_raw.py
python -B phase_diagnostics.py
python -B stress.py
python -B release.py --check
```

The package includes all test caches, raw synthetic test sequence and the owned WinForms capture, 75 state checkpoints, frozen encoder weights and paths/score arrays. Training/validation renders can be regenerated in a disposable copy with fixed split seeds. Do not overwrite `lock.json` or test caches in the evidence tree.

Requirements: Python 3.12, NumPy/SciPy/Pillow, PyTorch 2.11. All scenes are locally generated. No user screen, voice recording, hosted model or OS input is included. Encoder provenance is in `ATTRIBUTION.md`.