"""Paired rendering and scoring sidecars. The sampling process only needs the arm and weight seed."""
import json
from pathlib import Path
import numpy as np
from make_data import episode

P = json.loads(Path("plan.json").read_text(encoding="utf-8"))


def design(pilot=False):
    count = P["smokeGroups"] if pilot else P["groups"]
    seed = P["smokeSeed"] if pilot else P["mainSeed"]
    rng = np.random.default_rng(seed + 7301)
    model_seeds = np.resize(P["seeds"], count)
    rng.shuffle(model_seeds)
    # Distribute all three durations within each cadence without tying duration to seed.
    lengths = np.empty(count, dtype=int)
    for m in range(4):
        ix = np.arange(m, count, 4)
        lengths[ix] = rng.permutation(np.resize([5, 10, 20], len(ix)))
    if pilot: lengths[:] = np.resize([5, 20], count)
    for g in range(count):
        style, mode = (g // 4) % 3, g % 4
        if pilot: style = 2 * (g % 2)
        ep = episode(seed+g, mode, style)
        onset = int(rng.integers(12, 26))
        width_rng = np.random.default_rng(seed+g+39011)
        events = []
        bits = np.zeros(64, int)
        for a, _ in ep["events"]:
            start = int(a)
            stop = min(64, start + int(width_rng.choice(P["pulseTicks"])))
            assert not events or start > events[-1][1]
            events.append([start, stop])
            bits[start:stop] = len(events)
        phases = [float(t) for t in ep["phase"]]
        for k in rng.permutation(4).tolist():
            length = int(lengths[g]) if k else 0
            stimulus = ";".join([str(g),str(style),str(k),str(onset),str(length),str(mode),
                                 ",".join(format(x,".9g") for x in phases), ",".join(map(str,bits))])
            for arm in rng.permutation(P["arms"]).tolist():
                yield stimulus, dict(group=g, modelSeed=int(model_seeds[g]), arm=arm, style=style,
                                     mode=mode, condition=P["conditions"][k], maskOnset=onset,
                                     maskDuration=length, events=events, phase=phases, sceneSeed=seed+g)


def build(folder, pilot):
    folder.mkdir(parents=True, exist_ok=False)
    with (folder/"scenes.txt").open("x",encoding="ascii") as win, (folder/"scenarios.jsonl").open("x",encoding="utf-8") as truth, (folder/"dispatch.txt").open("x",encoding="ascii") as order:
        for trial, (stimulus, rec) in enumerate(design(pilot)):
            print(stimulus, file=win)
            print(rec["arm"],rec["modelSeed"],file=order)
            print(json.dumps(dict(trial=trial, **rec),separators=(",",":")),file=truth)
