"""Pair the frozen study paths by exact event; never invoke training or grade.py."""
import json
import os
import sys
from pathlib import Path

import numpy as np

base = Path(__file__).resolve().parent
workspace = base.parents[2]
study = workspace / "pulse-duplex/study"
os.chdir(study)
sys.path.insert(0, str(study))
from tapes import make, NAMES, G, T, K, digest


def paired(items):
    a, b = items[:, 0] >= 0, items[:, 1] >= 0
    return {"n":len(items), "fixed":int(a.sum()), "duplex":int(b.sum()),
            "both":int((a & b).sum()), "onlyDuplex":int((~a & b).sum()),
            "onlyFixed":int((a & ~b).sum()), "neither":int((~a & ~b).sum())}


def lag(row, path, s, e):
    k = int(path[np.searchsorted(path, s)])
    duration = (e - s) * 16
    value = int(16 * (k - s) + row["work"][k])
    return value if value < duration else -1


def measure(key, rows, data):
    path = data[key + "_path"].astype(int)
    assert path.shape == (len(rows), K)
    assert (path[:,0] == 0).all() and (path[:,-1] == T-1).all()
    assert np.isin(np.diff(path,axis=1), G).all()
    hits = []
    for row, clock, misses, cost in zip(rows, path, data[key+"_miss"], data[key+"_cost"], strict=True):
        times = [lag(row, clock, s, e) for s, e in row["events"]]
        assert times.count(-1) == misses
        assert sum(t if t >= 0 else 300 for t in times) == cost
        hits.extend(times)
    return np.array(hits)


def interval(a,b,offsets,counts):
    # Bootstrap whole sequences within the four scenes; one trace may have two events.
    rng = np.random.default_rng(641301)
    diff = np.add.reduceat((b>=0).astype(int)-(a>=0).astype(int),offsets)
    gain = np.zeros(5000); n = np.zeros(5000)
    for c in range(4):
        ids = np.arange(c,len(counts),4)
        draws = rng.choice(ids, (len(gain),len(ids)))
        gain += diff[draws].sum(1); n += counts[draws].sum(1)
    return np.percentile(100*gain/n,[2.5,97.5]).round(3).tolist()


def main():
    locked = json.loads(Path("locked.json").read_text())
    for name, sha in locked["files"].items():
        assert digest(name) == sha, name
    meta = json.loads((workspace/"dsh-pulse/authoring/sense/dual1.json").read_text())
    assert meta["checkpoint"] == min(locked["selected"]["dual1"],key=lambda r:(r["val"],r["seed"]))
    assert meta["original"] == digest(meta["checkpoint"]["path"])
    rows = make("test")
    data = np.load("output/paths.npz", allow_pickle=False)
    counts = np.array([len(r["events"]) for r in rows])
    assert np.array_equal(counts,data["events"]) and counts.sum() == 1493
    assert np.array_equal(data["cases"],np.arange(len(rows))%4)
    groups = np.repeat(data["cases"],counts)
    duration = np.array([16*(e-s) for r in rows for s,e in r["events"]])
    base_hits = measure("fixed_0",rows,data)
    summary = {"sha256":digest("output/paths.npz"),"budget":K,"traces":len(rows),
               "deployed":meta["checkpoint"]["seed"],"seeds":{}}
    assert (base_hits<0).sum() == 178
    for rec in locked["selected"]["dual1"]:
        key = "dual1_" + str(rec["seed"])
        hits = measure(key,rows,data)
        items = np.stack([base_hits,hits],axis=1)
        result = {"total":paired(items),"shorterThan80":paired(items[duration<80]),
                  "atLeast80":paired(items[duration>=80]),
                  "gainPP95CI":interval(base_hits,hits,counts.cumsum()-counts,counts),
                  "byCase":{name:paired(items[groups==i]) for i,name in enumerate(NAMES)}}
        fixed,dual = [data[k+"_window"].sum(0).astype(int) for k in ("fixed_0",key)]
        assert fixed[1] == dual[1] == 116
        result["oldWindow"] = {"n":116,"fixedMiss":int(fixed[2]),"duplexMiss":int(dual[2])}
        summary["seeds"][str(rec["seed"])] = result
    path = base/"archive.json"
    if path.exists():
        assert json.loads(path.read_text()) == summary
    else:
        with path.open("x") as f: json.dump(summary,f,indent=2)
    print(json.dumps(summary["seeds"][str(summary["deployed"])]))


if __name__ == "__main__":
    main()
