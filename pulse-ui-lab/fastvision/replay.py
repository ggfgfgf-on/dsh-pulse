"""Recheck the live decisions without app state and rescan split hits at native scale."""
import gzip
import hashlib
import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from methods import METHODS,PoseMotion
from assess import verify
from score import sha,rows,load,require,queue_check,BYTES
from freshness import unchanged
from motion import MotionTracker


def shadow(tracker,image,box,stamp):
    """Independent whole-frame search without location-history prediction."""
    x,y,w,h=box
    tracker.previous=(x+w/2,y+h/2),0
    tracker.center=tracker.previous[0]
    tracker.timestamp=stamp-.001
    tracker.failure=None
    tracker.scale=1.
    status,found=tracker.observe(image,stamp)
    if status!="match":return status
    if math.hypot(found[0]+found[2]/2-x-w/2,found[1]+found[3]/2-y-h/2)>3:return "different"
    return "agree"


def replay(folder):
    schedule=verify(folder)
    count={k:dict(trials=0,frames=0,matched=0,visible=0,refused=0) for k in METHODS}
    discrepancies=[]
    with gzip.open(folder/"raw.gz","rb") as tape:
        for epoch,(log,task) in enumerate(zip(rows(folder/"observations.jsonl"),schedule,strict=True),1):
            method=task[2]
            require(log["epoch"]==epoch and log["method"]==method and log["policy"]=="clear","replay order")
            stats=count[method];stats["trials"]+=1
            stream=log["stream"]
            queue_check(stream,log["reads"],log["cutoff"],epoch)
            bank={}
            for event in stream["events"]:
                data=tape.read(BYTES)
                require(len(data)==BYTES and hashlib.sha256(data).hexdigest()==event["digest"],"image checksum")
                bank[event["seq"]]=data;stats["frames"]+=1
            worker=review=None;last=None;terminal=False
            for j,s in enumerate(log["reads"]):
                event=s["event"];seq=event["seq"];stamp=event["arrived"]/1e7
                tag=f"{epoch}:{seq}"
                require(not terminal,"restart after loss "+tag)
                px=cv2.cvtColor(np.frombuffer(bank[seq],np.uint8).reshape(208,352,4),cv2.COLOR_BGRA2BGR)
                if last:
                    prev,old,bbox=last
                    remove=next((r for r in log["clears"] if r["seq"]==prev),None)
                    changed=not unchanged(old,px,bbox)
                    if remove and remove["kind"]=="change":
                        require(changed and s["sampled"]<=remove["at"]<=s["started"],"premature withdrawal "+tag)
                    if changed:
                        require((remove and remove["at"]<=s["started"]) or s["started"]>=log["seal"]["at"],"old box retained "+tag)
                try:
                    if worker is None:
                        worker=METHODS[method](px,log["selection"],stamp)
                        if method=="split":review=MotionTracker(px,log["selection"],stamp)
                    status,box=worker.observe(px,stamp)
                except ValueError:
                    if j:raise
                    status,box="invalid-seed",None
                require((status,list(box) if box else None)==(s["status"],s["box"]),"matcher mismatch "+tag)
                stats["matched"]+=1
                if s["reason"]=="shown":
                    require(box and s["at"]<min(log["seal"]["at"],s["until"]) and s["latest"]==seq,"unsafe publish "+tag)
                    if method=="split":
                        answer=shadow(review,px,box,stamp)
                        if answer!="agree":discrepancies.append(dict(epoch=epoch,seq=seq,status=answer))
                    last=seq,px,box;stats["visible"]+=1
                else:
                    last=None;stats["refused"]+=1
                terminal=s["reason"] not in ("shown","superseded")
        require(not tape.read(1),"trailing images")
    return dict(manifest=sha(folder/"manifest.json"),source=sha(Path(__file__)),scorer=sha(base/"assess.py"),
                groups=count,shadowDisagreements=discrepancies)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    body=replay(folder)
    dest=folder/"audit.json"
    if dest.exists():require(load(dest)==body,"changed replay")
    else:
        with dest.open("x") as f:json.dump(body,f,indent=2)
    print(json.dumps(body["groups"]),"shadow-disagreements",len(body["shadowDisagreements"]))
