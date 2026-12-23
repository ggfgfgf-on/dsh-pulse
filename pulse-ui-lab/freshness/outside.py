"""Separate negative control: an exact twin appears outside an unchanged footprint."""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"dsh-pulse"/"visual"))
from freshness import CheckedTrack, MotionTracker


def probe(seed, policy, twin):
    rng = np.random.default_rng(seed)
    x,y = (int(v) for v in rng.integers(15,42,2))
    distance = int(rng.integers(74,122))
    shape = (28,28,3)
    icon = rng.integers(16,245,shape,dtype=np.uint8)
    before = np.zeros((96,212,3),dtype=np.uint8)
    before[y:y+28,x:x+28] = icon
    after = before.copy()
    after[y:y+28,x+distance:x+distance+28] = icon if twin else rng.integers(16,245,shape,dtype=np.uint8)
    selection = x,y,28,28
    tick = 1000
    track = CheckedTrack(policy,selection,lambda:tick,1000)
    def poll(*frames):
        pending = iter(frames)
        def read():
            nonlocal tick
            tick += 8
            return next(pending),tick
        return track.observe(track.gate.begin(),read)
    first = poll(before,before)
    # No movement in the candidate box. Only the second acquisition has an extra object.
    changed = poll(before,after)
    again = poll(after,after)
    reference = MotionTracker(before,selection,1.0)
    reference.observe(before,1.0)
    global_status = reference.observe(after,1.032)[0]
    return dict(seed=seed,initial=first["reason"],at_confirmation=changed["reason"],
                next_observation=again["reason"],full_search_on_confirmation=global_status)


if __name__=="__main__":
    source = Path(__file__).resolve()
    records = {"script":hashlib.sha256(source.read_bytes()).hexdigest(),"groups":{}}
    for policy in ("verify","refresh"):
        for twin in (False,True):
            key = policy + ("-twin" if twin else "-different")
            rows=[probe(seed,policy,twin) for seed in range(2001,2031)]
            records["groups"][key] = rows
            print(key, "published", sum(r["at_confirmation"]=="match" for r in rows),
                  "next-ambiguous",sum(r["next_observation"]=="ambiguous" for r in rows),
                  "full-search-ambiguous",sum(r["full_search_on_confirmation"]=="ambiguous" for r in rows))
    path=source.with_name("outside.json")
    if path.exists():
        if json.loads(path.read_text())!=records:
            raise ValueError("control results changed")
    else:
        with path.open("x") as out:
            json.dump(records,out,indent=2)
