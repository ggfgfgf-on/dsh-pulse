"""Post-hoc controls on 30 archived synthetic client images, not new live trials."""
import gzip
import hashlib
import json
import sys
from pathlib import Path

import cv2
import numpy as np

base = Path(__file__).resolve().parent
sys.path[:0] = [str(base),str(base.parent/"scheduling")]
from live import image, revision
from controls import reviewer, POLICIES


def sources():
    folder=base.parent/"freshness"/"fresh01"
    manifest=json.loads((folder/"manifest.json").read_text())
    for fname in ["raw.gz","trace.jsonl"]:
        with (folder/fname).open("rb") as f:
            if hashlib.file_digest(f,"sha256").hexdigest()!=manifest["files"][fname]:
                raise ValueError("changed input: "+fname)
    with gzip.open(folder/"raw.gz","rb") as stream, (folder/"trace.jsonl").open() as trace:
        for line in trace:
            row=json.loads(line)
            selected = row["scene"]=="idle" and row["policy"]=="direct"
            original = after = None
            for step in row["samples"]:
                for cap in step["captures"]:
                    raw=stream.read(352*208*4)
                    if not selected or after is not None:
                        continue
                    if cap["revision"]!=revision(raw):
                        raise ValueError("unverified frame")
                    if original is None:
                        original=raw
                    elif raw!=original:
                        after=raw
            if selected:
                if after is None:
                    raise ValueError("no alternate frame")
                yield row["trial"],row["selection"],image(original),image(after)


def overlay(frame,selection,kind):
    """Insert a distractor on the opposite side. Never edit the selected object."""
    x,y,w,h=selection
    changed=frame.copy()
    if kind=="background":
        return changed
    patch=frame[y:y+h,x:x+w].copy()
    if kind=="enlarged":
        patch=cv2.resize(patch,(50,50),interpolation=cv2.INTER_LINEAR)
    elif kind=="near":
        patch[18:22,18:22]=(36,133,242)
    elif kind=="other":
        patch[:]=patch[0,0]
        cv2.circle(patch,(20,20),14,(42,91,225),-1)
    elif kind!="twin":
        raise ValueError(kind)
    dx=frame.shape[1]-x-w//2-patch.shape[1]//2
    dy=y+h//2-patch.shape[0]//2
    changed[dy:dy+patch.shape[0],dx:dx+patch.shape[1]]=patch
    return changed


def evaluate(before, confirmation, box, policy):
    tick=0
    track=reviewer(policy,box,lambda:tick,1000,timers=False)
    def observe(a,b):
        frames=iter([a,b])
        def read():
            nonlocal tick
            tick+=6
            return next(frames),tick
        return track.observe(track.gate.begin(),read)
    if observe(before,before)["reason"]!="match":
        raise AssertionError("invalid initial frame")
    reply=observe(before,confirmation)
    return {"status":reply["reason"],"box":reply["marker"],"stable":reply["attempts"][0]["stable"]}


if __name__=="__main__":
    records=[]
    kinds=["twin","near","enlarged","other","background"]
    for trial,box,before,after in sources():
        for kind in kinds:
            confirm=overlay(after,box,kind)
            decisions={p:evaluate(before,confirm,box,p) for p in POLICIES}
            if not records:
                for name,px in [("primary",before),("confirmation",confirm)]:
                    if not cv2.imwrite(str(base/(name+".png")),px):
                        raise OSError("PNG write failed")
            records.append(dict(trial=trial,selection=box,kind=kind,decisions=decisions))
    if len(records)!=150 or not all(d["stable"] for r in records for d in r["decisions"].values()):
        raise AssertionError("incomplete or non-local control")
    for kind in kinds:
        print(kind,{p:sum(r["decisions"][p]["status"]=="ambiguous" for r in records if r["kind"]==kind) for p in POLICIES})
    out=base/"icons.json"
    data=json.loads(json.dumps(records))
    if out.exists():
        if json.loads(out.read_text())!=data:
            raise AssertionError("icon probe changed")
    else:
        with out.open("x") as f:
            json.dump(data,f,indent=2)
