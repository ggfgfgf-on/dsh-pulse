# Pulse Duplex research model

This is an isolated research package. It does not replace the installed `dsh-pulse` plugin and it never sends input to an external window.

It compares four multimodal temporal models: a 32-state baseline, a 64-state residual model, a 64-state liquid model with a global gate, and a 128-state liquid model with a global gate. Each model has token, visual, audio and history encoders, one continuous-time recurrent layer, a future-state branch, and a latency/control branch.

The direct training target combines:

- future visual-state prediction;
- next observation interval;
- missed/late-event probability;
- ready-to-act probability.

Run `python train.py`, then `python test.py`. GPU training uses the local PyTorch CUDA installation. `python trace_eval.py` replays the redacted 64×36 grayscale thumbnails from `../pulse-loop-opt/data/own-window.csv.gz` if that file is available. Audio and token data in that replay are zero-filled because the original trace intentionally did not store them.

The output is an experiment, not a claim about online model latency. No model output is wired into desktop actions.
