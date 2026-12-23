"""Offline image-only verification. Never read the application trajectory as tracker input."""
import gzip
import hashlib
import json
import sys
from pathlib import Path

import cv2
import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from adapter import WIDTH, HEIGHT, MS
from scenarios import POLICIES
from score import BYTES, require, rows, load, sha, queue_check
from competition import PoseMotion
from freshness import unchanged


def audit(folder):
    manifest=load(folder/"manifest.json")
    for files,root in ((manifest["sources"],base),(manifest["files"],folder)):
        for name,sig in files.items():
            require(sha(root/name)==sig,"modified source or tape: "+name)
    counts={p:dict(trials=0,images=0,matched=0,shows=0,invalidated=0) for p in POLICIES}
    with gzip.open(folder/"raw.gz","rb") as tape:
        for epoch,t in enumerate(rows(folder/"observations.jsonl"),1):
            require(epoch==t["epoch"],"trial order")
            stream=t["stream"]
            queue_check(stream,t["reads"],t["cutoff"],epoch)
            count=counts[t["policy"]]
            count["trials"]+=1
            frames={}
            for e in stream["events"]:
                raw=tape.read(BYTES)
                require(len(raw)==BYTES and hashlib.sha256(raw).hexdigest()==e["digest"],"bad pixels")
                count["images"]+=1
                frames[e["seq"]]=raw
            detector=last=None
            for index,r in enumerate(t["reads"]):
                label=f"{epoch}:{index}"
                event=r["event"]
                px=cv2.cvtColor(np.frombuffer(frames[event["seq"]],np.uint8).reshape(HEIGHT,WIDTH,4),cv2.COLOR_BGRA2BGR)
                if last and t["policy"]=="clear":
                    before,old,box=last
                    clear=next((c for c in t["clears"] if c["seq"]==before["seq"]),None)
                    changed=not unchanged(old,px,box)
                    if clear and clear["kind"]=="change":
                        require(changed and r["sampled"]<=clear["at"]<=r["started"],"unexpected clear "+label)
                    if changed:
                        require((clear and clear["at"]<=r["started"]) or t["seal"]["at"]<=r["started"],"missing clear "+label)
                stamp=event["arrived"]/1e7
                try:
                    if detector is None:
                        detector=PoseMotion(px,t["selection"],stamp)
                    status,box=detector.observe(px,stamp)
                except ValueError:
                    if index:raise
                    status,box="invalid-seed",None
                count["matched"]+=1
                require((status,list(box) if box else None)==(r["status"],r["box"]),"detector mismatch "+label)
                if r["reason"]=="shown":
                    require(box and r["at"]<min(t["seal"]["at"],r["until"]),"invalid publication "+label)
                    if t["policy"]!="direct":
                        require(r["latest"]==event["seq"],"version race "+label)
                    count["shows"]+=1
                    last=event,px,box
                else:
                    last=None
                    count["invalidated"]+=1
            frames.clear()
        require(not tape.read(1),"extra raw data")
    require(sum(c["trials"] for c in counts.values())==manifest["trials"],"missing trials")
    return counts


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=dict(manifest=sha(folder/"manifest.json"),verifier=sha(Path(__file__)),groups=audit(folder))
    path=folder/"audit.json"
    if path.exists():
        require(load(path)==result,"changed audit")
    else:
        with path.open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps(result["groups"]))
