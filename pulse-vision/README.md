# Pulse Vision 08

Independent observation-scheduling study. The report and reproduction instructions are in REPORT.zh.md. No deployed DSH files, personal captures, recorded voices, or hosted model access are needed. Only programmatically generated graphics and recordings of the self-owned WinForms test window are included.

The primary protocol uses four test views named original, relocated, recolor and occluded. Mixed refers to a distribution of training appearances. The supplemental test has its own frozen plan. To run it, use retention_run.py, which supplies the 4000 resampling iterations from the primary protocol.

Recompute the saved trajectories from a copy with Python 3.12, PyTorch 2.11 and NumPy: `python -B audit.py`, `python -B ablate.py`. These commands refresh timing files; run any archive hash verification before rewriting files. `python -B release.py --check` expects the supplied pulse-vision.zip in the parent directory of an unchanged extracted tree.
