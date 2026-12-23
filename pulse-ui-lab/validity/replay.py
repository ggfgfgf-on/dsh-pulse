"""Verify raw capture, estimator routing, deadline arithmetic, and single-use publication."""
import gzip
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from shared import Validity,PhaseGuard,MS,ARMS
from assess import check_manifest
from score import BYTES,queue_check,require,rows,load,sha
from freshness import unchanged


def replay(folder):
    tasks=check_manifest(folder)
    records=rows(folder/"observations.jsonl")
    totals={p:Counter() for p in ARMS}
    with gzip.open(folder/"raw.gz","rb") as stream:
        for i,(t,(_,_,rule)) in enumerate(zip(records,tasks,strict=True),1):
            require(t["epoch"]==i and t["rule"]==rule,"trial mismatch")
            camera=t["stream"]
            queue_check(camera,t["reads"],t["cutoff"],i)
            counter=totals[rule]
            counter["trials"]+=1
            pixels={}
            for e in camera["events"]:
                data=stream.read(BYTES)
                require(len(data)==BYTES and hashlib.sha256(data).hexdigest()==e["digest"],"bad image")
                counter["frames"]+=1
                pixels[e["seq"]]=data
            detector=previous=None
            clock=Validity(rule)
            terminal=False
            for j,r in enumerate(t["reads"]):
                label=f"{i}:{j}"
                require(not terminal,"unexpected resume "+label)
                event=r["event"]
                seq=event["seq"];arrival=event["arrived"]
                frame=cv2.cvtColor(np.frombuffer(pixels[seq],np.uint8).reshape(208,352,4),cv2.COLOR_BGRA2BGR)
                if previous:
                    old,px,box=previous
                    c=next((c for c in t["clears"] if c["seq"]==old),None)
                    changed=not unchanged(px,frame,box)
                    if c and c["kind"]=="change":
                        require(changed and r["sampled"]<=c["at"]<=r["started"],"unexpected withdrawal "+label)
                    if changed:
                        require((c and c["at"]<=r["started"]) or t["seal"]["at"]<=r["started"],"missing withdrawal "+label)
                try:
                    if detector is None:detector=PhaseGuard(frame,t["selection"],arrival/1e7)
                    status,box=detector.observe(frame,arrival/1e7)
                except ValueError:
                    if j:raise
                    status,box="invalid-seed",None
                require((status,list(box) if box else None)==(r["status"],r["box"]),"different measurement "+label)
                require((detector.route if detector else None)==r["route"],"different branch "+label)
                limit,phase=clock.limit(arrival/MS,box) if box else (75,"lost")
                require((limit,phase)==(r["ttl"],r["phase"]),"different lifetime "+label)
                counter["matches"]+=1
                if r["reason"]=="shown":
                    require(box and r["at"]<min(arrival+limit*MS,t["seal"]["at"]) and
                            r["until"]==arrival+limit*MS and r["latest"]==seq,"invalid commit "+label)
                    counter["shown"]+=1
                    previous=seq,frame,box
                else:
                    require(not r["until"],"stale deadline "+label)
                    counter["refused"]+=1
                    previous=None
                terminal=r["reason"] not in ("shown","superseded","aged")
        require(not stream.read(1),"unread data")
    return dict(manifest=sha(folder/"manifest.json"),source=sha(Path(__file__)),
                evaluator=sha(base/"assess.py"),groups=totals)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=replay(folder)
    dest=folder/"audit.json"
    if dest.exists():require(load(dest)==result,"changed audit")
    else:
        with dest.open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps(result["groups"]))
