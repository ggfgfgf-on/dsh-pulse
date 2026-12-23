"""Offline control: change pixels only outside the unchanged original selection."""
import hashlib
import json
import sys
from pathlib import Path

import cv2
import numpy as np

vis = Path(__file__).resolve().parents[2]/"dsh-pulse"/"visual"
sys.path.insert(0, str(vis))
from competition import reviewer


POLICIES = ("local", "global", "memory", "lease")
CASES = ("twin", "near", "larger", "other", "blank", "still")


def inputs(seed, case):
    rng = np.random.default_rng(seed)
    x,y = map(int, rng.integers(12,43,2))
    distance = int(rng.integers(76,124))
    icon = rng.integers(25,245,(28,28,3),dtype=np.uint8)
    original = np.zeros((108,224,3),np.uint8)
    original[y:y+28,x:x+28] = icon
    changed = original.copy()
    second = icon.copy()
    if case == "larger":
        second = cv2.resize(icon,(35,35))
    elif case == "near":
        second[9:13,9:13] = (244,56,65)
    elif case == "other":
        second = rng.integers(25,245,icon.shape,dtype=np.uint8)
    elif case == "blank":
        second[:] = 160
    if case != "still":
        h,w = second.shape[:2]
        changed[y:y+h,x+distance:x+distance+w] = second
    return original, changed, (x,y,28,28)


def probe(policy, seed, case):
    before, after, selection = inputs(seed,case)
    tick = 1024
    worker = reviewer(policy,selection,lambda:tick,1000,timers=False)
    def issue(a,b):
        stream = iter((a,b))
        def read():
            nonlocal tick
            tick += 6
            return next(stream),tick
        ticket = worker.gate.begin()
        return worker.observe(ticket,read) if ticket else None
    initial = issue(before,before)
    if initial["marker"] != selection:
        raise ValueError("initial acquisition failed")
    event = issue(before,after)
    following = issue(after,after)
    return dict(seed=seed,policy=policy,case=case,status=event["reason"],published=event["marker"] is not None,
                proof=event["attempts"][-1].get("proof"),following=following["reason"] if following else "locked")


if __name__ == "__main__":
    source = Path(__file__).resolve()
    records = [probe(p,s,k) for k in CASES for s in range(4301,4331) for p in POLICIES]
    for k in CASES:
        print(k,{p:sum(r["published"] for r in records if r["case"]==k and r["policy"]==p) for p in POLICIES})
    files = [source]+[vis/f for f in ("competition.py","motion.py","pacing.py","freshness.py","track.py")]
    data = dict(sources={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in files},records=records)
    path = source.with_name("controls.json")
    if path.exists():
        if data != json.loads(path.read_text()):
            raise ValueError("changed output or control inputs")
    else:
        with path.open("x") as output:
            json.dump(data,output,indent=2)
